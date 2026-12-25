import { envNames } from "@common/envNames";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client, escapeIdentifier } from "pg";
import { getCliDatabaseConfig } from "../cli/getCliDatabaseConfig";
import { startTemporaryDatabases } from "../cli/startTemporaryDatabases";

export const startTestDatabases = async (
  options: Parameters<typeof startTemporaryDatabases>[0],
  environment: NodeJS.ProcessEnv,
) => {
  const serverUrl = environment[envNames.e2ePgServerUrl]?.trim();
  const prefix = environment[envNames.e2eDbNamesPrefix]?.trim();
  if (!serverUrl && !prefix) {
    return startTemporaryDatabases({
      ...options,
      postgresImage:
        options.postgresImage ?? environment[envNames.testPostgresImage],
    });
  }
  if (!serverUrl || !prefix) {
    throw new Error(
      `Set both ${envNames.e2ePgServerUrl} and ${envNames.e2eDbNamesPrefix}, or neither to use temporary Docker databases.`,
    );
  }
  const databases = getCliDatabaseConfig({
    [envNames.pgServerUrl]: serverUrl,
    [envNames.stateDbName]: `${prefix}_state_db`,
    [envNames.appDbName]: `${prefix}_app_db`,
  });
  const maintenance = new Client({ connectionString: databases.serverUrl });
  try {
    await maintenance.connect();
    const {
      rows: [lock],
    } = await maintenance.query<{ acquired: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS acquired",
      [`prostgles-e2e:${prefix}`],
    );
    if (!lock?.acquired) {
      throw new Error(
        `Test databases for ${prefix} are already in use. Run tests serially or use another ${envNames.e2eDbNamesPrefix}.`,
      );
    }
    const {
      rows: [current],
    } = await maintenance.query<{ name: string }>(
      "SELECT current_database() AS name",
    );
    if (
      [databases.state.name, databases.project.name].includes(current!.name)
    ) {
      throw new Error(
        `${envNames.e2ePgServerUrl} must use a maintenance database, not either test database.`,
      );
    }
    await mkdir(path.dirname(options.logPath), { recursive: true });
    await writeFile(
      options.logPath,
      `Recreating ${databases.state.name} and ${databases.project.name}. Databases are retained after tests; PostgreSQL server logs remain on the configured server.\n`,
    );
    for (const { name } of [databases.state, databases.project]) {
      const identifier = escapeIdentifier(name);
      await maintenance.query(
        `DROP DATABASE IF EXISTS ${identifier} WITH (FORCE)`,
      );
      await maintenance.query(`CREATE DATABASE ${identifier}`);
    }
    return {
      state: databases.state,
      project: databases.project,
      dispose: () => maintenance.end(),
    };
  } catch (error) {
    await maintenance.end();
    throw error;
  }
};
