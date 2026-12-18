import {
  browserErrorSources,
  sanitizeErrorEvent,
} from "@common/sanitizeErrorEvent";
import { API_ENDPOINTS } from "@common/utils";
import {
  createEventEnvelope,
  getEnvelopeEndpointWithUrlEncodedAuth,
  parseEnvelope,
  serializeEnvelope,
  type DsnComponents,
} from "@sentry/core";
import { text, type Express, type Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { getClientRequestIPsInfo } from "prostgles-server/dist/Auth/AuthHandler";
import {
  getJSONBSchemaValidationError,
  isObject,
  tryCatchV2,
  type JSONB,
} from "prostgles-types";
import { getLoginIp } from "../authConfig/sessionUtils";
import { getAuthSetupData } from "../authConfig/subscribeToAuthSetupChanges";
import { resolveBrowserLocation } from "./resolveBrowserLocation";

export const registerErrorTunnel = (
  app: Express,
  destination: DsnComponents,
) => {
  const endpoint = getEnvelopeEndpointWithUrlEncodedAuth(destination);
  const parseBody = text({ type: () => true, limit: "128kb", inflate: false });
  app.post(
    API_ENDPOINTS.ERRORS,
    (req, res, next) => {
      if (!isSameOrigin(req)) {
        return res.sendStatus(403);
      }
      next();
    },
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      skipFailedRequests: true,
      keyGenerator: (req) => {
        const client = getClientRequestIPsInfo({ httpReq: req });
        const { stateDatabaseConfig } = getAuthSetupData();
        const { ip } = getLoginIp(
          client,
          stateDatabaseConfig?.login_rate_limit.groupBy ?? "ip",
        );
        return ipKeyGenerator(
          ip ?? client.ip_address_remote ?? client.ip_address,
        );
      },
    }),
    (req, res, next) => {
      parseBody(req, res, (error: unknown) => {
        const status: unknown = isObject(error) && error.status;
        if (status !== 413 && status !== 415) {
          return next(error);
        }
        console.warn(
          "Rejected browser error report",
          status,
          status === 413 ? "payload too large" : "unsupported encoding",
        );
        return res.sendStatus(status);
      });
    },
    async (req, res) => {
      const body: unknown = req.body;
      if (typeof body !== "string") {
        return res.sendStatus(400);
      }
      const event = parseBrowserError(body);
      if (!event) {
        return res.sendStatus(400);
      }
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/x-sentry-envelope" },
          body: serializeEnvelope(createEventEnvelope(event)),
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        await response.body?.cancel();
        return res.sendStatus(response.status);
      } catch {
        console.warn("Could not forward browser error report");
        return res.sendStatus(502);
      }
    },
  );
};

const isSameOrigin = (req: Request) => {
  const site = req.get("sec-fetch-site");
  if (site) {
    return site === "same-origin";
  }
  const origin = req.get("origin");
  if (!origin) {
    /* Clients without browser headers still face validation and rate limits. */
    return true;
  }
  /* A TLS proxy can preserve Host while Express sees an HTTP connection. */
  const protocol =
    req.get("x-forwarded-proto") === "https" ? "https" : req.protocol;
  return origin === `${protocol}://${req.host}`;
};

/* Rebuild one error event from validated fields. Never relay the client's
 * envelope headers, routing information or server-only operation tags. */
const parseBrowserError = (body: string) => {
  const { data: items } = tryCatchV2(() => parseEnvelope(body)[1]);
  const item = items?.at(0);
  if (items?.length !== 1 || item?.[0].type !== "event") {
    return;
  }
  const { data } = getJSONBSchemaValidationError(browserErrorSchema, item[1], {
    allowExtraProperties: true,
  });
  if (!data?.exception.values.length || !/^[a-f\d]{32}$/i.test(data.event_id)) {
    return;
  }
  return sanitizeErrorEvent(
    {
      type: undefined,
      event_id: data.event_id,
      timestamp: data.timestamp,
      platform: "javascript",
      environment: process.env.NODE_ENV,
      level: "error",
      tags: { source: data.tags.source },
      exception: data.exception,
    },
    resolveBrowserLocation,
  );
};

const stackFrame = {
  filename: { type: "string", optional: true },
  lineno: { type: "integer", optional: true },
  colno: { type: "integer", optional: true },
  in_app: { type: "boolean", optional: true },
} as const satisfies JSONB.ObjectType["type"];

const browserErrorSchema = {
  type: {
    event_id: "string",
    timestamp: { type: "number", optional: true },
    tags: { type: { source: { enum: Object.values(browserErrorSources) } } },
    exception: {
      type: {
        values: {
          arrayOfType: {
            type: { type: "string", optional: true },
            stacktrace: {
              optional: true,
              type: { frames: { arrayOfType: stackFrame, optional: true } },
            },
          },
        },
      },
    },
  },
} as const satisfies JSONB.FieldType;
