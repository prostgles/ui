import { getConnectionUser } from "@src/ConnectionManager/getConnectionUser";
import {
  workflowJobRunner,
  type WorkflowJobRunner,
} from "@src/cli/overrides/createWorkflowJobDefiner";
import type { Connections, DBS } from "@src/index";
import type { SchemaConfig } from "@src/schemaConfig";
import type { ExecutionContext } from "prostgles-server";
import { getConfiguredWorkflow } from "./getConfiguredWorkflow";
import {
  startAgenticWorkflow,
  type WorkflowProgressHandler,
} from "./startAgenticWorkflow";

export const getStartAgenticWorkflow = ({
  dbs,
  connection,
  jobs,
  getExecution,
  connectionReady,
}: {
  dbs: DBS;
  connection: Connections;
  jobs: SchemaConfig["jobs"];
  getExecution: () => ExecutionContext | undefined;
  connectionReady: Promise<unknown>;
}) => {
  /* Share validation for concurrent starts of the same registered source. */
  const loading = new Map<string, ReturnType<typeof getConfiguredWorkflow>>();
  return async (
    name: string,
    input: Record<string, unknown>,
    options: {
      signal?: AbortSignal;
      executionMode?: "series" | "parallel";
      autoApproveAllTools?: boolean;
      onProgress?: WorkflowProgressHandler;
      [workflowJobRunner]?: WorkflowJobRunner;
    } = {},
  ): Promise<{ runId: number }> => {
    const execution = getExecution();
    let userId = execution?.user?.id;
    if (execution?.job) {
      const job = jobs?.definitions[execution.job.name];
      if (job?.workflowKey !== name || job.run !== options[workflowJobRunner]) {
        throw new Error(
          `Job "${execution.job.name}" can only start workflow "${name}" from its createWorkflowJobDefiner handler`,
        );
      }
      /* The runner can claim queued jobs before workflow registration finishes. */
      await connectionReady;
      if (job.trigger.type === "schedule") {
        const owner = await dbs.users.findOne({
          $existsJoined: {
            agentic_workflows: {
              connection_id: connection.id,
              source_key: name,
            },
          },
        });
        userId = (await getConnectionUser(dbs, connection, owner))?.id;
      }
    }
    if (!execution || !userId)
      throw new Error(
        "Workflow execution requires a user with access to the connection",
      );
    options.signal?.throwIfAborted();
    const pending =
      loading.get(name) ??
      getConfiguredWorkflow(dbs, connection.id, userId, name);
    loading.set(name, pending);
    const workflow = await pending.finally(() => {
      if (loading.get(name) === pending) loading.delete(name);
    });
    const [invocation] = execution.invocations;
    const relatedRecords =
      !invocation ? undefined
      : invocation.type === "function" ?
        invocation.relatedRecords.map(({ tableName, rowPart }) => ({
          tableName,
          row: rowPart,
        }))
      : invocation.rowParts.map((row) => ({
          tableName: invocation.tableName,
          row,
        }));
    const result = await startAgenticWorkflow({
      dbs,
      workflow,
      user: { id: userId },
      connection_id: connection.id,
      userInputValue: input,
      executionMode: options.executionMode ?? "series",
      autoApproveAllTools: options.autoApproveAllTools ?? false,
      signal: options.signal,
      onProgress: options.onProgress,
      invocationId: invocation?.id,
      relatedRecords,
      jobRunId: execution.runId,
    });
    if (result.state !== "finished") {
      const errorMessage =
        "error" in result && result.error ? JSON.stringify(result.error)
        : "log" in result ?
          result.log
            .filter(({ type }) => type === "stderr" || type === "error")
            .map(({ text }) => text)
            .join("")
        : "";
      const detail = errorMessage ? `: ${errorMessage}` : "";
      throw new Error(
        `Workflow run ${result.runId} ${JSON.stringify(workflow.name)} failed: ${result.state}${detail}`,
      );
    }
    return { runId: result.runId };
  };
};
