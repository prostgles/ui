import { envNames } from "@common/envNames";
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, open, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { Client } from "pg";
import { isObject } from "prostgles-types";
import { cliFileNames } from "./cliFileNames";
import { TEST_DATABASE_NAMESPACE } from "./createProjectDatabase";

const DEFAULT_POSTGRES_IMAGE = "postgis/postgis:17-3.6-alpine";
const START_TIMEOUT_MS = 60_000;

export type TemporaryClusterConfig = {
  logPath: string;
  configPath: string;
  configId: string;
  postgresImage?: string;
  startupTimeoutMs?: number;
};

export type TemporaryCluster = {
  baseName: string;
  maintenance: Client;
  serverUrl: string;
};

export const startTemporaryCluster = async <T>(
  {
    image,
    prefix,
    startupTimeoutMs,
    logPath,
  }: Awaited<ReturnType<typeof getTemporaryClusterOptions>>,
  createDatabases: (cluster: TemporaryCluster) => Promise<T>,
) => {
  const runId = randomBytes(6).toString("hex");
  const baseName = `${TEST_DATABASE_NAMESPACE}${prefix ? `${prefix}_` : ""}${runId}`;
  const username = "prostgles_test";
  const password = randomBytes(24).toString("base64url");
  const containerName = baseName.replaceAll("_", "-");
  await runDocker(
    [
      "run",
      "--detach",
      `--name=${containerName}`,
      "--label=prostgles.test-deployment=true",
      "--publish=127.0.0.1::5432",
      `--env=${envNames.postgresUser}=${username}`,
      `--env=${envNames.postgresPassword}`,
      `--env=${envNames.postgresDatabase}=postgres`,
      image,
    ],
    { ...process.env, [envNames.postgresPassword]: password },
  );

  const logFile = await open(logPath, "w").catch(async (error: unknown) => {
    await removeContainer(containerName);
    throw error;
  });
  const logProcess = spawn("docker", ["logs", "--follow", containerName], {
    stdio: ["ignore", logFile.fd, logFile.fd],
  });
  const logsClosed = once(logProcess, "close").catch(console.error);
  await logFile.close();
  console.log(`PostgreSQL log file: ${logPath}`);

  const dispose = async () => {
    /* Stop before collecting the final logs so shutdown messages are retained. */
    try {
      await runDocker(["stop", "--time", "5", containerName]);
      logProcess.kill();
      await logsClosed;
      const logs = await runDocker(["logs", containerName]);
      await writeFile(logPath, logs.stdout + logs.stderr);
    } finally {
      logProcess.kill();
      await removeContainer(containerName);
    }
  };

  try {
    const { stdout } = await runDocker(["port", containerName, "5432/tcp"]);
    const address = stdout.trim();
    if (!/^127\.0\.0\.1:[1-9]\d*$/.test(address)) {
      throw new Error(
        `Expected a single PostgreSQL port bound to 127.0.0.1, got ${address}`,
      );
    }

    const serverUrl = `postgresql://${username}:${password}@${address}/postgres`;
    const startedAt = Date.now();
    let lastConnectionError: unknown;
    let maintenance: Client | undefined;
    while (Date.now() - startedAt < startupTimeoutMs) {
      const candidate = new Client({ connectionString: serverUrl });
      try {
        await candidate.connect();
        maintenance = candidate;
        break;
      } catch (error) {
        lastConnectionError = error;
        await candidate.end();
        await setTimeout(200);
      }
    }
    if (!maintenance) {
      const logs = await runDocker(["logs", containerName]);
      throw new Error(
        `Timed out waiting for the test PostgreSQL container.\n${logs.stdout}${logs.stderr}`,
        { cause: lastConnectionError },
      );
    }
    try {
      const databases = await createDatabases({
        baseName,
        maintenance,
        serverUrl,
      });
      return { ...databases, dispose };
    } finally {
      await maintenance.end();
    }
  } catch (error) {
    await dispose();
    throw new Error(`Temporary PostgreSQL setup failed. Log file: ${logPath}`, {
      cause: error,
    });
  }
};

export const getTemporaryClusterOptions = async ({
  configPath,
  configId,
  postgresImage,
  startupTimeoutMs = START_TIMEOUT_MS,
  logPath,
}: TemporaryClusterConfig) => {
  await mkdir(path.dirname(logPath), { recursive: true });
  const prefix = configId
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "_")
    .slice(0, 20);
  const dbDockerfile = path.join(configPath, cliFileNames.dbDockerfile);
  let image = postgresImage ?? process.env[envNames.testPostgresImage];
  if (!image && existsSync(dbDockerfile)) {
    image = `prostgles-test-${prefix.replaceAll("_", "-") || "app"}-db`;
    await runDocker([
      "build",
      "--quiet",
      `--file=${dbDockerfile}`,
      `--tag=${image}`,
      configPath,
    ]);
  }

  return {
    image: image ?? DEFAULT_POSTGRES_IMAGE,
    prefix,
    startupTimeoutMs,
    logPath,
  };
};

const execFileAsync = promisify(execFile);
const runDocker = async (args: string[], env = process.env) => {
  try {
    return await execFileAsync("docker", args, { env, maxBuffer: Infinity });
  } catch (error) {
    if (!isObject(error) || error.code !== "ENOENT") {
      throw error;
    }
    throw new Error(
      "Docker is required for Prostgles temporary databases. Install Docker and ensure its daemon is running.",
      { cause: error },
    );
  }
};

const removeContainer = async (containerName: string) => {
  try {
    await runDocker(["rm", "--force", "--volumes", containerName]);
  } catch (error) {
    if (!(
      error instanceof Error && error.message.includes("No such container")
    )) {
      throw error;
    }
  }
};
