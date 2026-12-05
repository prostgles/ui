import type { ProstglesDbTools } from "@common/mcpUtils";
import { getConnectionUser } from "@src/ConnectionManager/getConnectionUser";
import { connectionManager } from "@src/index";
import { statePrgl } from "@src/init/startProstgles";
import { getTemplateUserConnection } from "@src/serverFunctions/askLLM/prostglesLLMTools/getTemplateUserConnection";
import type { JSONB } from "prostgles-types";
import type { McpCallContext } from "../ProstglesMCPServerTypes";
import { assertWorkflowSqlAllowed } from "./Prostgles/agenticWorkflow/assertWorkflowSqlAllowed";

export const runSqlTool = async (
  toolName: "execute_sql" | "execute_readonly_sql",
  {
    sql,
    query_params,
    query_timeout = 30,
  }: JSONB.GetObjectType<ProstglesDbTools["execute_sql"]["schema"]["type"]>,
  context: McpCallContext,
) => {
  const { chat, connection_id, user_id, jobRunId } = context;
  if (!sql) throw new Error("SQL query is required");
  const mode = chat.db_data_permissions?.mode;
  if (!mode || mode === "custom") {
    throw new Error("Chat does not have permissions to run SQL queries");
  }
  if (toolName === "execute_sql" && mode !== toolName) {
    throw new Error(
      "Chat does not have permissions to run SQL queries with commit",
    );
  }

  const prgl = await getSqlToolConnection(context);
  if (jobRunId || chat.parent_agentic_workflow_run_id) {
    assertWorkflowSqlAllowed(connection_id, mode);
  }
  const readOnly = toolName === "execute_readonly_sql";
  const { clientSchema, clientSql } = await prgl.getClientDBHandlers(
    { userId: user_id, runId: readOnly ? undefined : jobRunId },
    { allowSql: true },
  );
  if (!clientSchema.rawSQL) {
    throw new Error("You do not have permission to run SQL on this connection");
  }
  const queryWithTimeout =
    query_timeout && Number.isInteger(query_timeout) ?
      [`SET LOCAL statement_timeout to '${query_timeout}s'`, sql].join(";\n")
    : sql;
  if (!readOnly) {
    return clientSql(queryWithTimeout, query_params, { returnType: "rows" });
  }

  /* Keep the read-only database role even when the chat also allows writes. */
  const db = await getTemplateUserConnection(connection_id, { mode: toolName });
  return db.tx((tx) =>
    tx.any<Record<string, unknown>>(queryWithTimeout, query_params),
  );
};

const getSqlToolConnection = async ({
  connection_id,
  user_id,
  dbs,
}: McpCallContext) => {
  const activeConnection =
    connectionManager.getActiveConnectionSilentFail(connection_id);
  if (activeConnection) return activeConnection.prgl;
  if (!statePrgl) throw new Error("State database is not ready");

  const connection = await connectionManager.getConnectionData(connection_id);
  if (connection.is_state_db) return statePrgl;
  const user = await dbs.users.findOne({ id: user_id });
  if (!(await getConnectionUser(dbs, connection, user))) {
    throw new Error("Connection access denied");
  }
  await connectionManager.startConnection(connection_id, dbs, statePrgl._db);
  return connectionManager.getConnectionStartedInstance(connection_id).prgl;
};
