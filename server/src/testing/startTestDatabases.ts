import { envNames } from "@common/envNames";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { Client, escapeIdentifier } from "pg";
import { createProjectDatabase } from "../cli/createProjectDatabase";
import { getCliDatabaseConfig } from "../cli/getCliDatabaseConfig";
import { startTemporaryDatabases } from "../cli/startTemporaryDatabases";

type TestDatabaseOptions = Parameters<typeof startTemporaryDatabases>[0] & {
  separateProjectCluster: boolean;
};

export const startTestDatabases = async (
  options: TestDatabaseOptions,
  environment: NodeJS.ProcessEnv,
) => {
  const projectRole = options.projectRole ?? "superuser";
  const serverUrl = environment[envNames.e2ePgServerUrl]?.trim();
  const prefix = environment[envNames.e2eDbNamesPrefix]?.trim();
  /* Keep Run SQL tests off the developer's configured PostgreSQL server. */
  if (options.separateProjectCluster || (!serverUrl && !prefix)) {
    return startTemporaryDatabases({
      ...options,
      projectRole,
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
    }
    await maintenance.query(
      `CREATE DATABASE ${escapeIdentifier(databases.state.name)}`,
    );
    const project = await createProjectDatabase({
      maintenance,
      name: databases.project.name,
      serverUrl: databases.serverUrl,
      projectRole,
    });
    return {
      state: databases.state,
      project,
      dispose: async () => {
        if (!project.owner) {
          return maintenance.end();
        }
        /* Keep the seeded database and remove the temporary login. */
        const admin = new Client({ connectionString: databases.project.url });
        try {
          await admin.connect();
          await admin.query(
            `REASSIGN OWNED BY ${project.owner} TO CURRENT_USER`,
          );
          await admin.query(`DROP ROLE ${project.owner}`);
        } finally {
          await Promise.all([admin.end(), maintenance.end()]);
        }
      },
    };
  } catch (error) {
    await maintenance.end();
    throw error;
  }
};
