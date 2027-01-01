import { cliErrorReporting } from "../cli/cliErrorReporting";
import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import { API_ENDPOINTS } from "@common/utils";
import { IS_PROD } from "@src/init/utils";
import { createProstgles } from "prostgles-server";
import {
  isPublishProfiles,
  type PublishProfile,
} from "prostgles-server/dist/PublishParser/publishTypesAndUtils";
import type { DBOFullyTyped } from "prostgles-server/dist/DBSchemaBuilder/DBSchemaBuilder";
import type { ClientSocketWithCachedData } from "prostgles-server/dist/DboBuilder/DboBuilder";
import { getErrorAsObject } from "prostgles-server/dist/DboBuilder/dboBuilderUtils";
import { getIsSuperUser, type DB } from "prostgles-server/dist/Prostgles";
import type { InitResult } from "prostgles-server/dist/initProstgles";
import { defineJoin, getKeys, pickKeys, type AnyObject } from "prostgles-types";
import { addLog } from "../Logger";
import { reportJobUserForeignKeyError } from "../Plugins/reportJobUserForeignKeyError";
import type { SUser } from "../authConfig/sessionUtils";
import { testDBConnection } from "../connectionUtils/testDBConnection";
import { log, restartProc } from "../index";
import { getServiceManager } from "../ServiceManager/getServiceManager";
import type {
  ProstglesContext,
  ProstglesOnMountCleanup,
} from "../schemaConfig";
import type { ConnectionManager, User } from "./ConnectionManager";
import { getConnectionOnReady } from "./connectionOnReady";
import { canGrantSQL, grantsSQL } from "../connectionPublish/canGrantSQL";
import { getConnectionPublish } from "../connectionPublish/getConnectionPublish";
import { getConnectionSocketPath } from "./getConnectionSocketPath";
import { getHotReloadConfigs } from "./getHotReloadConfigs";
import { resolveDatabaseConfig } from "./getSchemaConfig";
import { getCliTableConfigMigrations } from "../cli/getCliTableConfigMigrations";
import { syncSchemaConfigResources } from "./syncSchemaConfigResources";
import { getStartAgenticWorkflow } from "../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getStartAgenticWorkflow";
import { writeWorkflowTypes } from "../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getConfiguredWorkflow";
import { getStartAgent } from "../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/getStartAgent";
import { validateSchemaConfigActions } from "./validateSchemaConfigActions";
import { logTimedStep } from "../utils/logTimedStep";
import { getResetSharedWorkspaces } from "./getResetSharedWorkspaces";

export const startConnection = async function (
  this: ConnectionManager,
  connectionId: string,
  dbs: DBOFullyTyped<DBGeneratedSchema>,
  _dbs: DB,
  socket?: ClientSocketWithCachedData,
  restartIfExists = false,
): Promise<{ socketPath: string; socketUrl: string | undefined } | undefined> {
  let existingConnection = this.prglConnections.get(connectionId);
  if (existingConnection) {
    if (existingConnection.state === "initializing") {
      existingConnection = await existingConnection.initPromise;
      restartIfExists = false;
    }
    if (!restartIfExists) {
      if (existingConnection.state === "error") throw existingConnection.error;
      return pickKeys(existingConnection, ["socketPath", "socketUrl"]);
    }
  }

  const connection = await dbs.connections
    .findOne({ id: connectionId })
    .catch((e) => {
      console.error("Could not fetch connection", e);
      return undefined;
    });

  if (!connection) {
    throw new Error("Connection not found");
  }
  if (connection.is_state_db) {
    return {
      socketPath: API_ENDPOINTS.WS_DBS,
      socketUrl: undefined,
    };
  }
  const configsAtStart = this.dbConfigs;
  const initialDatabaseConfig = await dbs.database_configs.findOne({
    $existsJoined: { connections: { id: connection.id } },
  });
  if (!initialDatabaseConfig) {
    throw "databaseConfig not found";
  }
  const initialStateConfig = await dbs.database_configs.findOne({
    $existsJoined: { connections: { is_state_db: true } },
  });
  if (!initialStateConfig) {
    throw "State database config not found";
  }

  const { connectionInfo, isSSLModeFallBack } =
    await testDBConnection(connection);
  if (isSSLModeFallBack) {
    log(
      `testDBConnection ${JSON.stringify(connection.db_name)} switched to (sslmode=prefer fallback)`,
    );
  }

  const creatingPref = "connecting to " + JSON.stringify(connection.db_name);
  const existingInstance = this.prglConnections.get(connection.id);
  const prglInstance =
    existingInstance?.state === "initializing" ?
      await existingInstance.initPromise
    : existingInstance;

  const { socketPath, socketUrl } = getConnectionSocketPath(connection);
  if (
    prglInstance &&
    (!restartIfExists || existingInstance?.state === "initializing")
  ) {
    if (
      prglInstance.socketPath !== socketPath ||
      prglInstance.socketUrl !== socketUrl
    ) {
      console.error("socket_path changed");
      restartProc(() => {
        socket?.emit("server-restart-request");
      });

      if (prglInstance.state === "started") {
        log("disconnecting from ", Object.keys(prglInstance.con.db_name));
        await prglInstance.prgl.destroy();
      }
    } else {
      if (prglInstance.state === "error") {
        throw prglInstance.error;
      }
      log("reusing ", Object.keys(prglInstance));
      return { socketPath, socketUrl };
    }
  }
  log(creatingPref);

  let prgl: InitResult<void, SUser, ProstglesContext> | undefined;
  const connectionReady = new Promise<{
    socketPath: string;
    socketUrl: string | undefined;
  }>((resolve, reject) => {
    // Register initPromise below before running teardown or initialization.
    void Promise.resolve().then(async () => {
      const initState = {
        prglReady: false,
        onReadyCalled: false,
      };
      const setInitState = (newState: Partial<typeof initState>) => {
        Object.assign(initState, newState);
        if (initState.prglReady && initState.onReadyCalled) {
          resolve({ socketPath, socketUrl });
        }
      };

      try {
        if (restartIfExists && prglInstance?.state === "started") {
          await this.cleanupOnMount(prglInstance);
          await prglInstance.prgl.destroy();
        }
        /* Config notifications during connection setup or teardown can supersede either read. */
        const latestConfig = (initial: DBSSchema["database_configs"]) => {
          if (this.dbConfigs === configsAtStart) {
            return initial;
          }
          const latest = this.dbConfigs.find(({ id }) => id === initial.id);
          /* Keep only database columns from the joined subscription. */
          return latest ?
              { ...initial, ...pickKeys(latest, getKeys(initial)) }
            : initial;
        };
        const databaseConfig = latestConfig(initialDatabaseConfig);
        const stateDatabaseConfig = latestConfig(initialStateConfig);
        const {
          config: hotReloadConfig,
          connectionServers: { ioConnection, app },
          schemaConfig,
        } = await getHotReloadConfigs({
          connectionManager: this,
          connection,
          resolvedConfig: resolveDatabaseConfig(databaseConfig),
          stateDatabaseConfig,
          _dbs,
          dbs,
        });
        const watchSchema =
          connection.db_watch_schema ? "*"
          : !IS_PROD && databaseConfig.config_sync ? "hotReloadMode"
          : false;
        const {
          id: _id,
          connection: _connectionConfig,
          databaseConfig: _databaseConfig,
          schemaDiagram: _schemaDiagram,
          onInitSQL: _onInitSQL,
          onMount: _onMount,
          services: _services,
          workspaces: _workspaces,
          workflows: _workflows,
          accessControl: _accessControl,
          userTypes: _userTypes,
          llmCredentials: _llmCredentials,
          audit: _audit,
          alerts: _alerts,
          emailOutbox: _emailOutbox,
          publish: _publish,
          ...schemaProstglesOptions
        } = schemaConfig ?? {};
        const onMount = connection.on_mount_ts_disabled ? undefined : _onMount;

        const { disable_realtime } = connection;
        let onMountCleanup: ProstglesOnMountCleanup | undefined;
        let connectionStarted = false;
        const attachOnMountCleanup = () => {
          if (!connectionStarted || !onMountCleanup) return;
          const activeConnection = this.getActiveConnectionSilentFail(
            connection.id,
          );
          if (activeConnection && activeConnection.prgl === prgl) {
            activeConnection.onMountCleanup = onMountCleanup;
          } else {
            void Promise.resolve(onMountCleanup()).catch((error: unknown) => {
              console.error("Error cleaning up an unmounted onMount", error);
            });
          }
        };
        const setOnMountCleanup = (
          cleanup: Awaited<ReturnType<NonNullable<typeof onMount>>>,
        ) => {
          if (typeof cleanup !== "function") return;
          onMountCleanup = cleanup;
          attachOnMountCleanup();
        };
        const prostgles = createProstgles<void, SUser>();
        const connectionPublish: PublishProfile[] = [];
        let syncWorkflows: (() => Promise<void>) | undefined;
        const finishDatabaseSetup = logTimedStep(
          `Initializing database "${connection.name || connection.db_name}" (schema, hooks and TypeScript types)`,
        );
        prgl = await prostgles({
          ...schemaProstglesOptions,
          tableConfigMigrations: await getCliTableConfigMigrations(
            databaseConfig.config_sync,
            schemaProstglesOptions.tableConfigMigrations,
          ),
          dbConnection: connectionInfo,
          ...hotReloadConfig,
          watchSchema,
          disableRealtime: disable_realtime ?? undefined,
          transactions: true,
          joins: schemaProstglesOptions.joins ?? "inferred",
          createContext: async ({ getExecution, tables, dbo, db, reason }) => {
            if (reason.type === "init") {
              if (schemaConfig) {
                /* Rule hooks can reuse this connection while its initial config is being synced. */
                const starting = this.prglConnections.get(connectionId);
                if (starting?.state === "initializing") {
                  starting.db = db;
                }
                await validateSchemaConfigActions({
                  config: schemaConfig,
                  functions: hotReloadConfig.functions,
                  jobs: hotReloadConfig.jobs,
                  tables,
                  dbo,
                });
                syncWorkflows = await syncSchemaConfigResources({
                  dbs,
                  databaseId: databaseConfig.id,
                  connectionId,
                  tables,
                  rules: schemaConfig.accessControl,
                  userTypes: schemaConfig.userTypes,
                  workspaces: schemaConfig.workspaces,
                  workflows: schemaConfig.workflows,
                  llmCredentials: schemaConfig.llmCredentials,
                });
              }
              const publish = await getConnectionPublish({
                db,
                dbs,
                dbConf: databaseConfig,
                connection,
              });
              // Populate the shared array after schema setup, before publish initialization.
              if (typeof publish !== "function" && isPublishProfiles(publish)) {
                connectionPublish.push(...publish);
              }
            }
            return {
              serviceManager: getServiceManager(),
              resetSharedWorkspaces: getResetSharedWorkspaces({
                dbs,
                connectionId,
                tables,
                workspaces: schemaConfig?.workspaces,
                accessControl: schemaConfig?.accessControl,
                getExecution,
              }),
              startAgent: getStartAgent(dbs, connectionId, getExecution),
              startAgenticWorkflow: getStartAgenticWorkflow({
                dbs,
                connection,
                getExecution,
                jobs: hotReloadConfig.jobs,
                connectionReady,
              }),
            };
          },
          publish: connectionPublish,
          // DEBUG_MODE: true,
          onConnectionError: (error) => {
            const nonReconnectableErrorCodes = {
              "3D000": "Database does not exist",
              "28P01": "Invalid authentication credentials",
            };
            const errorCode = (error as AnyObject | undefined)?.code as string;
            if (errorCode && errorCode in nonReconnectableErrorCodes) {
              void this.disconnect(connection.id);
            }
          },
          publishRawSQL: async ({ user, db }) => {
            if (user?.type === USER_TYPES.ADMIN) {
              return true;
            }
            const dbPermissions = (
              await getAccessRule(dbs, user, databaseConfig.id, connection.id)
            )?.dbPermissions;
            return grantsSQL(dbPermissions) && canGrantSQL(db);
          },
          onLog: (event) => {
            addLog(event, connectionId);
            return reportJobUserForeignKeyError(event, {
              dbs,
              connectionId,
              databaseId: databaseConfig.id,
              jobsTableName: hotReloadConfig.jobs?.tableName,
            });
          },
          onReady: (params, update) => {
            if (
              !connection.on_mount_ts_disabled &&
              onMount &&
              params.reason.type === "init"
            ) {
              void Promise.resolve()
                .then(() => onMount(params))
                .then(setOnMountCleanup)
                .catch((e: unknown) => {
                  cliErrorReporting?.capture(e, "onMount");
                  void dbs.alerts.insert({
                    severity: "error",
                    message:
                      "On mount failed: " +
                      `\n\n${JSON.stringify(getErrorAsObject(e))}`,
                    database_config_id: databaseConfig.id,
                    connection_id: connection.id,
                    ui_path: { page: "/connection-config", section: "methods" },
                  });
                });
            }
            return getConnectionOnReady({
              connectionManager: this,
              dbs,
              connection,
              databaseConfig,
              onSetupReady: () => {
                setInitState({ onReadyCalled: true });
              },
            })(params, update);
          },
        });
        finishDatabaseSetup();
        this.prglConnections.set(connection.id, {
          state: "started",
          io: ioConnection,
          app,
          prgl,
          dbConf: databaseConfig,
          connectionInfo,
          socketPath,
          socketUrl,
          con: connection,
          isReady: false,
          onMountCleanup:
            typeof onMountCleanup === "function" ? onMountCleanup : undefined,
          isSuperUser: await getIsSuperUser(prgl._db),
          lastRestart: Date.now(),
        });
        await syncWorkflows?.();
        if (!IS_PROD && _workflows && databaseConfig.config_sync) {
          await writeWorkflowTypes(
            dbs,
            connectionId,
            _workflows,
            databaseConfig.config_sync.configPath,
          );
        }
        connectionStarted = true;
        attachOnMountCleanup();
        void this.setSyncUserSub();
        setInitState({ prglReady: true });
      } catch (e) {
        reject(e);
      }
    });
  });
  const result = connectionReady.catch(async (error: unknown) => {
    await prgl?.destroy();
    this.prglConnections.set(connection.id, {
      state: "error",
      error,
      socketPath,
      socketUrl,
      con: connection,
    });
    throw error;
  });

  this.prglConnections.set(connection.id, {
    state: "initializing",
    con: connection,
    db: undefined,
    initPromise: (async () => {
      try {
        await result;
      } catch (e) {
        console.error(e);
      }
      const existing = this.prglConnections.get(connection.id);
      if (!existing || existing.state === "initializing") {
        throw (
          "Initialization failed. Could not find a valid instance " +
          existing?.state
        );
      }
      return existing;
    })(),
  });

  return result;
};

const getAccessRuleFilter = (
  user: User | undefined,
  database_id: number,
  connection_id: string,
) => {
  return {
    $and: [
      {
        database_id,
        ...(user && {
          $existsJoined: {
            access_control_user_types: {
              user_type: user.type,
            },
          },
        }),
      },
      {
        $existsJoined: {
          access_control_connections: {
            connection_id,
          },
        },
      },
    ],
  };
};

export const getAccessRule = async (
  dbs: DBOFullyTyped<DBGeneratedSchema>,
  user: User | undefined,
  database_id: number,
  connection_id: string,
): Promise<DBSSchema["access_control"] | undefined> => {
  if (!user) return undefined;
  return await dbs.access_control.findOne(
    getAccessRuleFilter(user, database_id, connection_id),
  );
};
export const getAccessRules = async (
  dbs: DBOFullyTyped<DBGeneratedSchema>,
  database_id: number,
  connection_id: string,
) => {
  return await dbs.access_control.find(
    getAccessRuleFilter(undefined, database_id, connection_id),
    {
      select: {
        "*": 1,
        userTypes: defineJoin({
          $leftJoin: "access_control_user_types",
          select: "*",
        }),
      },
    },
  );
};
