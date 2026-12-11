import { DOCKER_USER_AGENT } from "@common/OAuthUtils";
import type { DBSSchema } from "@common/publishUtils";
import { tout } from "@src/utils/tout";
import { isEqual } from "prostgles-types";
import { type DBS } from "../index";
import { activePasswordlessAdminFilter } from "../init/initUsers";

export type AuthConfigForStateConnection = {
  stateDatabaseConfig: Omit<
    DBSSchema["database_configs"],
    "table_schema_positions" | "table_schema_transform"
  >;

  passwordlessAdmin:
    | (Pick<DBSSchema["users"], "id" | "type"> & {
        sessions: DBSSchema["sessions"][];
        activeSessions: DBSSchema["sessions"][];
      })
    | undefined;
};
export type ConnectionAuthSetup = {
  connectionDatabaseConfig: DBSSchema["database_configs"];
  connection: Pick<DBSSchema["connections"], "id" | "port" | "is_state_db">;
};

export type AuthConfigForConnection = AuthConfigForStateConnection &
  ({ type: "connection" } & ConnectionAuthSetup);
export type AuthConfigForStateOrConnection =
  | (AuthConfigForStateConnection & {
      type: "state";
    })
  | AuthConfigForConnection;

let authSetupData: AuthConfigForStateConnection | undefined;

export type AuthSetupDataListener = Promise<{
  destroy: () => Promise<void>;
}>;

export const subscribeToAuthSetupChanges = async (
  dbs: DBS,
  onChange: (auth: AuthConfigForStateConnection) => Promise<void>,
  oldListener: AuthSetupDataListener | undefined,
): AuthSetupDataListener => {
  await (await oldListener)?.destroy();
  let context: Partial<AuthConfigForStateConnection> = {};
  let latestAuthUpdate = Promise.resolve();
  let resolveInitialAuth!: () => void;
  let rejectInitialAuth!: (error: unknown) => void;
  const initialAuth = new Promise<void>((resolve, reject) => {
    resolveInitialAuth = resolve;
    rejectInitialAuth = reject;
  });
  /** Initial data callbacks can run while the subscriptions are being set up. */
  void initialAuth.catch(() => undefined);

  const onAuthError = (error: unknown) => {
    rejectInitialAuth(error);
    console.error("Failed to load state authentication", error);
  };

  const setContext = (changes: Partial<AuthConfigForStateConnection>) => {
    const newContext = { ...context, ...changes };
    if (isEqual(context, newContext)) return;
    context = newContext;
    const { stateDatabaseConfig, passwordlessAdmin } = context;
    if (!stateDatabaseConfig || !("passwordlessAdmin" in context)) return;

    const nextAuthSetupData: AuthConfigForStateConnection = {
      stateDatabaseConfig,
      passwordlessAdmin,
    };
    latestAuthUpdate = latestAuthUpdate
      .then(() => {
        authSetupData = nextAuthSetupData;
        return onChange(nextAuthSetupData);
      })
      .then(resolveInitialAuth, onAuthError);
  };

  const connectionSub = await dbs.database_configs.subscribeOne(
    {
      $existsJoined: { connections: { is_state_db: true } },
    },
    {
      select: {
        table_schema_positions: 0,
        table_schema_transform: 0,
      },
    },
    (stateDatabaseConfig, error?: unknown) => {
      if (!stateDatabaseConfig) {
        onAuthError(
          error ?? new Error("State database configuration is missing"),
        );
        return;
      }
      setContext({ stateDatabaseConfig });
    },
  );
  /** This is used to exclude docker-mcp session that changes frequently and causes page restart when running a docker mcp */
  const userAgentFilter = {
    user_agent: { $ne: DOCKER_USER_AGENT },
  };
  const passwordlessAdminSub = await dbs.users.subscribeOne(
    activePasswordlessAdminFilter,
    {
      select: {
        id: 1,
        type: 1,
        sessions: {
          $leftJoin: "sessions",
          select: "*",
          filter: userAgentFilter,
        },
        activeSessions: {
          $leftJoin: "sessions",
          select: "*",
          filter: {
            "expires.>": Date.now(),
            active: true,
            ...userAgentFilter,
          },
        },
      },
    },
    (passwordlessAdmin, error?: unknown) => {
      if (error !== undefined) {
        onAuthError(error);
        return;
      }
      setContext({ passwordlessAdmin });
    },
  );
  const destroy = async () => {
    await passwordlessAdminSub.unsubscribe();
    await connectionSub.unsubscribe();
    await latestAuthUpdate;
  };
  try {
    await initialAuth;
  } catch (error) {
    await destroy();
    throw error;
  }
  return { destroy };
};

export const waitForDatabaseConfig = async () => {
  while (!authSetupData?.stateDatabaseConfig) {
    console.warn("Delaying user request until GlobalSettings area available");
    await tout(500);
  }
  return authSetupData.stateDatabaseConfig;
};

export const getAuthSetupData = () => {
  return (
    authSetupData ?? {
      stateDatabaseConfig: undefined,
      globalSettings: undefined,
      passwordlessAdmin: undefined,
    }
  );
};
