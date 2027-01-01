import { workflowEnvNames } from "../runtimeSdk/workflowEnvNames";
import { getElectronConfig } from "@src/electronConfig";
import type { DBSSchema } from "@common/publishUtils";
import { startAgenticWorkflowSchema } from "@common/mcp/startAgenticWorkflowSchema";
import type { DBS } from "@src/index";
import {
  getJSONBObjectSchemaValidationError,
  getJSONBSchemaValidationError,
  getKeys,
  getSerialisableError,
  type JSONB,
  pickKeys,
} from "prostgles-types";
import type {
  DbPermissions,
  DockerMCPServerProxyHandler,
  McpProxyRequestContext,
} from "../../../../../DockerSandbox/dockerMCPServerProxy/dockerContainerAuthRegistry";
import { runContainerWithProxyAccess } from "../../../../../DockerSandbox/runContainerWithProxyAccess";
import {
  type AgenticWorkflowDefinition,
  type ProxyCallData,
  type ProxyCallDataDefinitions,
  type WORKFLOW_ENV_VARS,
  workflowLogSchema,
  workflowProgressSchema,
  workflowWarningSchema,
} from "../runtimeSdk/defineAgenticWorkflowHandlers.types";
import type { TableSchemaOpts } from "../runtimeSetup/getDefineAgenticWorkflowTsWithDbAndMcpTypes";
import { getOrchestrationContainerFiles } from "../runtimeSetup/getOrchestrationContainerFiles";
import type {
  WorkflowMessageHandler,
  WorkflowProgressHandler,
} from "../startAgenticWorkflow";
import { getVolumesFromUserInput } from "./getVolumesFromUserInput";

export const startAgenticWorkflowContainer = async (
  dbs: DBS,
  {
    workflow_function_definition,
    package_dependencies,
    user_id,
    connection_id,
    abortSignal,
    jobRunId,
  }: {
    workflow_function_definition: string;
    package_dependencies: undefined | Record<string, string>;
    user_id: string;
    connection_id: string;
    abortSignal: AbortSignal;
    jobRunId: string | undefined;
  },
  mode:
    | {
        type: "definitions-only";
        dbPermissions?: undefined;
        tableSchemaOpts: TableSchemaOpts;
        handler: (
          args: Extract<ProxyCallData, { type: "definitions" }>,
          ctx: McpProxyRequestContext,
        ) => Promise<void> | void;
      }
    | {
        type: "full";
        workflowRun: DBSSchema["agentic_workflow_runs"];
        onProgress: WorkflowProgressHandler | undefined;
        onLog: WorkflowMessageHandler | undefined;
        onWarning: WorkflowMessageHandler | undefined;
        messageId: DBSSchema["llm_messages"]["id"] | undefined;
        workflow: DBSSchema["agentic_workflows"];
        orchestratorChat: DBSSchema["llm_chats"];
        userInputValue: Record<string, unknown>;
        definition: AgenticWorkflowDefinition;
        dbPermissions: DbPermissions;
        executionMode: "parallel" | "series";
        handler: (
          args: Extract<ProxyCallData, { type: "agent" }>,
          ctx: McpProxyRequestContext,
        ) => Promise<unknown>;
      },
) => {
  const parsedUserInputValue =
    mode.type === "definitions-only" ?
      undefined
    : await getVolumesFromUserInput({
        isElectron: Boolean(getElectronConfig()),
        userInput: mode.workflow.definition_data.userInput,
        userInputValues: mode.userInputValue,
      });
  const workflowRun = mode.type === "full" ? mode.workflowRun : undefined;

  const mainHandler: DockerMCPServerProxyHandler = (ctx, req, res) => {
    if (mode.type !== "full") {
      res.status(400).json({ error: "Invalid request for current mode" });
      return;
    }
    const { data, error } = getJSONBSchemaValidationError(
      {
        type: {
          type: { enum: ["agent"] },
          agentName: "string",
          input: "string",
        },
      } as const,
      req.body,
    );
    data satisfies Extract<ProxyCallData, { type: "agent" }> | undefined;
    if (error !== undefined) {
      throw new Error("Invalid request data: " + error);
    }
    mode
      .handler(data, ctx)
      .then((result) => {
        res.json(result);
      })
      .catch((error) => {
        res.status(500).json(getSerialisableError(error));
      });
  };

  const workflowUpdateRoute = <
    Schema extends
      | typeof workflowProgressSchema
      | typeof workflowLogSchema
      | typeof workflowWarningSchema,
  >(
    schema: Schema,
    handle: (
      fullMode: Extract<typeof mode, { type: "full" }>,
      data: JSONB.GetObjectType<Schema>,
    ) => Promise<void> | undefined,
  ) => {
    const handler: DockerMCPServerProxyHandler = async (_ctx, req, res) => {
      if (mode.type !== "full") {
        res.status(400).json({ error: "Invalid request for current mode" });
        return;
      }
      const { data, error } = getJSONBObjectSchemaValidationError(
        schema,
        req.body,
      );
      if (error !== undefined) {
        throw new Error("Invalid request data: " + error);
      }
      abortSignal.throwIfAborted();
      await handle(mode, data);
      res.json({ success: true });
    };
    return {
      [`/${schema.type.enum[0]}`]: { method: "POST" as const, handler },
    };
  };

  const result = await runContainerWithProxyAccess(
    dbs,
    {
      jobRunId,
      user_id,
      mcpToolsScope:
        mode.type === "full" ?
          {
            messageId: mode.messageId,
            chat: mode.orchestratorChat,
          }
        : undefined,
      requestHandlers: {
        ["/definitions"]: {
          method: "POST",
          handler: (ctx, req, res) => {
            if (mode.type !== "definitions-only") {
              res
                .status(400)
                .json({ error: "Invalid request for current mode" });
              return;
            }
            const { data, error } = getJSONBSchemaValidationError(
              {
                type: {
                  type: { enum: ["definitions"] },
                  usedTables: "string[]",
                  definitions: {
                    type: pickKeys(
                      startAgenticWorkflowSchema,
                      getKeys({
                        agentDefinitions: 1,
                        databaseAccessDefinitions: 1,
                        name: 1,
                        userInput: 1,
                        orchestrationTools: 1,
                        containerConfiguration: 1,
                      } satisfies Record<
                        keyof Extract<
                          ProxyCallData,
                          { type: "definitions" }
                        >["definitions"],
                        1
                      >),
                    ),
                  },
                },
              } as const,
              req.body,
            );

            if (error !== undefined) {
              throw new Error("Invalid request data: " + error);
            }
            data satisfies undefined | ProxyCallDataDefinitions;
            void mode.handler(data, ctx);
          },
        },
        ["/agent"]: {
          method: "POST",
          handler: mainHandler,
        },
        ...workflowUpdateRoute(workflowLogSchema, ({ onLog }, { message }) =>
          onLog?.(message),
        ),
        ...workflowUpdateRoute(
          workflowWarningSchema,
          ({ onWarning }, { message }) => onWarning?.(message),
        ),
        ...workflowUpdateRoute(
          workflowProgressSchema,
          async ({ workflowRun, onProgress }, { percent, message }) => {
            if (percent < 0 || percent > 100) {
              throw new Error("Workflow progress must be between 0 and 100");
            }
            await dbs.agentic_workflow_runs.update(
              { id: workflowRun.id },
              { state: { $merge: [{ progressPercent: percent, message }] } },
            );
            await onProgress?.(percent, message);
          },
        ),
      },
    },
    {
      ...(mode.type === "full" ?
        pickKeys(mode.definition.containerConfiguration, [
          "timeout",
          "internetAccess",
        ])
      : {}),
      readOnly:
        mode.type === "full" ?
          mode.definition.containerConfiguration.readOnly
        : true,
      signal: abortSignal,
      networkMode:
        (
          mode.type === "full" &&
          mode.definition.containerConfiguration.internetAccess &&
          mode.definition.containerConfiguration.internetAccess !== "none"
        ) ?
          mode.definition.containerConfiguration.internetAccess
        : "bridge-internal",
      timeout:
        mode.type === "full" ?
          mode.definition.containerConfiguration.timeout
        : 30_000,
      volumes: parsedUserInputValue?.volumes,
      files: await getOrchestrationContainerFiles({
        dbs,
        userId: user_id,
        workflowTs: workflow_function_definition,
        package_dependencies,
        tableSchemaOpts:
          mode.type === "definitions-only" ?
            mode.tableSchemaOpts
          : {
              type: "full",
              ddlStatements:
                (
                  mode.workflow.definition_data.databaseAccessDefinitions
                    ?.mode === "custom"
                ) ?
                  mode.workflow.definition_data.databaseAccessDefinitions
                    .ddlStatements
                : undefined,
            },
        connection_id,
      }),
      environment: {
        [workflowEnvNames.mode]: mode.type,
        [workflowEnvNames.requireProgress]:
          mode.type === "full" && mode.onProgress ? "1" : "",
        [workflowEnvNames.userInput]:
          mode.type === "full" ?
            JSON.stringify(parsedUserInputValue?.userInputWithOverrides ?? {})
          : "{}",
        [workflowEnvNames.executionMode]:
          mode.type === "full" ? mode.executionMode : "series",
      } satisfies Omit<
        typeof WORKFLOW_ENV_VARS,
        typeof workflowEnvNames.mcpEndpoint
      >,
    },
    (log) => {
      if (!workflowRun) return;
      void dbs.agentic_workflow_runs
        .update(
          { id: workflowRun.id },
          {
            log,
          },
        )
        .catch((e) => {
          console.error("Failed to update workflow log:", e);
        });
    },
  );

  if (workflowRun) {
    await dbs.agentic_workflow_runs
      .update(
        { id: workflowRun.id },
        {
          state: {
            status:
              abortSignal.aborted ? "stopped"
              : result.state === "finished" ? "completed"
              : result.state === "timed-out" ? "timed-out"
              : result.state === "aborted" ? "stopped"
              : "error",
          },
          finished: new Date(),
          log: result.log,
        },
      )
      .catch((e) => {
        console.error("Failed to update workflow log:", e);
      });
  }
  return result;
};
