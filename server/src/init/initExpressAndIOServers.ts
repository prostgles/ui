import { logOutgoingHttpRequests } from "./logOutgoingHttpRequests";
logOutgoingHttpRequests(false);

import { sidKeyName } from "@common/authTypesAndConstants";
import type { ProstglesState } from "@common/electronInitTypes";
import { API_ENDPOINTS, ROUTES } from "@common/utils";
import { getAuthSetupData } from "@src/authConfig/subscribeToAuthSetupChanges";
import cookieParser from "cookie-parser";
import express, { json, urlencoded } from "express";
import _http from "http";
import { Server } from "socket.io";
import { DIRECTORIES, getElectronConfig } from "../electronConfig";
import { includes } from "prostgles-types";
import { IS_PROD, isTesting } from "./utils";
import { addImgToSvgProxyRoute } from "./addImgToSvgProxyRoute";
import { sendClientIndex } from "./sendClientIndex";
import { cliErrorReporting } from "../cli/cliErrorReporting";

export const initExpressAndIOServers = () => {
  const app = express();

  if (isTesting) {
    app.use((req, res, next) => {
      res.on("finish", () => {
        console.log(
          [
            new Date().toISOString(),
            req.headers["x-real-ip"] || req.ip,
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            ((req.cookies?.[sidKeyName] as string) || "[undefined] ").slice(
              0,
              10,
            ),
            req.method,
            res.statusCode,
            req.url,
            res.statusCode === 302 ? res.getHeader("Location") : "",
          ].join(" "),
        );
      });
      next();
    });
  }

  app.use(cookieParser());
  const electron = getElectronConfig();
  if (electron) {
    /* Share the failure limit across setup reads and writes until desktop restart. */
    let attemptsRemaining = 5;
    app.use(API_ENDPOINTS.DBS, (req, res, next) => {
      if (attemptsRemaining && electron.hasSessionCookie(req.cookies)) {
        next();
        return;
      }
      if (attemptsRemaining) {
        attemptsRemaining--;
      }
      const error =
        attemptsRemaining ?
          "Invalid desktop session."
        : "Setup locked. Restart Prostgles Desktop to continue.";
      res.status(attemptsRemaining ? 403 : 423);
      if (req.method === "GET") {
        res.json({
          isElectron: true,
          initState: { state: "error", errorType: "init", error },
        } satisfies ProstglesState);
        return;
      }
      res.json(error);
    });
  }

  cliErrorReporting?.registerTunnel(app);
  app.use(json({ limit: "100mb" }));
  app.use(urlencoded({ extended: true, limit: "100mb" }));

  const http = _http.createServer(app);

  app.get("/index.html", (_req, res) => sendClientIndex(res));
  const serveBundle = express.static(DIRECTORIES.CLIENT_BUILD, {
    index: false,
    cacheControl: IS_PROD,
    maxAge: "1y",
    immutable: true,
  });
  for (const bundlePath of ["/js/*file", "/static/css/*file"]) {
    /* Missing bundles must never reach the login redirect or HTML fallback. */
    app.get(bundlePath, serveBundle, (_req, res) => {
      res.set("Cache-Control", "no-store").sendStatus(404);
    });
  }
  app.use(
    express.static(DIRECTORIES.CLIENT_BUILD, {
      index: false,
      cacheControl: false,
    }),
  );
  app.use(
    "/icons",
    express.static(DIRECTORIES.CLIENT_ICONS, {
      cacheControl: true,
      maxAge: "1y",
      index: false,
      fallthrough: false,
    }),
  );
  app.use(
    express.static(DIRECTORIES.CLIENT_STATIC, {
      cacheControl: true,
      maxAge: "1y",
      index: false,
    }),
  );
  app.use(
    "/screenshots",
    express.static(DIRECTORIES.DOCS_SCREENSHOTS, {
      index: false,
      cacheControl: false,
      fallthrough: false,
    }),
  );

  /* Bookmarks saved before the move to /auth/login may still use /login with a returnURL. */
  app.get("/login", (req, res) => {
    res.redirect(ROUTES.LOGIN + req.url.slice(req.path.length));
  });

  addImgToSvgProxyRoute(app);

  const io = new Server(http, {
    path: API_ENDPOINTS.WS_DBS,
    maxHttpBufferSize: 100e100,
    cors: {
      origin: (origin, cb) => {
        const { stateDatabaseConfig: database_config } = getAuthSetupData();
        const allowedOrigins = database_config?.cors?.allowedOrigins ?? [];
        const isAllowed =
          (origin && includes(allowedOrigins, origin)) ||
          allowedOrigins.includes("*");
        if (!isAllowed) {
          console.warn(
            `Blocked WS connection from origin: ${origin}. Allowed origins: ${allowedOrigins.join(", ")}`,
          );
        }
        cb(null, isAllowed);
      },
    },
  });

  // Log server-level events
  io.engine.on("connection_error", (err) => {
    console.error("Connection error :", err);
  });

  return {
    app,
    io,
    http,
  };
};
