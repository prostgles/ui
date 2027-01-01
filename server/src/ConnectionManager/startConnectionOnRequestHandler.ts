import type { RequestHandler } from "express";
import { API_ENDPOINTS } from "@common/utils";
import { match } from "path-to-regexp";
import { upsertNamedExpressMiddleware } from "prostgles-server";
import type { ConnectionManager } from "./ConnectionManager";
import { tout } from "@src/utils/tout";

export const startConnectionOnRequestHandler = (manager: ConnectionManager) => {
  const matchers = [API_ENDPOINTS.WS_DB, API_ENDPOINTS.REST].map((route) =>
    match<{ id: string }>(route + "/:id", { end: false }),
  );
  const onConnectionRequestedHandler: RequestHandler = async (
    req,
    res,
    next,
  ) => {
    const { connections, db, dbs, startConnection, prglConnections } = manager;
    const connectionId = matchers
      .map((matcher) => matcher(req.path))
      .find((result) => result !== false)?.params.id;
    if (connectionId && db && dbs && !prglConnections.has(connectionId)) {
      const connection = connections?.find(
        (row) => row.id === connectionId && !row.is_state_db,
      );
      if (connection) {
        await startConnection(connection.id, dbs, db);
        await tout(1000);
        return res.redirect(307, req.originalUrl);
      }
    }
    next();
  };

  upsertNamedExpressMiddleware(
    manager.dbsServer.app,
    onConnectionRequestedHandler,
    "onConnectionRequestedHandler",
  );
};
