import type { DBSSchema } from "@common/publishUtils";
import { testDBConnection } from "@src/connectionUtils/testDBConnection";
import { connectionManager, type Connections } from "@src/index";
import { SQL_GRANT } from "@src/publish/getAllowedConnectionsFilter";
import { DatabaseError } from "pg";
import type { DBorTx } from "prostgles-server/dist/Prostgles";
import { isEqual } from "prostgles-types";

/** Compare PostgreSQL identities so host aliases and forwarded ports cannot hide the state cluster. */
export const canGrantSQL = async (db: DBorTx) => {
  const { stateClusterId } = connectionManager;
  if (!stateClusterId) {
    return false;
  }
  const projectClusterId = await getPostgresClusterId(db);
  return Boolean(projectClusterId && projectClusterId !== stateClusterId);
};

const PG_INSUFFICIENT_PRIVILEGE = "42501";

export const getPostgresClusterId = async (db: DBorTx) => {
  try {
    const { cluster } = await db.one<{ cluster: string }>(`
      SELECT (pg_catalog.pg_control_system()).system_identifier::text AS cluster
    `);
    return cluster;
  } catch (error) {
    if (
      error instanceof DatabaseError &&
      error.code === PG_INSUFFICIENT_PRIVILEGE
    ) {
      return null;
    }
    throw error;
  }
};

export const grantsSQL = (
  permissions: DBSSchema["access_control"]["dbPermissions"] | undefined,
) =>
  permissions?.type === SQL_GRANT.type &&
  permissions.allowSQL === SQL_GRANT.allowSQL;

export const validateSQLGrant = async (connection: Connections) => {
  if (connection.is_state_db) {
    throw new Error("Cannot grant Run SQL on the state database");
  }
  const current = connectionManager.prglConnections.get(connection.id);
  const db =
    current?.state === "started" ? current.prgl._db
    : current?.state === "initializing" ? current.db
    : undefined;
  if (db && isEqual(current?.con, connection)) {
    return assertSQLGrant(db);
  }
  await testDBConnection(connection, false, assertSQLGrant);
};

const assertSQLGrant = async (db: DBorTx) => {
  if (!(await canGrantSQL(db))) {
    throw new Error(
      "Cannot grant Run SQL. The server must verify that the connection uses a separate PostgreSQL cluster from the state database.",
    );
  }
};
