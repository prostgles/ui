import type { ErrorEvent, Exception, StackFrame } from "@sentry/core";
import type { StrictOmit } from "./utils";

export const browserErrorSources = {
  browser: "browser",
  react: "react",
} as const;

/* Sentry's internal Scope class can differ between browser and server SDKs. */
type ErrorEventData = StrictOmit<ErrorEvent, "sdkProcessingMetadata">;

/* Error names and computed method names can contain application data too. */
export const sanitizeErrorEvent = (
  event: ErrorEventData,
  resolveLocation?: (frame: StackFrame) => StackFrame | undefined,
): ErrorEventData => {
  const { source, operation } = event.tags ?? {};
  const tags = {
    ...(typeof source === "string" && { source }),
    ...(typeof operation === "string" && { operation }),
  };
  const values = event.exception?.values?.map(({ type, stacktrace }) => {
    const safeType = type && errorTypes.has(type) ? type : Error.name;
    return {
      type: safeType,
      value: tags.operation || tags.source || safeType,
      stacktrace: {
        frames: stacktrace?.frames?.map((frame) => {
          const location = resolveLocation?.(frame);
          return {
            filename:
              location?.filename ??
              frame.filename?.split(/[?#]/)[0]?.split(/[\\/]/).pop(),
            lineno: location?.lineno ?? frame.lineno,
            colno: location?.colno ?? frame.colno,
            in_app: frame.in_app,
          };
        }),
      },
    } satisfies Exception;
  });
  /* GlitchTip's default grouping ignores line and column in minified bundles. */
  const frames = values?.at(-1)?.stacktrace.frames;
  const frame = frames?.findLast((frame) => frame.in_app) ?? frames?.at(-1);
  const location =
    frame?.filename && [frame.filename, frame.lineno, frame.colno].join(":");
  return {
    type: undefined,
    event_id: event.event_id,
    timestamp: event.timestamp,
    level: event.level,
    platform: event.platform,
    environment: event.environment,
    tags,
    exception: { values },
    fingerprint: location ? ["{{ default }}", location] : undefined,
  };
};

const errorTypes = new Set([
  Error.name,
  AggregateError.name,
  EvalError.name,
  RangeError.name,
  ReferenceError.name,
  SyntaxError.name,
  TypeError.name,
  URIError.name,
  "UnhandledRejection",
]);
