import { STALL_MS } from "./performanceConstants";
import type {
  WatchdogCommand,
  WatchdogEvent,
} from "@common/performanceMonitor";

let generation = 0;
let visible = false;
let pingStarted: number | undefined;
let reported = false;
let lastTick = performance.now();

self.onmessage = ({ data }: MessageEvent<WatchdogCommand>) => {
  switch (data.type) {
    case "visibility":
      generation = data.generation;
      visible = data.visible;
      pingStarted = undefined;
      lastTick = performance.now();
      break;
    case "pong":
      if (data.generation === generation && pingStarted !== undefined) {
        reportStall(performance.now() - pingStarted);
        pingStarted = undefined;
      }
      break;
    default:
      throw new Error("Unexpected watchdog command", {
        cause: data satisfies never,
      });
  }
};

setInterval(() => {
  const now = performance.now();
  const workerDelay = now - lastTick;
  lastTick = now;
  if (!visible) return;
  /* A suspended worker cannot distinguish device sleep from a blocked page. */
  if (workerDelay >= STALL_MS && pingStarted !== undefined) {
    pingStarted = now;
  }
  if (pingStarted === undefined) {
    pingStarted = now;
    reported = false;
    self.postMessage({
      type: "ping",
      generation,
    } satisfies WatchdogEvent);
  } else {
    /* Queue recovery while the main thread is still unable to acknowledge. */
    reportStall(now - pingStarted);
  }
}, 250);

const reportStall = (delayMs: number) => {
  if (reported || delayMs < STALL_MS) return;
  reported = true;
  self.postMessage({
    type: "stall",
    generation,
    delayMs,
  } satisfies WatchdogEvent);
};
