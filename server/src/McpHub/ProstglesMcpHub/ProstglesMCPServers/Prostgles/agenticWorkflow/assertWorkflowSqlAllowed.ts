import { connectionManager } from "@src/index";
import type { DatabaseAccessDefinition } from "./runtimeSdk/defineAgenticWorkflow";

export const assertWorkflowSqlAllowed = (
  connectionId: string,
  mode: DatabaseAccessDefinition["mode"] | undefined,
) => {
  if (mode !== "execute_sql") return;
  const connection =
    connectionManager.getConnectionStartedInstance(connectionId);
  if (connection.prgl.options.audit) {
    throw new Error(
      "Workflows cannot use write-capable SQL when audit is enabled. Use custom table permissions or read-only SQL.",
    );
  }
};
