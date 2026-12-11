import {
  appendClientLog,
  createClientLogBuffer,
} from "@pages/ProjectConnection/clientLogBuffer";
import { isObject } from "prostgles-types";
import {
  getPerformanceStorageKey,
  PERFORMANCE_RECOVERY_QUERY,
  type PerformanceActivityEvent,
  type PerformanceEvent,
  type PerformanceMonitorState,
} from "@common/performanceMonitor";
import { inspectViewElements } from "./inspectViewElements";
import { startPerformanceWatchdog } from "./startPerformanceWatchdog";

const logLimits = { maxEntries: 30, maxBytes: 16_000 };
const RECENT_ACTIVITY_MS = 10_000;

export type PerformanceMonitor = ReturnType<typeof createPerformanceMonitor>;

export const createPerformanceMonitor = (
  workspaceId: string,
  openViewIds: string[],
) => {
  const storageKey = getPerformanceStorageKey(workspaceId);
  const saved = readState(storageKey, openViewIds);
  const recovering =
    new URLSearchParams(location.search).get(
      PERFORMANCE_RECOVERY_QUERY.parameter,
    ) === PERFORMANCE_RECOVERY_QUERY.value || saved.active;
  const pausedViewIds = new Set(recovering ? openViewIds : saved.pausedViewIds);
  const lastActivityByView = new Map<string, number>();
  const roots = new Map<string, HTMLElement>();
  const listeners = new Set<() => void>();
  const logs = createClientLogBuffer(saved.events, logLimits);
  let hasActiveViews = false;
  let resetSampling: (() => void) | undefined;
  let recentAction: { viewId: string; at: number } | undefined;
  let active = true;

  const persist = () => {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          active,
          pausedViewIds: [...pausedViewIds],
          events: logs.logs,
        } satisfies PerformanceMonitorState),
      );
    } catch {
      /* Monitoring and recovery URLs also work without storage. */
    }
  };
  const record = (event: PerformanceEvent) => {
    appendClientLog(
      logs,
      JSON.stringify({ ...event, at: Date.now() }),
      logLimits,
    );
    persist();
  };
  const notify = () => {
    updateActiveViews();
    listeners.forEach((listener) => listener());
  };
  const isPaused = (viewId: string) => pausedViewIds.has(viewId);
  const updateActiveViews = () => {
    const shouldSample = [...roots.keys()].some((viewId) => !isPaused(viewId));
    if (shouldSample === hasActiveViews) return;
    hasActiveViews = shouldSample;
    resetSampling?.();
  };
  const track = (
    viewId: string,
    action: PerformanceActivityEvent["action"] = "view-activity",
  ) => {
    if (isPaused(viewId)) return;
    const now = performance.now();
    recentAction = { viewId, at: now };
    const lastActivity = lastActivityByView.get(viewId);
    lastActivityByView.set(viewId, now);
    if (
      action === "resume" ||
      lastActivity === undefined ||
      now - lastActivity >= 5_000
    ) {
      record({ action, details: { viewId } });
    }
  };

  return {
    isPaused,
    resume: (viewId: string) => {
      pausedViewIds.delete(viewId);
      track(viewId, "resume");
      notify();
    },
    track,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    register: (viewId: string, root: HTMLElement) => {
      roots.set(viewId, root);
      track(viewId);
      updateActiveViews();
      return () => {
        roots.delete(viewId);
        lastActivityByView.delete(viewId);
        updateActiveViews();
      };
    },
    start: () => {
      const watchdog = startPerformanceWatchdog({
        hasActiveViews: () => hasActiveViews,
        onStall: (delayMs) => {
          const now = performance.now();
          const issue = {
            delayMs: Math.round(delayMs),
            recentViewId:
              recentAction && now - recentAction.at < RECENT_ACTIVITY_MS ?
                recentAction.viewId
              : undefined,
            views: inspectViewElements(roots),
          };
          for (const viewId of roots.keys()) pausedViewIds.add(viewId);
          lastActivityByView.clear();
          record({ action: "slowdown", details: issue });
          notify();
        },
        onRecoveryChange: (needsRecovery) => {
          active = needsRecovery;
          persist();
        },
      });
      resetSampling = watchdog.reset;
      return () => {
        resetSampling = undefined;
        watchdog.stop();
      };
    },
  };
};

const readState = (
  key: string,
  openViewIds: string[],
): PerformanceMonitorState => {
  try {
    const text = sessionStorage.getItem(key);
    const state: unknown =
      text && text.length <= 32_000 ? JSON.parse(text) : undefined;
    if (isObject(state)) {
      /* Older sessions stored a workspace-wide pause and its resume exceptions. */
      const resumedViewIds = new Set(readIds(state.resumedViewIds));
      return {
        active: state.active === true,
        pausedViewIds:
          state.pauseAll === true ?
            openViewIds.filter((viewId) => !resumedViewIds.has(viewId))
          : readIds(state.pausedViewIds),
        events: Array.isArray(state.events) ? state.events : [],
      };
    }
  } catch {
    /* Storage can be unavailable or contain an old format. */
  }
  return {
    active: false,
    pausedViewIds: [],
    events: [],
  };
};

const readIds = (value: unknown): string[] =>
  Array.isArray(value) ?
    value
      .filter((id): id is string => typeof id === "string" && id.length < 200)
      .slice(0, 200)
  : [];
