import type { GeneratedFunctionSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import type { DBS } from "@src/index";
import { statePrgl } from "@src/init/startProstgles";
import { startAgent } from "../../startAgent";
import { getValidatedMcpServerToolsAllowed } from "../definitionValidation/getValidatedMcpServerToolsAllowed";
import type { DefineAgenticWorkflow } from "../runtimeSdk/defineAgenticWorkflow";
import { createQueue } from "../runtimeSdk/defineAgenticWorkflowHandlers";
import { getAgentConfigWithDefaults } from "./getAgentConfigWithDefaults";
import { setupOrchestrationToolPermissions } from "./setupOrchestrationToolPermissions";
import { omitKeys } from "prostgles-types";

export const createWorkflowExecutionHandlers = async <
  P extends DefineAgenticWorkflow,
>(
  {
    agentDefinitions,
    containerConfiguration,
    signal,
    definition_override,
    orchestrationTools,
    databaseAccessDefinitions,
    mode,
    message_id,
    workflowRunId,
  }: Parameters<P>[0] & {
    signal?: AbortSignal;
    workflowRunId?: number;
    mode: "definitions-only" | "full";
    message_id: string | undefined;
  } & Pick<DBSSchema["agentic_workflows"], "definition_override">,
  {
    dbs,
    chatId,
    userId,
    connectionId,
  }: {
    dbs: DBS;
    chatId: number | undefined;
    userId: string;
    connectionId: string;
  },
  {
    runInSequence = true,
    autoApproveAllTools = false,
  }: {
    runInSequence?: boolean;
    autoApproveAllTools?: boolean;
  },
) => {
  if (!statePrgl) {
    throw new Error("Prostgles state is not initialized");
  }
  const { clientMethods } = await statePrgl.getClientDBHandlers(
    { userId },
    {
      methods: { askLLM: true },
    },
  );
  const dbsClientFunctions = clientMethods as unknown as {
    [K in keyof GeneratedFunctionSchema]: {
      run: GeneratedFunctionSchema[K];
    };
  };
  const agentHandlers = new Map<
    string,
    (agentInput: string, requestTimestamp: Date) => Promise<any>
  >();
  const started = Date.now();
  const user = await dbs.users.findOne({ id: userId });
  if (!user) {
    throw new Error(`User with id ${userId} not found`);
  }

  const { enqueueAgentExecution } = createQueue();
  const databaseAccess =
    definition_override?.databaseAccessDefinitions ?? databaseAccessDefinitions;
  const dbDataPermissions: DBSSchema["llm_chats"]["db_data_permissions"] =
    databaseAccess ?
      {
        ...(databaseAccess.mode === "custom" ?
          omitKeys(databaseAccess, ["ddlStatements"])
        : databaseAccess),
        auto_approve: autoApproveAllTools,
      }
    : null;

  const agentConfigsWithDefaults: Record<
    string,
    Awaited<ReturnType<typeof getAgentConfigWithDefaults>>
  > = {};
  for (const [agentName, config] of Object.entries(agentDefinitions ?? {})) {
    const configWithDefaults = await getAgentConfigWithDefaults(
      { agentName, agentConfig: config, definition_override },
      dbs,
    );

    agentConfigsWithDefaults[agentName] = configWithDefaults;

    const { tools, mcpServerConfigs } = configWithDefaults;

    const toolsWithInfo =
      tools &&
      (await getValidatedMcpServerToolsAllowed(
        dbs,
        tools,
        mcpServerConfigs,
        userId,
      ));

    const agentHandler = (input: string, requestTimestamp: Date) => {
      const run = () => {
        return startAgent(
          input,
          {
            name: agentName,
            toolsWithInfo,
            configWithDefaults,
            autoApproveAllTools,
            requestTimestamp,
            databaseAccess: dbDataPermissions,
          },
          {
            dbs,
            chatId,
            connectionId,
            userId,
            signal,
            askLLM: dbsClientFunctions.askLLM.run,
            started,
            timeout: containerConfiguration.timeout,
            messageId: message_id,
            workflowRunId,
          },
        );
      };

      if (!runInSequence) {
        return run();
      }
      return enqueueAgentExecution(() => run());
    };
    agentHandlers.set(agentName, agentHandler);
  }

  const orchestrationToolsWithInfo =
    orchestrationTools &&
    (await getValidatedMcpServerToolsAllowed(
      dbs,
      orchestrationTools,
      definition_override?.orchestratorMcpServerConfigs,
      userId,
    ));

  return {
    agentHandlers,
    agentConfigsWithDefaults,
    orchestrationToolsWithInfo,
    orchestratorChat:
      mode !== "full" ? undefined : (
        await setupOrchestrationToolPermissions({
          orchestrationToolsWithInfo,
          dbs,
          chatId,
          userId,
          connectionId,
          dbDataPermissions,
          autoApproveAllTools,
          messageId: message_id,
          workflowRunId,
        })
      ),
  };
};
