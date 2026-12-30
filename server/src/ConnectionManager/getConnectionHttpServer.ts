import type { DBSSchema } from "@common/publishUtils";
import { getConnectionApiPaths } from "@common/utils";
import type { getIPPolicy } from "@src/authConfig/onUseOrSocketConnected";
import { createHttpServer } from "@src/createHttpAndIOServers/createHttpServer";
import { createIOWebsocketServer } from "@src/createHttpAndIOServers/createIOWebsocketServer";
import { setHttpAppSecurity } from "@src/createHttpAndIOServers/setHttpAppSecurity";
import { upsertNamedExpressMiddleware } from "prostgles-server";
import { isEqual } from "prostgles-types";
import type { ConnectionManager } from "./ConnectionManager";
import type { ConnectionHotReloadProperties } from "./getHotReloadConfigs";

export function getConnectionHttpServer(
  this: ConnectionManager,
  {
    connection,
    databaseConfig,
    socketPath,
    ipPolicy,
  }: {
    connection: ConnectionHotReloadProperties;
    databaseConfig: DBSSchema["database_configs"];
    socketPath: string;
    ipPolicy: ReturnType<typeof getIPPolicy>;
  },
) {
  const {
    id: connectionId,
    is_state_db,
    port,
    web_app_directory,
    web_app_templated,
    id,
  } = connection;
  const {
    cors,
    csp,
    cors_csp_devmode_enabled,
    trust_proxy,
    csp_add_defaults_enabled,
  } = databaseConfig;
  const config = {
    id,
    port,
    cors,
    csp,
    csp_add_defaults_enabled,
    cors_csp_devmode_enabled,
    socketPath,
    web_app_directory,
    web_app_templated,
    trust_proxy,
  };
  const { http, app } = this.dbsServer;
  const existingServer = this.connectionHttpServers.get(connectionId);
  if (existingServer) {
    /* A restart can reuse the HTTP server. Active connections already have the latest policy from the subscription. */
    if (!this.getActiveConnectionSilentFail(connectionId)) {
      existingServer.ipPolicy = ipPolicy;
    }
    const isReusingState = existingServer.type === "reusing_main_server";

    if (!isEqual(existingServer.config, config)) {
      if (
        isReusingState &&
        existingServer.config.port === port &&
        existingServer.config.socketPath === socketPath
      ) {
        /* Shared HTTP settings reload separately. Only Socket.IO consumes CORS here. */
        if (
          isEqual(existingServer.config.cors, cors) &&
          existingServer.config.cors_csp_devmode_enabled ===
            cors_csp_devmode_enabled
        ) {
          existingServer.config = config;
          return existingServer;
        }
        throw new Error(
          "TODO: swap socketio with wss to hot reload config without problems",
        );
      }
      this.connectionHttpServers.delete(connectionId);
      this.dbsServer.io.emit("server-restart-request");
      if (!isReusingState) {
        existingServer.http.close();
      }
      console.log(
        `${databaseConfig.db_name}: Connection ${connectionId} port changed, restarting server`,
      );
    } else {
      console.log(
        `${databaseConfig.db_name}: Reusing existing server for connection ${connectionId}`,
      );
      return existingServer;
    }
  }

  if (!is_state_db && !port && databaseConfig.config_sync?.type === "cli") {
    setHttpAppSecurity(
      app,
      databaseConfig,
      connection,
      this.dbsServer.port,
      this.connectionPorts,
    );
  }

  const newServer =
    is_state_db || !port ?
      {
        type: "reusing_main_server" as const,
        app,
        http,
        ...createIOWebsocketServer(
          {
            http,
            socketPath,
            cors,
            cors_csp_devmode_enabled,
          },
          { is_state_db, port },
          this.dbsServer.port,
        ),
      }
    : createHttpServer(
        {
          ...config,
          port,
          stateAppPort: this.dbsServer.port,
          is_state_db,
          connectionPorts: this.connectionPorts,
        },
        this.dbsServer.app,
      );
  const connectionServer = {
    ...newServer,
    connectionId,
    config,
    ipPolicy: existingServer?.ipPolicy ?? ipPolicy,
  };
  /* REST routes run before login middleware. Keep this guard in place across config updates. */
  const { rest } = getConnectionApiPaths(connection);
  upsertNamedExpressMiddleware(
    newServer.app,
    async (httpReq, res, next) => {
      const denied = await connectionServer.ipPolicy.checkIP({ httpReq, res });
      if (denied) {
        res.status(denied.httpCode).json({ error: denied.error });
        return;
      }
      next();
    },
    `checkIP-${connectionId}`,
    rest,
  );
  this.connectionHttpServers.set(connectionId, connectionServer);
  return connectionServer;
}
