import { fromEntries, getConnectionApiPaths } from "@common/utils";
import { setHttpAppSecurity } from "@src/createHttpAndIOServers/setHttpAppSecurity";
import type { DB } from "prostgles-server/dist/Prostgles";
import {
  getKeys,
  getSerialisableError,
  isDefined,
  pickKeys,
} from "prostgles-types";
import { type DBS } from "../index";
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
  "url_path",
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
        return;
      }
      const currentConnection = this.connections?.find(
        ({ id }) => id === updatedConnection.id,
      );
      if (
        prglCon?.io &&
        currentConnection &&
        currentConnection.url_path !== updatedConnection.url_path
      ) {
        prglCon.io.path(getConnectionApiPaths(updatedConnection).ws);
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
    for (const databaseConfig of dbConfigs) {
      for (const connectionPartialItem of databaseConfig.connections) {
        const prglCon = this.getActiveConnectionSilentFail(
          connectionPartialItem.id,
        );
        if (!prglCon && !connectionPartialItem.is_state_db) continue;
        const { schemaConfig, databaseConfig: configuredDatabaseConfig } =
          resolveDatabaseConfig(databaseConfig);
        const configuredConnection = {
          ...connectionPartialItem,
          ...schemaConfig?.connection,
        };
        const stateConnectionPort = stateDatabaseConfig?.connections
          .map((c) => c.port || undefined)
          .find(isDefined);
        const { is_state_db } = connectionPartialItem;
        const app = is_state_db ? this.dbsServer.app : prglCon?.app;
        if (app && stateDatabaseConfig && stateConnectionPort) {
          setHttpAppSecurity(
            app,
            configuredDatabaseConfig,
            configuredConnection,
            stateConnectionPort,
            this.connectionPorts,
          );
        }

        if (stateDatabaseConfig && prglCon?.prgl && !prglCon.con.is_state_db) {
          await this.withActiveConnection(
            connectionPartialItem.id,
            async (activeConnection) => {
              const { config: hotReloadConfig } = await getHotReloadConfigs({
                connectionManager: this,
                connection: connectionPartialItem,
                databaseConfig: databaseConfig,
                stateDatabaseConfig,
                dbs,
                _dbs: db,
              });
              await activeConnection.prgl.update(hotReloadConfig);
              activeConnection.dbConf = {
                ...activeConnection.dbConf,
                ...pickKeys(databaseConfig, getKeys(dbConfColumnListSelect)),
              };
            },
          );
          await this.setSyncUserSub();
        }
      }
    }
    this.database_configs = dbConfigs;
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
