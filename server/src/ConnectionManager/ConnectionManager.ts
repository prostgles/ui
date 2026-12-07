import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import type { ConnectionDetails } from "@src/connectionUtils/getConnectionDetails";
import type { createHttpServer } from "@src/createHttpAndIOServers/createHttpServer";
import type { HttpAppSecurityOptions } from "@src/createHttpAndIOServers/setHttpAppSecurity";
import type e from "express";
import type { Express } from "express";
import type { Server as httpServer } from "http";
import type pg from "pg-promise/typescript/pg-subset";
import type { DB } from "prostgles-server/dist/Prostgles";
import type { FileTableConfig } from "prostgles-server/dist/ProstglesTypes";
import type { InitResult } from "prostgles-server/dist/initProstgles";
import type { SubscriptionHandler } from "prostgles-types";
import { isDefined } from "prostgles-types";
import type { DefaultEventsMap, Server } from "socket.io";
import type { SUser } from "../authConfig/sessionUtils";
import { getDbConnection } from "../connectionUtils/testDBConnection";
import { getConnectionPublish } from "../connectionPublish/getConnectionPublish";
import { getDataPath } from "../electronConfig";
import type { Connections, DBS, DatabaseConfigs } from "../index";
import { connectionManager } from "../index";
import type {
  ProstglesContext,
  ProstglesOnMountCleanup,
} from "../schemaConfig";
import { UNIQUE_DB_COLS } from "../tableConfig/tableConfigDatabaseConfig";
import { getConnectionHttpServer } from "./getConnectionHttpServer";
import { getConnectionServerFunctions } from "./getConnectionServerFunctions";
import { getHotReloadConfigs } from "./getHotReloadConfigs";
import { modifyClientFunctionSchema } from "./modifyClientFunctionSchema";
import { getSchemaConfig, resolveDatabaseConfig } from "./getSchemaConfig";
import {
  initConnectionManager,
  type CONNECTION_HOT_RELOAD_COLUMNS,
} from "./initConnectionManager";
import { parsePlugins } from "../Plugins/parsePlugins";
import { mergeDefinitions } from "../Plugins/mergeDefinitions";
import { startConnection } from "./startConnection";
import { setSyncUserSub } from "./setSyncUserSub";
import { statePrgl } from "../init/startProstgles";

export type ConnectionTableConfig = Pick<FileTableConfig, "referencedTables"> &
  Omit<Exclude<DatabaseConfigs["file_table_config"], null>, "referencedTables">;

export type User = DBSSchema["users"];

type PRGLInstanceStarted = {
  state: "started";
  jobWorkflowNames: Map<string, string>;
  isReady: boolean;
  socketPath: string;
  socketUrl: string | undefined;
  app: e.Express;
  io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>;
  con: Connections;
  dbConf: DatabaseConfigs;
  prgl: InitResult<void, SUser, ProstglesContext>;
  connectionInfo: ConnectionDetails;
  onMountCleanup: ProstglesOnMountCleanup | undefined;
  lastRestart: number;
  isSuperUser: boolean | undefined;
};
type PRGLInstanceError = {
  state: "error";
  socketPath: string;
  socketUrl: string | undefined;
  con: Connections;
  error: unknown;
};
type PRGLInstance =
  | {
      state: "initializing";
      initPromise: Promise<PRGLInstanceError | PRGLInstanceStarted>;
      con: Connections;
    }
  | PRGLInstanceStarted
  | PRGLInstanceError;

export class ConnectionManager {
  prglConnections: Map<string, PRGLInstance> = new Map();
  private connectionOperations = new Map<string, Promise<unknown>>();

  readonly jobsTableName = "prostgles_jobs";

  runConnectionOperation = <T>(conId: string, operation: () => Promise<T>) => {
    const previous = this.connectionOperations.get(conId);
    const result = (previous ?? Promise.resolve()).then(operation);
    // A failed operation must not prevent later restarts or cleanup.
    const settled = result.then(
      () => undefined,
      () => undefined,
    );
    this.connectionOperations.set(conId, settled);
    void settled.then(() => {
      if (this.connectionOperations.get(conId) === settled) {
        this.connectionOperations.delete(conId);
      }
    });
    return result;
  };

  withActiveConnection = async <T>(
    conId: string,
    operation: (connection: PRGLInstanceStarted) => Promise<T>,
  ) => {
    const connection = this.getActiveConnectionSilentFail(conId);
    if (!connection) return;

    return this.runConnectionOperation(conId, async () => {
      // Config sync may have replaced the instance while this callback waited.
      if (this.prglConnections.get(conId) !== connection) return;
      return operation(connection);
    });
  };
  dbsServer: {
    http: httpServer;
    app: e.Express;
    io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>;
    port: number;
  };
  dbs?: DBS;
  db?: DB;
  connections?: Connections[];
  database_configs?: (DatabaseConfigs & {
    connections: Pick<DBSSchema["connections"], "id">[];
    access_control_user_types: DBSSchema["access_control_user_types"][];
  })[];

  constructor(
    http: httpServer,
    app: Express,
    io: Server<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap, any>,
    port: number,
  ) {
    this.dbsServer = { http, app, io, port };
  }

  connectionHttpServers: Map<
    string,
    ReturnType<typeof createHttpServer> & {
      connectionId: string;
      config: {
        port: number | null;
        socketPath: string;
        web_app_directory: string | null;
        web_app_templated: boolean | null;
      } & HttpAppSecurityOptions;
      type?: "reusing_main_server";
    }
  > = new Map();

  getConnectionHttpServer = getConnectionHttpServer.bind(this);

  conSub?: SubscriptionHandler | undefined;
  dbConfSub?: SubscriptionHandler | undefined;
  dbConfigs: (DBSSchema["database_configs"] & {
    connections: Pick<
      DBSSchema["connections"],
      (typeof CONNECTION_HOT_RELOAD_COLUMNS)[number]
    >[];
    access_control_user_types: DBSSchema["access_control_user_types"][];
  })[] = [];
  init = initConnectionManager.bind(this);

  get connectionPorts() {
    return (
      this.connections
        ?.map((c) => (c.is_state_db ? undefined : c.port || undefined))
        .filter(isDefined) ?? []
    );
  }

  getConnectionsWithPublicAccess = () => {
    return this.dbConfigs.filter((c) =>
      c.access_control_user_types.some(
        (u) => u.user_type === USER_TYPES.PUBLIC,
      ),
    );
  };

  /**
   * If a connection was reloaded due to permissions change (revoke/grant) then
   * restart all other related connections that did not get this event
   *
   */
  onConnectionReload = (
    reloadedConnectionId: string,
    reloadedDatabaseConfigId: number,
  ) => {
    const delay = 1000;
    setTimeout(() => {
      Array.from(this.prglConnections.entries()).forEach(
        ([connectionId, activeConnection]) => {
          if (
            reloadedConnectionId !== connectionId &&
            activeConnection.state === "started" &&
            activeConnection.dbConf.id === reloadedDatabaseConfigId &&
            activeConnection.lastRestart < Date.now() - delay
          ) {
            void this.withActiveConnection(connectionId, (c) =>
              c.prgl.restart(),
            );
          }
        },
      );
    }, delay);
  };

  getActiveConnection = (connectionId: string) => {
    const prglCon = this.prglConnections.get(connectionId);
    if (!prglCon) throw "Connection not found";
    if (prglCon.state !== "started") throw "Connection not ready";
    return prglCon;
  };

  getActiveConnectionSilentFail = (connectionId: string) => {
    const prglCon = this.prglConnections.get(connectionId);
    if (prglCon?.state !== "started") return undefined;
    return prglCon;
  };

  cleanupOnMount = async (connection: PRGLInstanceStarted) => {
    const cleanup = connection.onMountCleanup;
    connection.onMountCleanup = undefined;
    if (!cleanup) return;
    try {
      await cleanup();
    } catch (error) {
      console.error("Error cleaning up connection onMount", error);
    }
  };

  setTableConfig = async (
    conId: string,
    {
      id: dbConfId,
      table_config_ts_disabled: disabled,
      config_sync,
    }: Pick<
      DBSSchema["database_configs"],
      "id" | "table_config_ts_disabled" | "config_sync"
    >,
    _connectionInfo: pg.IConnectionParameters<pg.IClient>,
  ) => {
    if (!this.dbs) throw "Dbs not ready";
    const prglCon = this.getActiveConnectionSilentFail(conId);
    await this.dbs.database_config_logs.update(
      { id: dbConfId },
      { table_config_logs: null },
    );
    if (!prglCon) return;
    const tableConfig =
      disabled ? undefined : getSchemaConfig(config_sync)?.config.tableConfig;
    await this.withActiveConnection(conId, (c) =>
      c.prgl.update({ tableConfig }),
    );
  };

  setOnMount = async (
    databaseConfigId: number,
    {
      id: conId,
      on_mount_ts_disabled: disabled,
    }: Pick<DBSSchema["connections"], "id" | "on_mount_ts_disabled">,
    _connectionInfo: pg.IConnectionParameters<pg.IClient>,
    config_sync?: DatabaseConfigs["config_sync"],
  ) => {
    if (!this.dbs) throw "Dbs not ready";
    const prglCon = this.getActiveConnectionSilentFail(conId);
    await this.dbs.database_config_logs.update(
      { id: databaseConfigId },
      { on_mount_logs: null },
    );
    if (!prglCon) return;
    if (disabled) {
      await this.cleanupOnMount(prglCon);
      return;
    }

    const onMount = getSchemaConfig(config_sync)?.config.onMount;
    if (!onMount) return;
    await this.cleanupOnMount(prglCon);
    const cleanup = await onMount({
      dbo: prglCon.prgl.db,
      db: prglCon.prgl._db,
      sql: prglCon.prgl.sql,
      tables: prglCon.prgl.getSchema(),
      reason: { type: "prgl.restart" },
      context: prglCon.prgl.context,
    });
    if (typeof cleanup === "function") {
      prglCon.onMountCleanup = cleanup;
    }
  };

  userSyncSubscriptions: SubscriptionHandler[] = [];
  stopUserSyncSubscriptions = async () => {
    await Promise.all(
      this.userSyncSubscriptions.splice(0).map((sub) => sub.unsubscribe()),
    );
  };
  sessionAccessSub?: SubscriptionHandler;
  userSyncSetup = Promise.resolve();
  userSyncWork = Promise.resolve();
  setSyncUserSub = setSyncUserSub.bind(this);

  /** Caller must hold the connection lifecycle queue. */
  updateConnectionAccess = async (connection: PRGLInstanceStarted) => {
    if (!this.dbs) throw "Dbs not ready";
    const { schemaConfig, databaseConfig } = resolveDatabaseConfig(
      connection.dbConf,
    );
    const configuredConnection = {
      ...connection.con,
      ...schemaConfig?.connection,
    };
    const [{ functions, functionOptions }, publish, plugins] =
      await Promise.all([
        getConnectionServerFunctions({
          schemaConfig,
          syncUsers: databaseConfig.sync_users,
          dbs: this.dbs,
          connection: connection.con,
        }),
        getConnectionPublish({
          dbConf: connection.dbConf,
          dbs: this.dbs,
          connection: connection.con,
        }),
        parsePlugins({
          dbs: this.dbs,
          conMgr: this,
          con: configuredConnection,
          app: connection.app,
          databaseConfig,
          schemaConfig,
        }),
      ]);
    await connection.prgl.update(
      {
        functions: mergeDefinitions(
          functions,
          plugins.functions,
          "Function group",
        ),
        publish,
        modifyClientFunctionSchema: modifyClientFunctionSchema(
          configuredConnection.function_options,
          { ...plugins.functionOptions, ...functionOptions },
          plugins.jobDisplays,
          connection.jobWorkflowNames,
        ),
      },
      true,
    );
  };

  accessControlSkippedFirst = false;
  accessControlListeners?: SubscriptionHandler[];
  accessControlHotReload = async () => {
    if (!this.dbs || this.accessControlListeners?.length) return;
    let previousDbIds: number[] = [];
    let previousUserAccess = new Map<DBSSchema["user_types"]["id"], string>();
    const onAccessChange = async (
      connIds: string[],
      changedUserTypes: DBSSchema["user_types"]["id"][],
    ) => {
      if (!this.accessControlSkippedFirst) {
        this.accessControlSkippedFirst = true;
        return;
      }
      console.log("onAccessChange");
      const nonAdminUserSessions = await this.dbs?.sessions.find(
        {
          $existsJoined: {
            users: {
              type: {
                $in: changedUserTypes.filter(
                  (type) =>
                    type !== USER_TYPES.ADMIN &&
                    type !== USER_TYPES.CONNECTION_ADMIN,
                ),
              },
            },
          },
        },
        { select: { id: 1 }, limit: null },
      );
      const sessionIds = nonAdminUserSessions?.map(({ id }) => id) ?? [];
      statePrgl?.invalidateAuth(sessionIds);
      return Promise.all(
        connIds.map((connection_id) =>
          this.withActiveConnection(connection_id, async (connection) => {
            connection.prgl.invalidateAuth(sessionIds);
            await this.updateConnectionAccess(connection);
          }),
        ),
      );
    };
    this.accessControlListeners = [
      await this.dbs.access_control.subscribe(
        {},
        {
          select: {
            database_id: 1,
            dbPermissions: 1,
            dbsPermissions: 1,
            access_control_connections: { connection_id: 1 },
            access_control_user_types: { user_type: 1 },
            access_control_methods: { published_method_id: 1 },
          },
          throttle: 1000,
        },
        async (connections) => {
          const userTypes = new Set(
            connections.flatMap(({ access_control_user_types }) =>
              access_control_user_types.map(({ user_type }) => user_type),
            ),
          );
          const currentUserAccess = new Map(
            [...userTypes].map((userType) => [
              userType,
              JSON.stringify(
                connections
                  .filter(({ access_control_user_types }) =>
                    access_control_user_types.some(
                      ({ user_type }) => user_type === userType,
                    ),
                  )
                  .map(({ access_control_user_types, ...rule }) => rule),
              ),
            ]),
          );
          const changedUserTypes = [
            ...new Set([
              ...previousUserAccess.keys(),
              ...currentUserAccess.keys(),
            ]),
          ].filter(
            (type) =>
              previousUserAccess.get(type) !== currentUserAccess.get(type),
          );
          previousUserAccess = currentUserAccess;
          const dbIds = Array.from(
            new Set(connections.map((c) => c.database_id)),
          );
          const affectedDbIds = Array.from(
            new Set([...previousDbIds, ...dbIds]),
          );
          previousDbIds = dbIds;
          const d: { connIds?: string[] } | undefined =
            await this.dbs?.connections.findOne(
              {
                $existsJoined: {
                  database_configs: { id: { $in: affectedDbIds } },
                },
              },
              { select: { connIds: { $array_agg: ["id"] } } },
            );
          await onAccessChange(d?.connIds ?? [], changedUserTypes);
          await this.setSyncUserSub();
        },
      ),
    ];
  };

  getFileFolderPath(
    connection?: Pick<Connections, (typeof UNIQUE_DB_COLS)[number]>,
  ) {
    if (!connection) return getDataPath("STORAGE");
    const conPath = UNIQUE_DB_COLS.map((f) => connection[f]).join("_");
    return getDataPath("STORAGE", conPath);
  }

  getConnectionDb(
    conId: string,
  ): Required<PRGLInstanceStarted>["prgl"]["db"] | undefined {
    const c = this.prglConnections.get(conId);
    if (c?.state !== "started") return undefined;
    return c.prgl.db;
  }

  async getNewConnectionDb(
    connId: string,
    opts?: pg.IConnectionParameters<pg.IClient>,
  ) {
    return getDbConnection(await this.getConnectionData(connId), opts);
  }

  getConnectionStartedInstance = (conId: string) => {
    const c = this.prglConnections.get(conId);
    if (c?.state !== "started") {
      throw "Connection not found";
    }
    return c;
  };

  disconnect = (conId: string): Promise<boolean> =>
    this.runConnectionOperation(conId, async () => {
      await cdbCache.get(conId)?.destroy();
      const conn = this.prglConnections.get(conId);
      let destroyed = false;
      if (conn?.state === "started") {
        await this.cleanupOnMount(conn);
        await conn.prgl.destroy();
        destroyed = true;
      }
      this.prglConnections.delete(conId);
      return destroyed;
    });

  async getConnectionData(connection_id: string) {
    const con = await this.dbs?.connections.findOne({ id: connection_id });
    if (!con) throw "Connection not found";

    return con;
  }

  setFileTable = async (
    con: DBSSchema["connections"],
    databaseConfig: DatabaseConfigs,
  ) => {
    const { dbs, db } = this;
    if (!dbs || !db) return;
    await this.withActiveConnection(con.id, async (activeConnection) => {
      const stateDatabaseConfig = await dbs.database_configs.findOne({
        $existsJoined: { connections: { is_state_db: true } },
      });
      if (!stateDatabaseConfig)
        throw new Error("State database config not found");

      const { config } = await getHotReloadConfigs({
        connectionManager: this,
        connection: con,
        databaseConfig,
        stateDatabaseConfig,
        dbs,
        _dbs: db,
      });
      await activeConnection.prgl.update(config);
    });
  };

  startConnection = (...args: Parameters<typeof startConnection>) =>
    this.runConnectionOperation(args[0], () =>
      startConnection.apply(this, args),
    );

  destroy = async () => {
    await this.conSub?.unsubscribe();
    await this.dbConfSub?.unsubscribe();
    await Promise.all(
      this.accessControlListeners?.map((l) => l.unsubscribe()) ?? [],
    );
    await this.userSyncSetup;
    await this.stopUserSyncSubscriptions();
    await this.sessionAccessSub?.unsubscribe();
    await this.userSyncWork;
    const connectionIds = new Set([
      ...this.prglConnections.keys(),
      ...this.connectionOperations.keys(),
    ]);
    await Promise.all(Array.from(connectionIds).map(this.disconnect));
  };
}

export const cdbCache = new Map<
  string,
  {
    db: DB;
    isSuperUser?: boolean;
    hasSuperUser?: boolean;
    opts?: pg.IConnectionParameters<pg.IClient>;
    destroy: () => Promise<void>;
  }
>();
export const getCDB = async (
  connId: string,
  opts?: pg.IConnectionParameters<pg.IClient>,
  isTemporary = false,
) => {
  const connIdWithOpts = !opts ? connId : `${connId}_${JSON.stringify(opts)}`;
  const cached = cdbCache.get(connIdWithOpts);
  if (!cached || cached.db.$pool.ending || isTemporary) {
    const destroy: () => Promise<void> = async () => {
      await db.$pool.end();
      cdbCache.delete(connIdWithOpts);
    };
    const db = await connectionManager.getNewConnectionDb(connId, {
      application_name: "prostgles getCDB",
      ...opts,
    });
    if (isTemporary) return { db, destroy, opts };
    cdbCache.set(connIdWithOpts, {
      db,
      destroy,
      opts,
    });
  }

  return cdbCache.get(connIdWithOpts)!;
};
export const getSuperUserCDB = async (connId: string, dbs: DBS) => {
  const dbInfo = await getCDB(connId);
  if (dbInfo.isSuperUser) return dbInfo;
  const connIdSuperUser = `${connId}_super_user`;
  if (dbInfo.hasSuperUser === false) {
    return dbInfo;
  } else if (dbInfo.hasSuperUser === true) {
    const su = cdbCache.get(connIdSuperUser);
    if (!su) throw "No super user db found";
    return su;
  }
  const _superUsers: { usename: string; is_current_user: boolean }[] =
    await dbInfo.db.any(
      `
    SELECT usename, "current_user"() = usename as is_current_user
    FROM pg_user WHERE usesuper = true
    `,
      {},
    );

  if (_superUsers.some((s) => s.is_current_user)) {
    const cached = cdbCache.get(connIdSuperUser);
    if (cached) {
      cached.hasSuperUser = true;
      cached.isSuperUser = true;
    }
    return dbInfo;
  }

  const superUsers = _superUsers.map((u) => u.usename);

  const conn = await dbs.connections.findOne({ id: connId });
  const connsWithSuperUser = await dbs.connections.find({
    db_host: conn!.db_host,
    db_port: conn!.db_port,
    db_user: { $in: superUsers },
  });

  const firstConn = connsWithSuperUser[0];
  if (firstConn) {
    const dbSu = await getCDB(
      connId,
      { user: firstConn.db_user, password: firstConn.db_pass! },
      true,
    );
    cdbCache.set(connIdSuperUser, {
      ...dbSu,
      isSuperUser: true,
      hasSuperUser: true,
    });

    const cached = cdbCache.get(connId);
    if (cached) {
      cached.hasSuperUser = true;
    }
    return cdbCache.get(connIdSuperUser)!;
  }
  const cached = cdbCache.get(connId);
  if (cached) {
    cached.hasSuperUser = false;
    cached.isSuperUser = false;
  }

  return dbInfo;
};
