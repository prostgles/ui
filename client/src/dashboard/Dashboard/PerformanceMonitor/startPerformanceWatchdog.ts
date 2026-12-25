import { STALL_MS } from "./performanceConstants";
import {
  PERFORMANCE_WATCHDOG_NAME,
  type WatchdogCommand,
  type WatchdogEvent,
} from "@common/performanceMonitor";
import { watchSlowFrames } from "./watchSlowFrames";

const INTERVAL_MS = 500;

export const startPerformanceWatchdog = ({
  hasActiveViews,
  onStall,
  onRecoveryChange,
}: {
  hasActiveViews: () => boolean;
  onStall: (delayMs: number) => void;
  onRecoveryChange: (needsRecovery: boolean) => void;
}) => {
  let lastTick = performance.now();
  let lastWallTime = Date.now();
  let stopFrameSampling: (() => void) | undefined;
  let timeout: number | undefined;
  let stalledWhenHidden = false;
  let pageHiding = false;
  let worker: Worker | undefined;
  let generation = 0;

  try {
    worker = new Worker(
      new URL("./performanceWatchdog.worker.ts", import.meta.url),
      { type: "module", name: PERFORMANCE_WATCHDOG_NAME },
    );
    worker.onmessage = ({ data }: MessageEvent<WatchdogEvent>) => {
      if (data.generation !== generation || document.hidden || pageHiding)
        return;
      switch (data.type) {
        case "ping":
          worker?.postMessage({
            type: "pong",
            generation,
          } satisfies WatchdogCommand);
          break;
        case "stall":
          onStall(data.delayMs);
          break;
        default:
          throw new Error("Unexpected watchdog event", {
            cause: data satisfies never,
          });
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker?.terminate();
      worker = undefined;
    };
  } catch {
    /* Keep the main-thread watchdog when workers are unavailable. */
  }
  const reset = () => {
    const visible = !document.hidden && !pageHiding;
    if (visible) {
      stalledWhenHidden = false;
    } else if (timeout !== undefined) {
      stalledWhenHidden ||=
        performance.now() - lastTick >= INTERVAL_MS + STALL_MS;
    }
    window.clearTimeout(timeout);
    timeout = undefined;
    stopFrameSampling?.();
    stopFrameSampling = undefined;
    generation++;
    const sampling = visible && hasActiveViews();
    worker?.postMessage({
      type: "visibility",
      generation,
      visible: sampling,
    } satisfies WatchdogCommand);
    if (!sampling) return;
    lastTick = performance.now();
    lastWallTime = Date.now();
    stopFrameSampling = watchSlowFrames(onStall);
    timeout = window.setTimeout(tick, INTERVAL_MS);
  };
  const tick = () => {
    const now = performance.now();
    const wallTime = Date.now();
    const elapsed = now - lastTick;
    const delayMs = elapsed - INTERVAL_MS;
    const sleepGap = Math.abs(wallTime - lastWallTime - elapsed) > 2_000;
    lastTick = now;
    lastWallTime = wallTime;
    if (document.hidden || sleepGap) {
      reset();
      return;
    }
    timeout = window.setTimeout(tick, INTERVAL_MS);
    if (delayMs >= STALL_MS) onStall(delayMs);
  };
  const onPageShow = () => {
    pageHiding = false;
    onRecoveryChange(true);
    reset();
  };
  const onPageHide = () => {
    pageHiding = true;
    onRecoveryChange(
      hasActiveViews() &&
        (stalledWhenHidden ||
          (!document.hidden &&
            performance.now() - lastTick >= INTERVAL_MS + STALL_MS)),
    );
    reset();
  };
  document.addEventListener("visibilitychange", reset);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("pagehide", onPageHide);
  onPageShow();

  return {
    reset,
    stop: () => {
      window.clearTimeout(timeout);
      stopFrameSampling?.();
      worker?.terminate();
      document.removeEventListener("visibilitychange", reset);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("pagehide", onPageHide);
      if (!pageHiding) onRecoveryChange(false);
    },
  };
};
