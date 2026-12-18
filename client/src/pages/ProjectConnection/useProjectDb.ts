import type { DBHandlerClient } from "prostgles-client";
import {
  usePromise,
  useProstglesClient,
  type UseProstglesClientProps,
} from "prostgles-client";
import { useMemo } from "react";
import type { PrglProject } from "../../App";
import {
  getTables,
  type DBSchemaTableWithOptions,
} from "../../dashboard/Dashboard/getTables";
import { isPlaywrightTest } from "../../i18n/i18nUtils";
import type { ProjectProps } from "./ProjectConnection";
import { logClientEvents } from "./logClientEvents";

type PrglProjectStateError = {
  error: unknown;
  state: "error";
  errorType?: "connNotFound" | "databaseConfigNotFound" | "connectionError";
};
export type PrglProjectState =
  | {
      error?: undefined;
      state: "loading";
    }
  | PrglProjectStateError
  | (PrglProject & {
      /**
       * Used to re-render dashboard on db reconnect
       */
      dbKey?: string;
      error?: undefined;
      loading: false;
      state: "loaded";
    });

export const useProjectDb = ({
  prglState,
  connection,
  databaseId,
}: Pick<
  ProjectProps,
  "prglState" | "connection" | "databaseId"
>): PrglProjectState => {
  const {
    dbsMethods: { startConnection },
    dbs,
    dbsSql,
    dbsTables,
    dbsMethodSchema,
  } = prglState;

  const { id: connectionId, is_state_db } = connection;
  const pathInfo = usePromise(async () => {
    try {
      const { socketPath: path, socketUrl } =
        (await startConnection?.({ connectionId })) ?? {};
      if (!path) throw "No path";
      return { path, socketUrl } as const;
    } catch (error) {
      return { error, path: undefined, state: "error" } as const;
    }
  }, [startConnection, connectionId]);

  const prostglesClientOpts = useMemo(
    () =>
      ({
        endpoint: pathInfo?.socketUrl,
        socketOptions: {
          path: pathInfo?.path,
          transports: ["websocket"],
          reconnectionDelay: 1000,
          reconnection: true,
        },
        onDebug: logClientEvents,
        skip: !pathInfo?.path,
      }) satisfies UseProstglesClientProps,
    [pathInfo?.path, pathInfo?.socketUrl],
  );

  const dbPrgl = useProstglesClient(prostglesClientOpts);

  const dbState = useMemo(() => {
    try {
      if (!pathInfo) return;
      if ("error" in dbPrgl) {
        return {
          state: "error",
          error: dbPrgl.error || pathInfo.error || "ErrorUnknown",
          errorType: "connectionError",
        } satisfies PrglProjectStateError;
      }
      if (pathInfo.state === "error") {
        return pathInfo;
      }
      if (dbPrgl.isLoading) return;

      const { path } = pathInfo;
      return {
        path,
        dbPrgl,
        state: "loaded",
        loading: false,
      } as const;
    } catch (error) {
      return {
        error,
        state: "error",
        errorType: "connectionError",
      } satisfies PrglProjectStateError;
    }
  }, [dbPrgl, pathInfo]);

  const prglProject = useMemo(() => {
    if (dbState?.state !== "loaded") return;
    const {
      db,
      sql,
      methods,
      methodSchema = {},
      tableSchema,
      socket,
    } = dbState.dbPrgl;

    const { tables: dbTables = [] } = getTables(
      (tableSchema ?? []) as DBSchemaTableWithOptions[],
      db as DBHandlerClient,
      dbState.dbPrgl.joins,
      methodSchema,
    );

    const { path } = dbState;
    const prglProject: PrglProject = {
      dbKey: "db-onReady-" + Date.now(),
      databaseId,
      sql: is_state_db ? dbsSql : sql,
      db: is_state_db ? dbs : (db as DBHandlerClient),
      tables: is_state_db ? dbsTables : dbTables,
      methods: is_state_db ? dbsMethodSchema : methodSchema,
      projectPath: path,
      connectionId,
      connection,
    };

    if (isPlaywrightTest) {
      (window as any).db = db;
      (window as any).sql = sql;
      (window as any).dbSocket = socket;
      (window as any).dbMethods = methods;
    }
    return prglProject;
  }, [
    connection,
    connectionId,
    databaseId,
    is_state_db,
    dbState,
    dbsSql,
    dbs,
    dbsTables,
    dbsMethodSchema,
  ]);

  if (!dbState || dbState.state !== "loaded") {
    return dbState ?? { state: "loading" };
  }

  if (!prglProject) {
    return {
      state: "loading",
    } as const;
  }
  return {
    ...dbState,
    ...prglProject,
  };
};
