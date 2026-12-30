import { fromEntries } from "@common/utils";
import { getIPPolicy } from "@src/authConfig/onUseOrSocketConnected";
import { setHttpAppSecurity } from "@src/createHttpAndIOServers/setHttpAppSecurity";
import type { DB } from "prostgles-server/dist/Prostgles";
import {
  getKeys,
  getSerialisableError,
  isEqual,
  pickKeys,
} from "prostgles-types";
import type { DatabaseConfigs, DBS } from "../index";
import { type ConnectionManager } from "./ConnectionManager";
import { getHotReloadConfigs } from "./getHotReloadConfigs";
import { resolveDatabaseConfig } from "./getSchemaConfig";
import { saveCertificates } from "./saveCertificates";
import { startConnectionOnRequestHandler } from "./startConnectionOnRequestHandler";
import type { DBSSchema } from "@common/publishUtils";
import { subscribeToSessionAccessChanges } from "@src/authConfig/subscribeToSessionAccessChanges";
import { logTimedStep } from "../utils/logTimedStep";

export const CONNECTION_HOT_RELOAD_COLUMNS = [
  "id",
  "name",
  "port",
  "is_state_db",
  "web_app_directory",
  "web_app_templated",
  "db_name",
  "db_host",
  "db_port",
  "db_schema_filter",
  "db_watch_schema",
  "table_options",
  "function_options",
  "display_options",
] as const satisfies readonly (keyof DBSSchema["connections"])[];

export async function initConnectionManager(
  this: ConnectionManager,
  dbs: DBS,
  db: DB,
  beforeConfigSubscribe?: () => Promise<void>,
) {
  await this.userSyncSetup;
  await this.stopUserSyncSubscriptions();
  this.dbs = dbs;
  this.db = db;
  await this.sessionAccessSub?.unsubscribe();
  this.sessionAccessSub = await subscribeToSessionAccessChanges(dbs);

  let startupConfigApplied = !beforeConfigSubscribe;
  await this.conSub?.unsubscribe();
  const onConnections = (
    connections: NonNullable<ConnectionManager["connections"]>,
  ) => {
    saveCertificates(connections);
    connections.forEach((updatedConnection) => {
      const prglCon = this.getActiveConnectionSilentFail(updatedConnection.id);
      if (
        startupConfigApplied &&
        !prglCon &&
        (updatedConnection.port || updatedConnection.web_app_directory)
      ) {
        /** Auto start connections that are setup for API or Web app usage */
        void this.startConnection(updatedConnection.id, dbs, db).catch((e) => {
          throw new Error(
            `Error auto starting connection ${JSON.stringify(updatedConnection.name)} on server start: ` +
              JSON.stringify(getSerialisableError(e)),
          );
        });
      }
    });
    this.connections = connections;
  };
  this.conSub = await this.dbs.connections.subscribe({}, {}, onConnections);

  await this.dbConfSub?.unsubscribe();
  // Apply startup config before subscribing to avoid replaying its intermediate states.
  await beforeConfigSubscribe?.();
  startupConfigApplied = true;
  if (this.connections) onConnections(this.connections);

  const dbConfColumnListSelect = fromEntries(
    (await this.dbs.database_configs.getColumns())
      .filter((c) => !c.name.includes("table_schema_"))
      .map((c) => [c.name as keyof DBSSchema["database_configs"], 1] as const),
  );
  const onDatabaseConfigs = async (dbConfigs: typeof this.dbConfigs) => {
    this.dbConfigs = dbConfigs;
    const stateDatabaseConfig = dbConfigs.find((dc) =>
      dc.connections.some((c) => c.is_state_db),
    );
    if (!stateDatabaseConfig) {
      return;
    }
    const stateConnectionPort = stateDatabaseConfig.connections.find(
      ({ port }) => port,
    )?.port;
    const connections = dbConfigs.flatMap(getReloadConnections);
    /* A failed reload must not delay IP revocations on other servers. */
    await refreshIPPolicies(this, db, connections, stateDatabaseConfig);

    for (const { connection, databaseConfig, resolveConfig } of connections) {
      const app =
        connection.is_state_db ?
          this.dbsServer.app
        : this.getActiveConnectionSilentFail(connection.id)?.app;
      if (!app) {
        continue;
      }
      const resolvedConfig = resolveConfig();
      if (stateConnectionPort) {
        setHttpAppSecurity(
          app,
          resolvedConfig.databaseConfig,
          connection,
          stateConnectionPort,
          this.connectionPorts,
        );
      }
      if (connection.is_state_db) {
        continue;
      }
      await this.withActiveConnection(
        connection.id,
        async (activeConnection) => {
          const { config } = await getHotReloadConfigs({
            connectionManager: this,
            connection,
            resolvedConfig,
            stateDatabaseConfig,
            dbs,
            _dbs: db,
          });
          await activeConnection.prgl.update(config);
          activeConnection.dbConf = {
            ...activeConnection.dbConf,
            ...pickKeys(databaseConfig, getKeys(dbConfColumnListSelect)),
          };
        },
      );
      await this.setSyncUserSub();
    }
  };
  let resolveInitialConfig!: () => void;
  let rejectInitialConfig!: (error: unknown) => void;
  const initialConfig = new Promise<void>((resolve, reject) => {
    resolveInitialConfig = resolve;
    rejectInitialConfig = reject;
  });
  const finishInitialConfig = logTimedStep(
    "Applying initial connection settings",
  );
  this.dbConfSub = await this.dbs.database_configs.subscribe(
    {},
    {
      select: {
        ...dbConfColumnListSelect,
        connections: CONNECTION_HOT_RELOAD_COLUMNS.reduce(
          (a, name) => ({ ...a, [name]: 1 }),
          {},
        ), //{ id: 1, is_state_db: 1, port: 1 },
        access_control_user_types: "*",
        published_methods: "*",
      },
    },
    //@ts-ignore
    (dbConfigs: typeof this.dbConfigs, error?: unknown) => {
      if (error) {
        rejectInitialConfig(error);
        console.error("Error reading connection config", error);
        return;
      }
      void onDatabaseConfigs(dbConfigs).then(
        resolveInitialConfig,
        (error: unknown) => {
          rejectInitialConfig(error);
          console.error("Error applying connection config", error);
        },
      );
    },
  );
  // subscribe() returns before its async initial callback has finished.
  await initialConfig;
  finishInitialConfig();

  startConnectionOnRequestHandler(this);

  await this.accessControlHotReload();
}

const getReloadConnections = (
  databaseConfig: ConnectionManager["dbConfigs"][number],
) => {
  /* Share one resolution per database without opening disconnected projects. */
  let resolved: ReturnType<typeof resolveDatabaseConfig> | undefined;
  const resolveConfig = () =>
    (resolved ??= resolveDatabaseConfig(databaseConfig));
  return databaseConfig.connections.map((connection) => ({
    connection,
    databaseConfig,
    resolveConfig,
  }));
};

const refreshIPPolicies = async (
  manager: ConnectionManager,
  db: DB,
  connections: ReturnType<typeof getReloadConnections>,
  stateDatabaseConfig: DatabaseConfigs,
) => {
  await Promise.all(
    connections.map(async ({ connection, databaseConfig, resolveConfig }) => {
      const server = manager.connectionHttpServers.get(connection.id);
      if (!server) {
        return;
      }
      /* The REST guard can outlive a disconnected project. */
      const instance = manager.prglConnections.get(connection.id);
      const ipPolicy = getIPPolicy(db, {
        stateDatabaseConfig,
        connectionDatabaseConfig:
          !instance || instance.state === "error" ?
            databaseConfig
          : resolveConfig().databaseConfig,
      });
      if (isEqual(server.ipPolicy.allowlists, ipPolicy.allowlists)) {
        return;
      }
      server.ipPolicy = ipPolicy;
      await ipPolicy.recheckSockets(server.ioConnection);
    }),
  );
};
