import {
  browserErrorSources,
  sanitizeErrorEvent,
} from "@common/sanitizeErrorEvent";
import { API_ENDPOINTS } from "@common/utils";

export let reportReactError: ((error: unknown) => void) | undefined;

export const enableErrorReporting = () => {
  if (reportReactError) {
    return;
  }
  const reporter = import("@sentry/browser")
    .then((sentry) => {
      /* The SDK requires a DSN even with a tunnel. Only the server knows the real one. */
      sentry.init({
        dsn: `${location.protocol}//browser@${location.host}/1`,
        tunnel: API_ENDPOINTS.ERRORS,
        defaultIntegrations: false,
        integrations: [
          sentry.globalHandlersIntegration(),
          sentry.dedupeIntegration(),
        ],
        sendClientReports: false,
        beforeSend: (event) => sanitizeErrorEvent(event),
      });
      sentry.setTag("source", browserErrorSources.browser);
      return sentry.captureException;
    })
    .catch((error: unknown) => {
      console.error("Could not start browser error reporting", error);
    });
  reportReactError = (error) => {
    void reporter.then((captureException) =>
      captureException?.(error, {
        tags: { source: browserErrorSources.react },
      }),
    );
  };
};
