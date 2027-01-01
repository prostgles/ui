import { envNames } from "@common/envNames";
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import prostgles, {
  type ClientFunctionHandler,
  type OnReadyParams,
} from "prostgles-client";
import type {
  ClientSchemaFor,
  ClientUserType,
  DefaultClientSchemas,
  UserLike,
} from "prostgles-types";
import { Client } from "pg";
import type { ProjectRole } from "../cli/createProjectDatabase";
import { getConfigEnvironment } from "../cli/getConfigEnvironment";
import { startTestDatabases } from "./startTestDatabases";
import type {
  DBGeneratedSchema,
  DBSchema,
  GeneratedFunctionSchema,
} from "@common/DBGeneratedSchema";
import { getConnectionPaths } from "@common/utils";
import { sidKeyName, USER_TYPES } from "@common/authTypesAndConstants";
import { cleanupTestServices } from "./cleanupTestServices";
import { getPasswordHash } from "../authConfig/authUtils";
import { waitForTestUserSync } from "./waitForTestUserSync";

const STATE_SOCKET_PATH = "/ws-api-dbs";
const START_TIMEOUT_MS = 60_000;

export type ClientSchemaDefinition = {
  userType: string;
  schema: unknown;
};

export type ClientSchemaDefinitions = readonly ClientSchemaDefinition[];

export type TestDeploymentUser<UserKey extends string = string> = {
  /** Stable name used by connectStateAs/connectProjectAs. */
  key: UserKey;
  username?: string;
  /** Seeded login password equals this user type (defaults to "default"). */
  type?: string;
};

export type TestDeploymentSeedContext = {
  stateDatabase: Client;
  projectDatabase: Client;
};

export type CreateTestDeploymentOptions<
  Schemas extends ClientSchemaDefinitions = DefaultClientSchemas,
> = {
  /** Root of the app created by `prostgles create`. Defaults to the current working directory. */
  configPath?: string;
  /** App ID used in Docker and database names. */
  configId: string;
  /** Explicit PostgreSQL image override. By default DB.Dockerfile is built when present. */
  postgresImage?: string;
  /** Use "owner" for a dedicated non-superuser. Defaults to the server login. */
  projectRole?: ProjectRole;
  /** Use two disposable PostgreSQL clusters for Run SQL, ignoring shared test DB settings. */
  separateProjectCluster?: boolean;
  /** Explicit test collector. Never inherit a live DSN from the app. */
  sentryDsn?: string;
  /** Output file for deployment stdout and stderr. */
  logPath?: string;
  users?: TestDeploymentUser<ClientUserType<Schemas>>[];
  /** Runs after configured users with project access have synced, when user sync is enabled. */
  seed?: (context: TestDeploymentSeedContext) => void | Promise<void>;
  startupTimeoutMs?: number;
};

export type TestDeploymentClient<
  Schema = void,
  Functions extends ClientFunctionHandler = ClientFunctionHandler,
  User extends UserLike = UserLike,
> = OnReadyParams<Schema, Functions, User> & {
  disconnect: () => void;
};

export type TestDeployment<
  Schemas extends ClientSchemaDefinitions = DefaultClientSchemas,
  Functions extends ClientFunctionHandler = ClientFunctionHandler,
  User extends UserLike = UserLike,
> = {
  endpoint: string;
  /** Namespace for this deployment's managed Docker services. */
  instanceId: string;
  stateDatabaseName: string;
  projectDatabaseName: string;
  /** File containing deployment stdout and stderr. */
  logPath: string;
  /** PostgreSQL output, retained after cleanup. */
  databaseLogPath: string;
  /** Browser session for a seeded user, compatible with Playwright storageState. */
  storageStateAs: (userKey: ClientUserType<Schemas>) => {
    cookies: {
      name: string;
      value: string;
      domain: string;
      path: string;
      expires: number;
      httpOnly: boolean;
      secure: boolean;
      sameSite: "Lax";
    }[];
    origins: [];
  };
  dashboardUrl: string;
  connectStateAs: (
    userKey: ClientUserType<Schemas>,
  ) => Promise<
    TestDeploymentClient<
      DBGeneratedSchema,
      Partial<GeneratedFunctionSchema>,
      UserLike
    >
  >;
  connectProjectAs: <UserType extends ClientUserType<Schemas>>(
    userKey: UserType,
  ) => Promise<
    TestDeploymentClient<ClientSchemaFor<Schemas, UserType>, Functions, User>
  >;
  /**
   * Syncs as the first configured admin and closes old project clients. Returns
   * the updated connection and a fresh client; subscriptions are not restored.
   */
  syncSchema: () => Promise<{
    project: TestDeploymentClient<
      ClientSchemaFor<Schemas, "admin">,
      Functions,
      User
    >;
    connection: DBSchema["connections"];
  }>;
  dispose: () => Promise<void>;
};

const delay = async (milliseconds: number) =>
  await new Promise((resolve) => setTimeout(resolve, milliseconds));

const getFreePort = async () =>
  await new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a test port."));
        return;
      }
      server.close((error) => {
        if (error) reject(error);
        else resolve(address.port);
      });
    });
  });

const stopProcess = async (child: ChildProcess) => {
  if (child.exitCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once("exit", resolve));
  if (process.platform === "win32" || !child.pid) child.kill("SIGTERM");
  else process.kill(-child.pid, "SIGTERM");
  const didExit = await Promise.race([
    exited.then(() => true),
    delay(5_000).then(() => false),
  ]);
  if (didExit) return;
  if (process.platform === "win32" || !child.pid) child.kill("SIGKILL");
  else process.kill(-child.pid, "SIGKILL");
  await exited;
};

const waitForReady = async ({
  child,
  endpoint,
  getLogs,
  logPath,
  timeoutMs,
}: {
  child: ChildProcess;
  endpoint: string;
  getLogs: () => Promise<string>;
  logPath: string;
  timeoutMs: number;
}) => {
  const getLogDetails = async () => `Log file: ${logPath}\n${await getLogs()}`;
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (child.exitCode !== null) {
      throw new Error(
        `Prostgles test deployment exited with code ${child.exitCode}.\n${await getLogDetails()}`,
      );
    }
    const state = (await fetch(`${endpoint}/dbs`)
      .then(async (response) => await response.json())
      .catch(() => undefined)) as
      { initState?: { state?: string; error?: unknown } } | undefined;
    if (state?.initState?.state === "ok") return;
    if (state?.initState?.state === "error") {
      throw new Error(
        `Prostgles test deployment failed to start: ${JSON.stringify(state.initState.error)}\n${await getLogDetails()}`,
      );
    }
    await delay(200);
  }
  throw new Error(
    `Timed out waiting for Prostgles test deployment.\n${await getLogDetails()}`,
  );
};

const seedUsers = async (databaseUrl: string, users: TestDeploymentUser[]) => {
  const client = new Client({ connectionString: databaseUrl });
  const tokens = new Map<string, string>();
  await client.connect();
  try {
    await client.query("BEGIN");
    for (const userConfig of users) {
      if (tokens.has(userConfig.key)) {
        throw new Error(`Duplicate test user key: ${userConfig.key}`);
      }
      const id = randomUUID();
      const token = randomBytes(48).toString("hex");
      const userType = userConfig.type ?? USER_TYPES.DEFAULT;
      await client.query(
        `INSERT INTO users (id, username, password, type, status, passwordless_admin, last_updated)
         VALUES ($1, $2, $3, $4, 'active', false, $5)`,
        [
          id,
          userConfig.username ?? userConfig.key,
          getPasswordHash({ id }, userType),
          userType,
          Date.now(),
        ],
      );
      await client.query(
        `INSERT INTO sessions
          (id, user_id, user_type, expires, ip_address, type, user_agent)
         VALUES ($1, $2, $3, $4, '127.0.0.1', 'web', 'prostgles-test')`,
        [token, id, userType, Date.now() + 60 * 60 * 1000],
      );
      tokens.set(userConfig.key, token);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
  return tokens;
};

export const createTestDeployment = async <
  Schemas extends ClientSchemaDefinitions = DefaultClientSchemas,
  Functions extends ClientFunctionHandler = ClientFunctionHandler,
  User extends UserLike = UserLike,
>({
  configPath,
  configId,
  logPath,
  postgresImage,
  projectRole,
  separateProjectCluster = false,
  sentryDsn,
  seed,
  startupTimeoutMs = START_TIMEOUT_MS,
  users = [{ key: "admin", type: USER_TYPES.ADMIN }] as TestDeploymentUser<
    ClientUserType<Schemas>
  >[],
}: CreateTestDeploymentOptions<Schemas>): Promise<
  TestDeployment<Schemas, Functions, User>
> => {
  const resolvedConfigPath = path.resolve(configPath ?? process.cwd());
  const resolvedLogPath = path.resolve(
    logPath ??
      path.join(
        resolvedConfigPath,
        ".prostgles/test-logs",
        `${Date.now()}-${randomBytes(4).toString("hex")}.log`,
      ),
  );
  const configuredEnvironment = getConfigEnvironment(resolvedConfigPath);
  const databases = await startTestDatabases(
    {
      configPath: resolvedConfigPath,
      configId,
      postgresImage,
      projectRole,
      separateProjectCluster,
      startupTimeoutMs,
      logPath: `${resolvedLogPath}.postgres.log`,
    },
    configuredEnvironment,
  );
  const port = await getFreePort().catch(async (error: unknown) => {
    await databases.dispose();
    throw error;
  });
  const endpoint = `http://127.0.0.1:${port}`;
  const instanceId = `prostgles-test-${randomBytes(6).toString("hex")}`;
  const cliPath = path.resolve(__dirname, "../cli/cli.js");
  const logFile = await mkdir(path.dirname(resolvedLogPath), {
    recursive: true,
  })
    .then(async () => await open(resolvedLogPath, "w"))
    .catch(async (error: unknown) => {
      await databases.dispose();
      throw error;
    });
  const environment: NodeJS.ProcessEnv = {
    ...configuredEnvironment,
    [envNames.sentryDsn]: sentryDsn ?? "",
    NODE_ENV: "production",
    [envNames.adminPassword]: randomBytes(32).toString("base64url"),
    [envNames.adminUsername]: `prostgles_test_bootstrap_${randomBytes(4).toString("hex")}`,
    [envNames.pgServerUrl]: databases.state.url,
    [envNames.appPgServerUrl]: databases.project.url,
    [envNames.stateDbName]: databases.state.name,
    [envNames.appDbName]: databases.project.name,
    [envNames.instanceId]: instanceId,
    [envNames.uiHost]: "127.0.0.1",
    [envNames.uiPort]: String(port),
  };
  delete environment[envNames.isDocker];
  delete environment[envNames.test];
  delete environment[envNames.testLogPath];

  const child = spawn(
    process.execPath,
    [cliPath, "start", "--config", resolvedConfigPath],
    {
      cwd: resolvedConfigPath,
      detached: process.platform !== "win32",
      env: environment,
      stdio: ["ignore", logFile.fd, logFile.fd],
    },
  );
  await logFile.close();
  const getLogs = async () =>
    (await readFile(resolvedLogPath, "utf8")).slice(-20_000);
  const addLogPath = (error: unknown) => {
    const details = `Log file: ${resolvedLogPath}`;
    if (error instanceof Error && error.message.includes(details)) return error;
    return new Error(
      `${error instanceof Error ? error.message : "Test deployment failed."}\n${details}`,
      { cause: error },
    );
  };
  const clients = new Set<{ disconnect: () => void }>();
  const projectClients = new Set<{ disconnect: () => void }>();
  let disposed = false;

  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    for (const client of clients) client.disconnect();
    clients.clear();
    const processCleanup = await Promise.allSettled([stopProcess(child)]);
    const resourceCleanup = await Promise.allSettled([
      cleanupTestServices(instanceId),
      databases.dispose(),
    ]);
    const cleanupResults = [...processCleanup, ...resourceCleanup];
    const errors = cleanupResults
      .filter((result) => result.status === "rejected")
      .map((result) => result.reason as unknown);
    if (errors.length) throw new AggregateError(errors, "Test cleanup failed.");
  };

  try {
    await waitForReady({
      child,
      endpoint,
      getLogs,
      logPath: resolvedLogPath,
      timeoutMs: startupTimeoutMs,
    });
    const tokens = await seedUsers(databases.state.url, users);

    if (seed) {
      const stateDatabase = new Client({
        connectionString: databases.state.url,
      });
      const projectDatabase = new Client({
        connectionString: databases.project.url,
      });
      await Promise.all([stateDatabase.connect(), projectDatabase.connect()]);
      try {
        await waitForTestUserSync({
          stateDatabase,
          projectDatabase,
          projectDatabaseName: databases.project.name,
          timeoutMs: startupTimeoutMs,
        });
        await seed({ stateDatabase, projectDatabase });
      } finally {
        await Promise.all([stateDatabase.end(), projectDatabase.end()]);
      }
    }

    const connectionResult = new Client({
      connectionString: databases.state.url,
    });
    await connectionResult.connect();
    const connectionRows = await connectionResult.query<
      Pick<DBSchema["connections"], "id" | "url_path">
    >("SELECT id, url_path FROM connections WHERE db_name = $1", [
      databases.project.name,
    ]);
    await connectionResult.end();
    const [connection] = connectionRows.rows;
    if (!connection) {
      throw new Error("The CLI did not create its configured connection.");
    }

    const { id: connectionId } = connection;

    const getToken = (userKey: string) => {
      const token = tokens.get(userKey);
      if (!token) throw new Error(`Unknown test user: ${userKey}`);
      return token;
    };
    const trackClient = <
      ClientSchema,
      ClientFunctions extends ClientFunctionHandler,
      ClientUser extends UserLike,
    >(
      client: OnReadyParams<ClientSchema, ClientFunctions, ClientUser>,
    ): TestDeploymentClient<ClientSchema, ClientFunctions, ClientUser> => {
      const disconnect = () => {
        client.socket.disconnect();
        clients.delete(trackedClient);
        projectClients.delete(trackedClient);
      };
      const trackedClient = Object.assign(client, { disconnect });
      clients.add(trackedClient);
      return trackedClient;
    };
    const connectStateAs = async (userKey: ClientUserType<Schemas>) =>
      trackClient(
        await prostgles<DBGeneratedSchema, Partial<GeneratedFunctionSchema>>({
          endpoint,
          token: getToken(userKey),
          socketOptions: {
            path: STATE_SOCKET_PATH,
            transports: ["websocket"],
            reconnection: false,
            timeout: 10_000,
          },
        }),
      );
    const connectProjectAs = async <UserType extends ClientUserType<Schemas>>(
      userKey: UserType,
    ) => {
      const stateClient = await connectStateAs(userKey);
      try {
        const startConnection = (
          stateClient.methods as
            | {
                startConnection?: (args: {
                  connectionId: string;
                }) => Promise<
                  { socketPath: string; socketUrl?: string } | undefined
                >;
              }
            | undefined
        )?.startConnection;
        if (!startConnection) {
          throw new Error("startConnection is not available to the test user.");
        }
        const socketInfo = await startConnection({ connectionId });
        if (!socketInfo?.socketPath) {
          throw new Error("The project socket path was not returned.");
        }
        const project = trackClient(
          await prostgles<ClientSchemaFor<Schemas, UserType>, Functions, User>({
            endpoint: socketInfo.socketUrl ?? endpoint,
            token: getToken(userKey),
            socketOptions: {
              path: socketInfo.socketPath,
              transports: ["websocket"],
              reconnection: false,
              timeout: 10_000,
            },
          }),
        );
        projectClients.add(project);
        return project;
      } finally {
        stateClient.disconnect();
      }
    };
    const syncSchema = async () => {
      const admin = users.find(({ type }) => type === USER_TYPES.ADMIN);
      if (!admin) {
        throw new Error("Schema sync requires a configured admin test user.");
      }
      const state = await connectStateAs(admin.key);
      try {
        const sync = state.methods?.syncSchema;
        if (!sync) {
          throw new Error("syncSchema is not available to the test user.");
        }
        await sync({ connectionId, configPath: resolvedConfigPath });
        for (const project of projectClients) project.disconnect();
        const connection = await state.db.connections!.findOne({
          id: connectionId,
        });
        if (!connection) {
          throw new Error("The configured connection was not found.");
        }
        const project = (await connectProjectAs(
          admin.key,
        )) as TestDeploymentClient<
          ClientSchemaFor<Schemas, "admin">,
          Functions,
          User
        >;
        return { project, connection };
      } finally {
        state.disconnect();
      }
    };

    return {
      dashboardUrl: `${endpoint}${getConnectionPaths(connection).dashboard}`,
      storageStateAs: (userKey) => ({
        cookies: [
          {
            name: sidKeyName,
            value: getToken(userKey),
            domain: new URL(endpoint).hostname,
            path: "/",
            expires: -1,
            httpOnly: true,
            secure: false,
            sameSite: "Lax",
          },
        ],
        origins: [],
      }),
      connectProjectAs,
      connectStateAs,
      syncSchema,
      dispose,
      endpoint,
      instanceId,
      logPath: resolvedLogPath,
      databaseLogPath: `${resolvedLogPath}.postgres.log`,
      projectDatabaseName: databases.project.name,
      stateDatabaseName: databases.state.name,
    };
  } catch (error) {
    try {
      await dispose();
    } catch (cleanupError) {
      throw new AggregateError(
        [addLogPath(error), cleanupError],
        `Test deployment failed and cleanup also failed.\nLog file: ${resolvedLogPath}`,
      );
    }
    throw addLogPath(error);
  }
};
