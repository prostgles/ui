import type { GeneratedFunctionSchema } from "@common/DBGeneratedSchema";
import { getProstglesMCPFullToolName } from "@common/mcpUtils";
import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import type { DBS } from "@src/index";
import {
  getAgentErrorMessage,
  getChatStopMessage,
  getLastAgentToolCalls,
  setAgentFailureIfRunning,
} from "@src/serverFunctions/askLLM/agentFailure";
import { stopAskLLM } from "@src/serverFunctions/askLLM/askLLM";
import { tout } from "@src/utils/tout";
import type { getValidatedMcpServerToolsAllowed } from "./agenticWorkflow/definitionValidation/getValidatedMcpServerToolsAllowed";
import type { getAgentConfigWithDefaults } from "./agenticWorkflow/proxyHandlers/getAgentConfigWithDefaults";
import { AGENT_GOAL_TOOL_NAMES } from "@common/mcp/startAgenticWorkflowSchema";

export const startAgent = async (
  agentInput: string | undefined,
  {
    name,
    toolsWithInfo,
    configWithDefaults,
    autoApproveAllTools,
    requestTimestamp,
    databaseAccess,
  }: {
    name: string;
    toolsWithInfo:
      undefined | Awaited<ReturnType<typeof getValidatedMcpServerToolsAllowed>>;
    configWithDefaults: Awaited<ReturnType<typeof getAgentConfigWithDefaults>>;
    autoApproveAllTools: boolean;
    requestTimestamp: Date;
    databaseAccess?: DBSSchema["llm_chats"]["db_data_permissions"];
  },
  {
    dbs,
    chatId,
    connectionId,
    userId,
    signal,
    askLLM,
    started,
    timeout,
    messageId,
    workflowRunId,
  }: {
    dbs: DBS;
    userId: string;
    chatId?: number;
    workflowRunId?: number;
    connectionId: string;
    askLLM: GeneratedFunctionSchema["askLLM"];
    signal: AbortSignal | undefined;
    timeout: number;
    started: number;
    messageId?: string | number;
  },
  relatedRecord?: {
    tableName: string;
    rowParts: Record<string, any>[];
    functionName?: string;
  },
) => {
  const {
    model,
    prompt,
    outputSchema,
    maxCostUSD,
    maxIterations,
    maxTokens,
    temperature,
  } = configWithDefaults;
  const agentChat = await dbs.llm_chats.insert(
    {
      name,
      user_id: userId,
      parent_chat_id: chatId,
      parent_agentic_workflow_run_id: workflowRunId,
      parent_chat_message_id: messageId,
      connection_id: connectionId,
      db_data_permissions: databaseAccess,
      agent_info: {
        type: "agent",
        name,
        prompt: [
          "You are part of an agentic workflow and you have the following limits: " +
            JSON.stringify({ maxIterations, maxTokens }),
          "Use the tools as needed to complete your tasks.",
          "Be concise and to the point.",
          "It is crucial that you use the least amount of steps, input and output that is necessary to complete your goal and instructions. ",
          `Use ${getProstglesMCPFullToolName("prostgles-ui", "compact_context")} tool extensively to ensure only the most relevant information is kept between your steps. This improves the quality and cost of your work. `,
          `Prefer to keep the key information as is, without sumarising to ensure minimal information is lost.`,
          `\n`,
          `You must use the ${Object.values(AGENT_GOAL_TOOL_NAMES)} tools to return your final answer or bail out, and the output of that tool must match the expected output schema.`,
          "",
          "Below is your prompt:\n\n",
          prompt /* provided as first message */,
        ].join("\n"),
        outputSchema,
        maxIterations,
        relatedRecord,
      },
      model: model.id,
      max_total_cost_usd: maxCostUSD.toString(),
      extra_body: {
        max_tokens: maxTokens,
        ...(temperature !== undefined && { temperature }),
      },
      created: requestTimestamp.toISOString(),
      /**
       * satisfies added due to weird ts behaviour (hidden conversion to any) but.
       * TODO: detect why and where else TS is silently failing to show errors due to outputSchema complexity
       * */
    } satisfies DBSSchemaForInsert["llm_chats"],
    { returning: "*" },
  );
  let agentError: Error;
  try {
    if (toolsWithInfo?.length) {
      await dbs.llm_chats_allowed_mcp_tools.insertMany(
        toolsWithInfo.map(({ id, server_name, configId }) => {
          return {
            chat_id: agentChat.id,
            tool_id: id,
            server_name,
            auto_approve: autoApproveAllTools,
            server_config_id: configId ?? null,
          } satisfies DBSSchemaForInsert["llm_chats_allowed_mcp_tools"];
        }),
        { onConflict: "DoUpdate" },
      );
    }

    /* The initial turn can still be waiting on a provider when the deadline expires. */
    let initialTurnFailure: { error: unknown } | undefined;
    void askLLM({
      chatId: agentChat.id,
      type: "new-message",
      userMessage: [
        {
          type: "text",
          text: agentInput || "continue",
        },
      ],
      connectionId,
      schema: "",
    }).catch((error: unknown) => {
      initialTurnFailure = { error };
    });

    while (true) {
      const failure =
        initialTurnFailure ? getAgentErrorMessage(initialTurnFailure.error)
        : signal?.aborted ?
          `Agent ${name} stopped due to workflow execution being aborted.`
        : Date.now() - started > timeout ?
          `Agent ${name} timed out after ${timeout / 1000} seconds.`
        : undefined;
      const failedChat =
        failure === undefined ? undefined : (
          await setAgentFailureIfRunning(dbs, agentChat, failure)
        );
      const chat =
        failedChat ??
        (await dbs.llm_chats.findOne(
          { id: agentChat.id },
          { select: { status: 1 } },
        ));
      if (!chat) throw new Error(`Agent ${name} chat no longer exists`);
      const { status } = chat;
      if (status?.state === "goal-reached") return status.data;
      if (status?.state === "stopped") {
        agentError = Object.assign(
          new Error(
            `Agent ${name} stopped: ${getChatStopMessage(agentChat, status.reason)}`,
          ),
          { reason: status.reason },
        );
        break;
      }
      if (status && status.state !== "loading") {
        const details =
          status.data == null ? "" : ` Data: ${JSON.stringify(status.data)}`;
        agentError = new Error(
          `Agent ${name} failed: ${status.error}.${details}`,
        );
        break;
      }
      await tout(500);
    }
  } catch (error) {
    agentError =
      error instanceof Error ? error : new Error(getAgentErrorMessage(error));
    await setAgentFailureIfRunning(dbs, agentChat, agentError.message);
  }
  stopAskLLM(agentChat.id);
  await dbs.mcp_tool_approval_requests.update(
    {
      chat_id: agentChat.id,
      response: null,
      source: { "@>": { type: "chat" } },
    },
    { response: "timed-out", updated: new Date() },
  );
  const lastToolCalls = await getLastAgentToolCalls(dbs, agentChat.id);
  throw Object.assign(agentError, { chatId: agentChat.id, lastToolCalls });
};
