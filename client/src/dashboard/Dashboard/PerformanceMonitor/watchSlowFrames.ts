import {
  FRAME_SAMPLE_MS,
  SLOW_FPS,
  SUSTAINED_SLOWDOWN_MS,
} from "./performanceConstants";

/* Worker pings can stay responsive while rendering repeatedly misses frames. */
export const watchSlowFrames = (onStall: (delayMs: number) => void) => {
  let sampleStartedAt = performance.now();
  let slowSince: number | undefined;
  let frameCount = 0;
  const checkFrame = (now: number) => {
    animationFrame = requestAnimationFrame(checkFrame);
    frameCount++;
    const elapsed = now - sampleStartedAt;
    if (elapsed < FRAME_SAMPLE_MS) return;

    const fps = (frameCount * 1_000) / elapsed;
    if (fps > SLOW_FPS) {
      slowSince = undefined;
    } else if (slowSince === undefined) {
      /* A single slow sample can be the initial render of a large table. */
      slowSince = sampleStartedAt;
    } else if (now - slowSince >= SUSTAINED_SLOWDOWN_MS) {
      onStall(elapsed / frameCount);
    }
    sampleStartedAt = now;
    frameCount = 0;
  };
  let animationFrame = requestAnimationFrame(checkFrame);
  return () => cancelAnimationFrame(animationFrame);
};
