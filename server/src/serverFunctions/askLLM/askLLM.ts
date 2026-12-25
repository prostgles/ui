import { USER_TYPES } from "@common/authTypesAndConstants";
import {
  getFinishedAgentMessage,
  getLLMMessageText,
  isAssistantMessageRequestingToolUse,
  reachedMaximumNumberOfConsecutiveToolRequests,
} from "@common/llmUtils";
import type { DBSSchema } from "@common/publishUtils";
import { sliceText } from "@common/utils";
import {
  defineJoin,
  getProperty,
  getSerialisableError,
  isObject,
  omitKeys,
  tryCatchV2,
} from "prostgles-types";
import { type DBS } from "../..";
import type { LLMMessageWithRole } from "./fetchLLMResponse";
import { getAdvertisedChatTools } from "./getAdvertisedChatTools";
import { getToolsAfterCompaction } from "./getCompactedMessages";
import { getLLMToolsAllowedInThisChat } from "./getLLMToolsAllowedInThisChat";

import {
  getMCPToolNameParts,
  getProstglesMCPFullToolName,
} from "@common/mcpUtils";
import { PROSTGLES_MCP_SERVERS_AND_TOOLS } from "@common/prostglesMcp";
import type { AuthClientRequest } from "prostgles-server/dist/Auth/AuthTypes";
import { checkMaxCostLimitForChat } from "./checkMaxCostLimitForChat";
import { getFullPrompt } from "./getFullPrompt";
import {
  fetchBudgetedLLMResponse,
  LLMBudgetError,
} from "./fetchBudgetedLLMResponse";
import { getPastMessages } from "./getPastMessages";
import { getValidatedAskLLMChatOptions } from "./getValidatedAskLLMChatOptions";
import { handleToolUseResultConfirmation } from "./handleToolUseResultConfirmation";
import { runApprovedTools } from "./runApprovedTools/runApprovedTools";
import { applyCreateAgentDefaultsToMessage } from "./applyCreateAgentDefaultsToMessage";
import { getPendingToolCalls } from "./getPendingToolCalls";
import { saveToolUseResults } from "./saveToolUseResults";
import { fetchModelsForCredentials } from "./fetchModels";
import type { OpenAIResponse } from "./openAIResponses";
import {
  getAgentErrorMessage,
  getChatStopMessage,
  getActiveChatFilter,
  setAgentFailureIfRunning,
} from "./agentFailure";
import { AGENT_GOAL_TOOL_NAMES } from "@common/mcp/startAgenticWorkflowSchema";

export const getBestLLMChatModel = async (
  dbs: DBS,
  credentialFilter: NonNullable<Parameters<DBS["llm_credentials"]["find"]>[0]>,
) => {
  const findPreferredChatModel = () =>
    dbs.llm_models.findOne(
      {
        $existsJoined: {
          path: ["llm_providers", "llm_credentials"],
          filter: credentialFilter,
        },
      },
      {
        orderBy: [{ key: "chat_suitability_rank", asc: true, nulls: "last" }],
      },
    );
  const preferredChatModel =
    (await findPreferredChatModel()) ??
    (await fetchModelsForCredentials(
      dbs,
      findPreferredChatModel,
      credentialFilter,
    ));
  if (preferredChatModel) return preferredChatModel;
  throw new Error("No LLM models found for the permitted credentials");
};

export type LLMMessage = DBSSchema["llm_messages"]["message"];

export type AskLLMArgs = {
  connectionId: string;
  userMessage: LLMMessage;
  schema: string;
  chatId: number;
  dbs: DBS;
  user: Pick<DBSSchema["users"], "id" | "type">;
  clientReq: AuthClientRequest | undefined;
  type:
    | "new-message"
    | "tool-use-result"
    | "tool-use-result-confirmation"
    | "tool-use-result-with-denied";
  aborter: AbortController | undefined;
};

const activeLLMFetchRequests = new Map<number, AbortController>();

export const getChatAborter = (chatId: number) => {
  const aborter = activeLLMFetchRequests.get(chatId) ?? new AbortController();
  activeLLMFetchRequests.set(chatId, aborter);
  return aborter;
};
export const stopAskLLM = (chatId: number) => {
  const aborter = activeLLMFetchRequests.get(chatId);
  if (aborter) {
    aborter.abort();
    activeLLMFetchRequests.delete(chatId);
  }
};

export const askLLM = async (args: AskLLMArgs) => {
  const {
    chatId,
    connectionId,
    dbs,
    user,
    schema,
    userMessage,
    type,
    clientReq,
  } = args;

  const { chat, prompt, getChat, llm_credential, budgets } =
    await getValidatedAskLLMChatOptions(args);
  const finishedMessage = getFinishedAgentMessage(chat);
  if (finishedMessage) {
    if (type === "new-message") throw new Error(finishedMessage);
    return;
  }

  let pastMessages = await getPastMessages(dbs, chatId);

  const aborter = args.aborter ?? new AbortController();
  activeLLMFetchRequests.set(chat.id, aborter);
  const lastMessage = pastMessages.at(-1);

  /** If user stopped chat must add tool use responses to prevent errors */
  const { pendingToolCalls } = getPendingToolCalls(pastMessages);
  if (pendingToolCalls.length && args.type === "new-message") {
    await saveToolUseResults({
      ...args,
      userMessage: pendingToolCalls.map(({ name, id }) => ({
        type: "tool_result" as const,
        tool_name: name,
        tool_use_id: id,
        is_error: true,
        content:
          chat.status?.state === "stopped" ?
            "Tool use requests were stopped by the user"
          : "Tool use requests were interrupted by the user",
      })),
    });
    await dbs.mcp_tool_approval_requests.update(
      {
        tool_use_id: { $in: pendingToolCalls.map(({ id }) => id) },
        chat_id: chatId,
      },
      {
        response: "deny",
      },
    );
    pastMessages = await getPastMessages(dbs, chatId);
  }

  if (args.type === "tool-use-result" && !pendingToolCalls.length) {
    /* Chat might have since been stopped and other user messages were added. */
    return;
  }

  const confirmedToolResult =
    args.type === "tool-use-result-confirmation" ?
      handleToolUseResultConfirmation(args, lastMessage)
    : undefined;

  const newMessageData = {
    user_id: user.id,
    chat_id: chatId,
    message: userMessage,
    llm_model_id: chat.model,
    total_tokens: 0,
  };
  if (confirmedToolResult) {
    if (!lastMessage) {
      throw "Last message not found for tool use result confirmation";
    }
    await dbs.tx(async (tx) => {
      await tx.llm_messages.delete({ id: lastMessage.id });
      await tx.llm_messages.insert(newMessageData);
    });
  } else if (
    type === "tool-use-result" ||
    type === "tool-use-result-with-denied"
  ) {
    const savedResults = await saveToolUseResults(args);
    if (!savedResults) {
      return;
    }
    /* Wait for every answer before resuming the rest of the batch. */
    const { toolRequestMessage, remainingToolCalls } = savedResults;
    if (
      remainingToolCalls.some(
        ({ name }) =>
          name ===
          getProstglesMCPFullToolName("prostgles-ui", "ask_user_questions"),
      )
    ) {
      return;
    }
    if (remainingToolCalls.length) {
      await runApprovedTools({
        allowedTools: await getLLMToolsAllowedInThisChat({ dbs, chat }),
        args,
        chat,
        userApprovals: undefined,
        aborter,
        clientReq,
        messageId: toolRequestMessage.id,
      });
      return;
    }
  } else {
    await dbs.llm_messages.insert(newMessageData);
  }
  pastMessages = await getPastMessages(dbs, chatId);

  if (type === "new-message") {
    await dbs.llm_chats.update(
      { id: chatId },
      {
        currently_typed_message: "",
      },
    );
  }

  if (type === "tool-use-result-with-denied") {
    return;
  }

  /** Update chat name based on first user message */
  const isFirstUserMessage = pastMessages.length === 1;
  if (isFirstUserMessage) {
    const questionText = getLLMMessageText({ message: userMessage });
    const isOnlyImage =
      !questionText && userMessage.some((m) => m.type === "image");
    void dbs.llm_chats.update(
      { id: chatId },
      {
        name:
          isOnlyImage ? "[Attached image]" : (
            sliceText(questionText, 35).replaceAll("\n", " ")
          ),
      },
    );
  }

  const hasMessagesThatNeedAIResponse =
    confirmedToolResult ||
    (pastMessages.at(-1)?.message ?? userMessage).some((m) => {
      if (m.type === "tool_result") {
        if (m.is_error) {
          return true;
        }
        const toolNameParts = getMCPToolNameParts(m.tool_name);
        if (!toolNameParts) {
          return true;
        }
        const { serverName, toolName } = toolNameParts;
        /**
         * Some of prostgles-ui tools don't need LLM response after their result
         */
        if (
          serverName ===
          ("prostgles-ui" satisfies keyof typeof PROSTGLES_MCP_SERVERS_AND_TOOLS)
        ) {
          const toolDefinition = getProperty(
            PROSTGLES_MCP_SERVERS_AND_TOOLS[serverName],
            toolName,
          );
          return !(
            toolDefinition &&
            "mode" in toolDefinition &&
            toolDefinition.mode === "auto-approved-user-actionable"
          );
        }
      }
      return true;
    });
  if (!hasMessagesThatNeedAIResponse) {
    return;
  }

  const runningChats = await dbs.llm_chats.update(
    getActiveChatFilter(chat),
    {
      status: { state: "loading", since: new Date().toISOString() },
    },
    { returning: { id: 1 } },
  );
  if (!runningChats?.length) return;
  const aiResponseMessagePlaceholder = await dbs.llm_messages.insert(
    {
      user_id: null,
      chat_id: chatId,
      message: [{ type: "text", text: "" }],
      llm_model_id: chat.model,
      total_tokens: 0,
    },
    { returning: "*" },
  );
  const updateLlmResponseMessageTextWithError = async (messageText: string) => {
    await dbs.llm_messages.update(
      { id: aiResponseMessagePlaceholder.id },
      {
        message: [
          {
            type: "text",
            text: ["🔴 Something went wrong!", messageText].join("\n"),
          },
        ],
      },
    );
  };
  let toolsWithInfo:
    Awaited<ReturnType<typeof getLLMToolsAllowedInThisChat>> | undefined;
  try {
    const toolsResult = await tryCatchV2(
      async () =>
        await getLLMToolsAllowedInThisChat({
          dbs,
          chat,
        }),
    );
    toolsWithInfo = getToolsAfterCompaction(toolsResult.data, pastMessages);
    if (toolsResult.hasError) {
      if (chat.agent_info) {
        throw toolsResult.error;
      }
      console.error("LLM Tools fetch error:", toolsResult.error);
    }

    const modelData = await dbs.llm_models.findOne(
      { id: chat.model },
      {
        select: {
          "*": 1,
          llm_providers: defineJoin({
            select: "*",
            $leftJoin: "llm_providers",
          }),
        },
      },
    );

    if (!modelData) {
      throw new Error("Model not found");
    }

    await checkMaxCostLimitForChat(dbs, chat, modelData, pastMessages);

    const promptWithContext = await getFullPrompt({
      prompt,
      schema,
      connectionId,
      includeRecordCitations: !chat.parent_agentic_workflow_run_id,
    });

    const {
      llm_providers: [llm_provider],
      ...llm_model
    } = modelData;
    if (!llm_provider) {
      throw new Error("Provider not found");
    }

    const advertisedTools = getAdvertisedChatTools(toolsWithInfo, chat);
    const tools = advertisedTools?.map(
      ({ name, description, input_schema, auto_approve }) => {
        return {
          name,
          description,
          input_schema: omitKeys(input_schema, ["$id"]),
          auto_approve,
        };
      },
    );
    const gemini25BreakingChanges = llm_model.name.includes("gemini-2.5");
    const {
      responseData,
      content: aiResponseMessageRaw,
      meta,
      cost,
      total_tokens,
    } = await fetchBudgetedLLMResponse({
      dbs,
      user,
      budgets,
      responseMessageId: aiResponseMessagePlaceholder.id,
      llm_chat: chat,
      llm_model,
      llm_provider,
      llm_credential,
      tools,
      messages: [
        {
          /** TODO check if this works with all providers */
          role: "system",
          content: [{ type: "text", text: promptWithContext }],
        },
        ...pastMessages
          /** Will fail on empty content */
          .filter((m) => m.message.length)
          .map(
            (m) =>
              ({
                role:
                  m.user_id ? "user"
                  : gemini25BreakingChanges ? "model"
                  : "assistant",
                content: m.message,
                ...(!m.user_id &&
                  m.llm_model_id === chat.model && {
                    openAIOutput: (
                      m.meta as {
                        openAIOutput?: OpenAIResponse["output"];
                      } | null
                    )?.openAIOutput,
                  }),
              }) satisfies LLMMessageWithRole,
          ),
      ],
      aborter,
    });

    /** Move prostgles-ui tool_use messages to the end for better UX (because no tool result is expected) */
    const aiResponseMessage = aiResponseMessageRaw.toSorted((a, b) => {
      const getIsProstglesUIToolUse = (
        m: DBSSchema["llm_messages"]["message"][number],
      ) => {
        return m.type === "tool_use" && m.name.startsWith("prostgles-ui");
      };
      const aIsProstglesUIToolUse = getIsProstglesUIToolUse(a);
      const bIsProstglesUIToolUse = getIsProstglesUIToolUse(b);
      return Number(aIsProstglesUIToolUse) - Number(bIsProstglesUIToolUse);
    });

    await applyCreateAgentDefaultsToMessage(aiResponseMessage, chat.id, dbs);

    await dbs.llm_messages.update(
      { id: aiResponseMessagePlaceholder.id },
      {
        message: aiResponseMessage,
        cost,
        meta,
        total_tokens,
      },
    );

    const { maximum_consecutive_tool_fails, agent_info } = chat;
    const hasToolCalls = isAssistantMessageRequestingToolUse({
      message: aiResponseMessage,
    });
    if (hasToolCalls) {
      const maxIterations =
        agent_info?.type === "agent" ? agent_info.maxIterations : undefined;
      const failedToolLimitReached =
        maximum_consecutive_tool_fails &&
        reachedMaximumNumberOfConsecutiveToolRequests(
          pastMessages,
          maximum_consecutive_tool_fails,
          true,
        );
      /* Include the current response requesting tools. */
      const iterationLimitReached =
        maxIterations !== undefined &&
        pastMessages.filter((message) => !message.user_id).length + 1 >
          maxIterations;
      const stopReason =
        failedToolLimitReached ? "maximum_consecutive_tool_fails"
        : iterationLimitReached ? "max_iterations_reached"
        : undefined;
      if (stopReason) {
        await updateLlmResponseMessageTextWithError(
          getChatStopMessage(chat, stopReason),
        );
        await dbs.llm_chats.update(getActiveChatFilter(chat), {
          status: {
            state: "stopped",
            reason: stopReason,
            timestamp: new Date().toISOString(),
          },
        });
        return;
      }
    }

    const latestChat = await getChat();
    if (!latestChat) {
      throw "Chat not found after LLM response";
    }
    if (getFinishedAgentMessage(latestChat)) return;

    if (hasToolCalls) {
      await runApprovedTools({
        allowedTools: toolsWithInfo,
        args,
        chat: latestChat,
        userApprovals: undefined,
        aborter,
        clientReq,
        messageId: aiResponseMessagePlaceholder.id,
      });
    } else if (agent_info?.type === "agent") {
      await setAgentFailureIfRunning(
        dbs,
        chat,
        `Agent ended its turn without calling ${AGENT_GOAL_TOOL_NAMES.REACHED} or ${AGENT_GOAL_TOOL_NAMES.FAILED}`,
        getLLMMessageText({ message: aiResponseMessage }) || null,
      );
    }

    /** Empty message bug */
    if (!aiResponseMessage.length) {
      await dbs.alerts.insert({
        severity: "warning",
        message:
          "LLM response was empty. This might be a temporary issue with the LLM provider. " +
          JSON.stringify({ provider: llm_provider, responseData }),
      });
    }
  } catch (err) {
    const isAdmin = user.type === USER_TYPES.ADMIN;
    const errorObjOrString = getSerialisableError(err);
    const errorIsString = typeof errorObjOrString === "string";
    const errorTextOrEmpty =
      isObject(errorObjOrString) ?
        JSON.stringify(errorObjOrString, null, 2)
      : errorObjOrString;
    const errorText = isAdmin ? `${errorTextOrEmpty}` : "";
    const messageText = [
      err instanceof LLMBudgetError ? err.message
      : isObject(err) && err.name === "AbortError" ?
        "Response generation was aborted by user."
      : errorIsString ? errorText
      : ["```json", errorText, "```"].join("\n"),
    ].join(".\n");
    await updateLlmResponseMessageTextWithError(messageText);
    if (chat.agent_info?.type === "agent") {
      await setAgentFailureIfRunning(
        dbs,
        chat,
        err instanceof LLMBudgetError || isAdmin ?
          getAgentErrorMessage(err)
        : "LLM request failed",
      );
    }
  }

  await dbs.llm_chats.update(
    { id: chatId, status: { "@>": { state: "loading" } } },
    { status: null },
  );
};
