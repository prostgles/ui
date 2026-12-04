export const PERFORMANCE_ATTRIBUTES = {
  view: "data-performance-view",
  column: "data-performance-column",
} as const;

export const PERFORMANCE_RECOVERY_QUERY = {
  parameter: "recovery",
  value: "1",
} as const;

export const getPerformanceStorageKey = (workspaceId: string) =>
  `prostgles.performance.${workspaceId}`;

export type PerformanceActivityEvent = {
  action: "view-activity" | "resume";
  details: { viewId: string };
};

export type PerformanceEvent =
  | PerformanceActivityEvent
  | {
      action: "slowdown";
      details: {
        delayMs: number;
        recentViewId: string | undefined;
        views: ViewElementCount[];
      };
    };

export type ViewElementCount = {
  viewId: string;
  count: number;
  limited: boolean;
  largestColumn: string | undefined;
};

export type PerformanceMonitorState = {
  active: boolean;
  pausedViewIds: string[];
  events: unknown[];
};

export const PERFORMANCE_WATCHDOG_NAME = "performance-watchdog";

export type WatchdogCommand =
  | { type: "visibility"; generation: number; visible: boolean }
  | { type: "pong"; generation: number };

export type WatchdogEvent =
  | { type: "ping"; generation: number }
  | { type: "stall"; generation: number; delayMs: number };
