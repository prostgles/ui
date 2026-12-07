import type { RequiredKeepUndefined } from "@common/utils";
import { getAuthSetupData } from "@src/authConfig/subscribeToAuthSetupChanges";
import { generatedFolderName, srcFolderName } from "@src/cli/cliTemplateFiles";
import { IS_PROD } from "@src/init/utils";
import type { ProstglesContext } from "@src/schemaConfig";
import { join } from "path";
import type { DB } from "prostgles-server/dist/Prostgles";
import type { UpdatableOptions } from "prostgles-server/dist/initProstgles";
import { parsePlugins } from "../Plugins/parsePlugins";
import type { SUser } from "../authConfig/sessionUtils";
import type { Connections, DBS, DatabaseConfigs } from "../index";
import type { ConnectionManager } from "./ConnectionManager";
import { getRestApiConfig } from "./connectionManagerUtils";
import { getConnectionAuth } from "./getConnectionAuth";
import { getConnectionServerFunctions } from "./getConnectionServerFunctions";
import { getConnectionSocketPath } from "./getConnectionSocketPath";
import {
  resolveDatabaseConfig,
  validateUserSyncConfig,
} from "./getSchemaConfig";
import type { CONNECTION_HOT_RELOAD_COLUMNS } from "./initConnectionManager";
import { modifyClientFunctionSchema } from "./modifyClientFunctionSchema";
import { modifyClientSchema } from "./modifyClientSchema";
import { getAuditActorTableConfig } from "./getAuditActorTableConfig";
import { applyUserSyncTableConfig } from "./applyUserSyncTableConfig";

export type HotReloadConfigOptions = RequiredKeepUndefined<
  Pick<
    UpdatableOptions<void, SUser, ProstglesContext>,
    | "fileTable"
    | "restApi"
    | "schemaFilter"
    | "auth"
    | "io"
    | "audit"
    | "tableConfig"
    | "tableHooks"
    | "functions"
    | "jobs"
    | "tsGeneratedTypesDir"
    | "tsGeneratedTypesFunctionsPath"
    | "modifyClientSchema"
    | "modifyClientFunctionSchema"
  >
>;

export type ConnectionHotReloadProperties = Pick<
  Connections,
  (typeof CONNECTION_HOT_RELOAD_COLUMNS)[number]
>;

export const getHotReloadConfigs = async ({
  dbs,
  _dbs,
  connection,
  databaseConfig,
  connectionManager,
  stateDatabaseConfig,
  jobWorkflowNames,
}: {
  jobWorkflowNames?: ReadonlyMap<string, string>;
  connectionManager: ConnectionManager;
  connection: ConnectionHotReloadProperties;
  databaseConfig: DatabaseConfigs;
  stateDatabaseConfig: DatabaseConfigs;
  dbs: DBS;
  _dbs: DB;
}) => {
  const resolved = resolveDatabaseConfig(databaseConfig);
  /* A saved connection can load an edited config file without a table write. */
  validateUserSyncConfig(resolved);
  const { schemaConfig, databaseConfig: configuredDatabaseConfig } = resolved;
  const configuredConnection = {
    ...connection,
    ...schemaConfig?.connection,
  };
  const { socketPath, socketUrl } = getConnectionSocketPath(connection);
  const connectionServers = connectionManager.getConnectionHttpServer({
    connection: configuredConnection,
    databaseConfig: configuredDatabaseConfig,
    socketPath,
  });
  const { app } = connectionServers;

  const restApi = getRestApiConfig(
    app,
    configuredConnection,
    configuredDatabaseConfig,
  );

  const {
    fileTable,
    tableConfig: pluginTableConfig,
    tableHooks,
    jobs,
    tableOptions,
    functions,
    functionOptions: pluginFunctionOptions,
    jobDisplays,
    jobNamesByWorkflowKey,
  } = await parsePlugins({
    schemaConfig,
    dbs,
    con: configuredConnection,
    conMgr: connectionManager,
    app,
    databaseConfig: configuredDatabaseConfig,
  });
  const tableConfig = await applyUserSyncTableConfig({
    dbs,
    tableConfig: pluginTableConfig,
    databaseConfig: configuredDatabaseConfig,
    stateDatabaseId: stateDatabaseConfig.id,
  });

  const auth = await getConnectionAuth(app, dbs, _dbs, {
    type: "connection",
    stateDatabaseConfig,
    connectionDatabaseConfig: configuredDatabaseConfig,
    connection: configuredConnection,
    passwordlessAdmin: getAuthSetupData().passwordlessAdmin,
  });
  const activeConnection = connectionManager.getActiveConnectionSilentFail(
    connection.id,
  );

  if (activeConnection) {
    activeConnection.app = app;
    activeConnection.io = connectionServers.ioConnection;
    activeConnection.socketPath = socketPath;
    activeConnection.socketUrl = socketUrl;
  }

  const { config_sync } = configuredDatabaseConfig;
  const {
    web_app_templated,
    web_app_directory,
    db_schema_filter,
    db_watch_schema,
  } = configuredConnection;

  const { functions: connectionFunctions, functionOptions } =
    await getConnectionServerFunctions({
      schemaConfig,
      syncUsers: configuredDatabaseConfig.sync_users,
      dbs,
      connection,
    });
  for (const groupName of Object.keys(functions ?? {})) {
    if (connectionFunctions[groupName])
      throw new Error(
        `Function group "${groupName}" conflicts with a plugin definition`,
      );
  }

  return {
    config: {
      io: connectionServers.ioConnection,
      restApi,
      fileTable,
      tableConfig: getAuditActorTableConfig(tableConfig, schemaConfig?.audit),
      tableHooks,
      jobs,
      audit: schemaConfig?.audit,
      auth,
      schemaFilter: db_schema_filter ?? { public: 1 },
      tsGeneratedTypesDir:
        IS_PROD ? undefined
        : web_app_templated && web_app_directory ?
          join(web_app_directory, "client", "src", "api")
        : db_watch_schema && config_sync?.type === "cli" ?
          join(config_sync.configPath, generatedFolderName)
        : undefined,
      tsGeneratedTypesFunctionsPath:
        !IS_PROD && db_watch_schema && config_sync?.type === "cli" ?
          join(config_sync.configPath, srcFolderName, "index.ts")
        : undefined,
      functions: { ...connectionFunctions, ...functions },
      modifyClientFunctionSchema: modifyClientFunctionSchema(
        configuredConnection.function_options,
        { ...pluginFunctionOptions, ...functionOptions },
        jobDisplays,
        jobWorkflowNames ?? activeConnection?.jobWorkflowNames,
      ),
      modifyClientSchema: (table, tableConfig, userData, auditConfig) =>
        modifyClientSchema({
          connection: configuredConnection,
          databaseConfig: configuredDatabaseConfig,
          table,
          tableConfig,
          userData,
          auditConfig,
          jobsTableName: jobs?.tableName,
          pluginTableOptions: tableOptions,
        }),
    } satisfies HotReloadConfigOptions,
    connectionServers,
    schemaConfig,
    jobNamesByWorkflowKey,
  };
};
