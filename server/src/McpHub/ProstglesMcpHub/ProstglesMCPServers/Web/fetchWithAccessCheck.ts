import {
  DEFAULT_WEB_FETCH_TIMEOUT_MS,
  type webFetchFields,
} from "@common/mcp/web.mcp.schema";
import { once } from "node:events";
import type { JSONB } from "prostgles-types";
import { Agent, fetch, Headers, type Response } from "undici";
import { createWebAccessPolicy, parseWebUrl } from "./checkConfigAccess";

type FetchToolArguments = JSONB.GetObjectType<typeof webFetchFields>;

const MAX_REDIRECTS = 20;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const DEFAULT_HEADERS = { "User-Agent": "Mozilla/5.0" };
const TRANSPORT_HEADERS = [
  "connection",
  "content-length",
  "host",
  "keep-alive",
  "proxy-authorization",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];
const BODY_HEADERS = [
  "content-encoding",
  "content-language",
  "content-location",
  "content-type",
];

export const fetchWithAccessCheck = async <Result>(
  url: string,
  config: Parameters<typeof createWebAccessPolicy>[0],
  read: (response: Response) => Promise<Result>,
  {
    method = "GET",
    body,
    headers,
    timeout = DEFAULT_WEB_FETCH_TIMEOUT_MS,
  }: Pick<FetchToolArguments, "method" | "body" | "headers" | "timeout"> = {},
) => {
  let target = parseWebUrl(url);
  let requestHeaders = new Headers(headers);
  TRANSPORT_HEADERS.forEach((header) => requestHeaders.delete(header));
  if (!requestHeaders.has("user-agent")) {
    requestHeaders.set("user-agent", DEFAULT_HEADERS["User-Agent"]);
  }
  const signal = AbortSignal.timeout(timeout);
  const checkAccess = createWebAccessPolicy(config);
  const timedOut = once(signal, "abort").then(() => {
    throw signal.reason;
  });

  for (let redirectCount = 0; ; redirectCount++) {
    const lookup = await Promise.race([checkAccess(target), timedOut]);
    const dispatcher = new Agent({ connect: { lookup } });
    try {
      const response = await fetch(target, {
        method,
        body: method === "GET" ? undefined : body,
        headers: requestHeaders,
        signal,
        redirect: "manual",
        dispatcher,
      });
      if (response.ok) return await read(response);

      const { status } = response;
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location || !REDIRECT_STATUSES.has(status)) {
        throw new Error(
          `Failed to fetch ${target.origin} - status code ${status}`,
        );
      }
      if (redirectCount === MAX_REDIRECTS) {
        throw new Error("Web MCP fetch exceeded the redirect limit");
      }
      const redirectTarget = parseWebUrl(location, target);

      if (
        status === 303 ||
        ((status === 301 || status === 302) && method === "POST")
      ) {
        method = "GET";
        body = undefined;
        BODY_HEADERS.forEach((header) => requestHeaders.delete(header));
      }
      if (redirectTarget.origin !== target.origin) {
        if (method !== "GET") {
          throw new Error(
            "Web MCP fetch blocks cross-origin redirects for non-GET requests",
          );
        }
        requestHeaders = new Headers(DEFAULT_HEADERS);
      }
      target = redirectTarget;
    } finally {
      await dispatcher.destroy();
    }
  }
};
