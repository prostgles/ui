import { randomBytes } from "node:crypto";
import { type Client, escapeIdentifier, escapeLiteral } from "pg";
import { getDatabaseConfig } from "./getCliDatabaseConfig";

export const TEST_DATABASE_NAMESPACE = "prostgles_test_";

export type ProjectRole = "owner" | "superuser";

export const createProjectDatabase = async ({
  maintenance,
  serverUrl,
  name,
  projectRole,
}: {
  maintenance: Client;
  serverUrl: string;
  name: string;
  projectRole: ProjectRole;
}) => {
  const database = escapeIdentifier(name);
  if (projectRole === "superuser") {
    const config = getDatabaseConfig({ serverUrl, name });
    await maintenance.query(`CREATE DATABASE ${database}`);
    return { ...config, owner: undefined };
  }
  const user = `${TEST_DATABASE_NAMESPACE}${randomBytes(12).toString("hex")}`;
  const password = randomBytes(24).toString("base64url");
  const config = getDatabaseConfig({
    serverUrl,
    name,
    credentials: { user, password },
  });
  const owner = escapeIdentifier(user);
  await maintenance.query(
    `CREATE ROLE ${owner} LOGIN PASSWORD ${escapeLiteral(password)}`,
  );
  try {
    await maintenance.query(`CREATE DATABASE ${database} OWNER ${owner}`);
  } catch (error) {
    await maintenance.query(`DROP ROLE ${owner}`);
    throw error;
  }
  return { ...config, owner };
};
