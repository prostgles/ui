import { envNames } from "@common/envNames";
import { sanitizeErrorEvent } from "@common/sanitizeErrorEvent";
import type { StackFrame } from "@sentry/core";
import type { Express } from "express";
import path from "node:path";

export let cliErrorReporting:
  | {
      registerTunnel: (app: Express) => void;
      capture: (error: unknown, source: string, operation?: string) => void;
      flush: () => Promise<boolean>;
    }
  | undefined;

export const initCliErrorReporting = async (dsn: string) => {
  const { registerErrorTunnel } = await import("./registerErrorTunnel.js");
  const { destination, capture, flush } = await createReporter(dsn);
  cliErrorReporting = {
    registerTunnel: (app) => registerErrorTunnel(app, destination),
    capture,
    flush,
  };
};

/* Only the CLI parent passes a DSN. The server child reuses its own reporter. */
export const reportStartupError = async (error: unknown, dsn?: string) => {
  const reporter = dsn ? await createReporter(dsn) : cliErrorReporting;
  if (reporter) {
    reporter.capture(error, "startup");
    if (!(await reporter.flush())) {
      console.warn("Timed out reporting startup error");
    }
  }
};

const createReporter = async (dsn: string) => {
  const sentry = await import("@sentry/node");
  const client = sentry.init({
    dsn,
    environment: process.env.NODE_ENV,
    defaultIntegrations: false,
    /* Flush before a fatal exit. index.ts reports rejections without exiting. */
    integrations: [sentry.onUncaughtExceptionIntegration()],
    enableRuntimeChannelInjection: false,
    sendClientReports: false,
    beforeSend: (event) => sanitizeErrorEvent(event, resolveServerLocation),
  });
  const destination = client?.getDsn();
  if (!client || !destination) {
    throw new Error(`Invalid ${envNames.sentryDsn}`);
  }
  client.on("afterSendEvent", (_event, response) => {
    if (!response.statusCode || response.statusCode >= 400) {
      console.warn("Error report delivery failed", response.statusCode);
    }
  });
  return {
    destination,
    capture: (error: unknown, source: string, operation?: string) => {
      sentry.captureException(error, { tags: { source, operation } });
    },
    flush: () => sentry.flush(2000),
  };
};

/* Node has already mapped the stack. Only expose paths under known source roots. */
const serverRoot = path.resolve(__dirname, "../../../..");
const resolveServerLocation = ({ filename }: StackFrame) => {
  if (!filename || !path.isAbsolute(filename)) {
    return;
  }
  const file = filename.split(/[?#]/)[0];
  if (!file || !/\.tsx?$/.test(file)) {
    return;
  }
  const serverPath = path.relative(serverRoot, file).split(path.sep).join("/");
  if (serverPath.startsWith("src/")) {
    return { filename: `server/${serverPath}` };
  }
  if (serverPath.startsWith("../common/")) {
    return { filename: serverPath.slice(3) };
  }
  const appPath = path.relative(process.cwd(), file).split(path.sep).join("/");
  if (appPath.startsWith("src/") && !appPath.includes("/node_modules/")) {
    return { filename: appPath };
  }
};
