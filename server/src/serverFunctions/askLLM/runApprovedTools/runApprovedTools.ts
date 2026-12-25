import { getLLMMessageToolUse } from "@common/llmUtils";
import {
  getMCPFullToolName,
  getMCPToolNameParts,
  getProstglesMCPFullToolName,
  type AllowedChatTool,
} from "@common/mcpUtils";
import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import { getProstglesMcpHub } from "@src/McpHub/ProstglesMcpHub/ProstglesMcpHub";
import type { AuthClientRequest } from "prostgles-server/dist/Auth/AuthTypes";
import { getSerialisableError } from "prostgles-types";
import { callMCPServerTool } from "../../../McpHub/callMCPServerTool";
import { askLLM, type AskLLMArgs, type LLMMessage } from "../askLLM";
import {
  getAvailableToolNames,
  type getLLMToolsAllowedInThisChat,
} from "../getLLMToolsAllowedInThisChat";
import { getMostSimilar } from "./getMostSimilar";
import { runAgentGoalTool } from "./runAgentGoalTool";
import { validateLastMessageToolUseRequests } from "./validateLastMessageToolUseRequests";
import { AGENT_GOAL_TOOL_NAMES } from "@common/mcp/startAgenticWorkflowSchema";
import { getPastMessages } from "../getPastMessages";
import { getPendingToolCalls } from "../getPendingToolCalls";
import { getActiveChatFilter } from "../agentFailure";
import {
  compactionToolName,
  getToolsAfterCompaction,
} from "../getCompactedMessages";

export type ToolUseMessage = Extract<LLMMessage[number], { type: "tool_use" }>;
type ToolUseMessageWithInfo = ToolUseMessage & {
  userApprovalResponse: DBSSchema["mcp_tool_approval_requests"] | undefined;
} & (
    | { state: "tool-missing"; tool: undefined }
    | {
        tool: AllowedChatTool;
        state:
          "approved" | "user-provides-response" | "needs-approval" | "denied";
      }
    | {
        tool: AllowedChatTool;
        state: "input-validation-error";
        inputValidationError: string;
      }
  );

export type ToolResultMessage = Extract<
  LLMMessage[number],
  { type: "tool_result" }
>;

export const runApprovedTools = async (
  params: RunApprovedToolsArgs,
): Promise<void> => {
  /* An answer and an approval can resume the same batch at the same time. */
  while (runningToolBatches.has(params.messageId)) {
    await runningToolBatches.get(params.messageId);
  }
  const execution = runPendingTools(params);
  runningToolBatches.set(params.messageId, execution);
  try {
    await execution;
  } finally {
    runningToolBatches.delete(params.messageId);
  }
};

type RunApprovedToolsArgs = {
  allowedTools: Awaited<ReturnType<typeof getLLMToolsAllowedInThisChat>>;
  args: Omit<AskLLMArgs, "userMessage" | "type" | "aborter">;
  chat: DBSSchema["llm_chats"];
  userApprovals: DBSSchema["mcp_tool_approval_requests"][] | undefined;
  aborter: AbortController;
  clientReq?: AuthClientRequest;
  messageId: DBSSchema["llm_messages"]["id"];
};
const runningToolBatches = new Map<
  RunApprovedToolsArgs["messageId"],
  Promise<void>
>();

const runPendingTools = async ({
  allowedTools,
  aborter,
  args,
  chat,
  userApprovals,
  clientReq,
  messageId,
}: RunApprovedToolsArgs) => {
  const { user, chatId, dbs } = args;
  /* Other replies may have completed calls while this submission waited. */
  const pastMessages = await getPastMessages(dbs, chatId);
  const { requestIndex, toolRequestMessage, pendingToolCalls } =
    getPendingToolCalls(pastMessages);
  if (toolRequestMessage?.id !== messageId || !pendingToolCalls.length) {
    return;
  }
  if (chatId !== chat.id) {
    throw new Error(`Chat id mismatch. Expected ${chatId} but got ${chat.id}`);
  }

  /* Answers and approvals can arrive separately for the same batch. */
  if (userApprovals) {
    validateLastMessageToolUseRequests({
      toolUseMessages: getLLMMessageToolUse(toolRequestMessage),
      userToolUseApprovals: userApprovals,
    });
  }

  const approvalRequests = await dbs.mcp_tool_approval_requests.find({
    chat_id: chatId,
    message_id: messageId,
  });

  const agentGoalTool = pendingToolCalls.find((m) =>
    [AGENT_GOAL_TOOL_NAMES.REACHED, AGENT_GOAL_TOOL_NAMES.FAILED].includes(
      m.name,
    ),
  );
  if (agentGoalTool) {
    return runAgentGoalTool({
      chat,
      agentGoalTool,
      dbs,
      aborter,
      args,
      toolUseRequestMessages: pendingToolCalls,
    });
  }

  /* Partial answers in a resumed batch must not re-enable compaction for that batch. */
  const toolsForBatch = getToolsAfterCompaction(
    allowedTools,
    pastMessages.slice(0, requestIndex),
  );
  const prglMcpHub = await getProstglesMcpHub(dbs);
  const toolUseRequests = pendingToolCalls.map((toolUse) => {
    const tool = toolsForBatch?.find((t) => t.name === toolUse.name);
    if (!tool) {
      return {
        ...toolUse,
        tool: undefined,
        userApprovalResponse: undefined,
        state: "tool-missing",
      } satisfies ToolUseMessageWithInfo;
    }
    const userApprovalResponse = approvalRequests.find(
      ({ tool_use_id, server_name, tool_name }) =>
        tool_use_id === toolUse.id &&
        toolUse.name === getMCPFullToolName(server_name, tool_name),
    );

    let inputValidationError: string | undefined = undefined;
    try {
      if (
        getProstglesMCPFullToolName("prostgles-ui", "ask_user_questions") ===
        toolUse.name
      ) {
        prglMcpHub.validateToolInput(
          tool.server_name,
          tool.tool_name,
          toolUse.input,
        );
      }
    } catch (e) {
      inputValidationError = JSON.stringify(getSerialisableError(e));
    }

    if (inputValidationError) {
      return {
        ...toolUse,
        userApprovalResponse,
        tool,
        inputValidationError,
        state: "input-validation-error",
      } satisfies ToolUseMessageWithInfo;
    }

    /* Approval applies only to the config shown to the user. */
    const denied =
      userApprovalResponse &&
      (userApprovalResponse.response === "deny" ||
        userApprovalResponse.server_config_id !== tool.server_config_id);
    const approvalResponse =
      (
        userApprovalResponse?.response === "approve" ||
        userApprovalResponse?.response === "auto-approve"
      ) ?
        "approved"
      : "needs-approval";
    return {
      ...toolUse,
      userApprovalResponse,
      tool,
      state:
        denied ? "denied"
        : tool.mode === "user-provides-response" ? "user-provides-response"
        : tool.mode === "always-needs-approval" ? approvalResponse
        : (
          tool.auto_approve ||
          tool.mode === "auto-approved-user-actionable" ||
          approvalResponse === "approved"
        ) ?
          "approved"
        : approvalResponse,
    } satisfies ToolUseMessageWithInfo;
  });

  if (toolUseRequests.some((r) => r.state === "input-validation-error")) {
    await askLLM({
      ...args,
      type: "tool-use-result",
      userMessage: toolUseRequests.map((r) => {
        return {
          type: "tool_result",
          is_error: true,
          tool_name: r.name,
          tool_use_id: r.id,
          content: [
            {
              type: "text",
              text:
                r.state === "input-validation-error" ?
                  r.inputValidationError
                : `Tool request aborted.`,
            },
          ],
        };
      }),
      aborter,
    });
    return;
  }

  /** Wait for user to approve/deny/respond to all pending requests */
  if (
    toolUseRequests.some(
      ({ state }) =>
        state === "needs-approval" || state === "user-provides-response",
    )
  ) {
    const requestsThatNeedApproval = toolUseRequests.flatMap(
      ({ state, tool, userApprovalResponse, id, input }) =>
        state === "needs-approval" && !userApprovalResponse ?
          [{ tool, id, input }]
        : [],
    );
    if (!requestsThatNeedApproval.length) return;
    const approvalRows = requestsThatNeedApproval.map(({ tool, id, input }) => {
      return {
        chat_id: chatId,
        tool_use_id: id,
        tool_name: tool.tool_name,
        input: input ?? {},
        server_name: tool.server_name,
        server_config_id: tool.server_config_id,
        user_id: user.id,
        message_id: messageId,
        connection_id: chat.connection_id,
        source: {
          type: "chat",
          responseCount:
            approvalRequests.length + requestsThatNeedApproval.length,
        },
      } satisfies DBSSchemaForInsert["mcp_tool_approval_requests"];
    });
    await dbs.tx(async (tx) => {
      /* Serialize agent approval creation with the terminal status update. */
      if (
        chat.agent_info?.type === "agent" &&
        !(await tx.llm_chats.findOne(getActiveChatFilter(chat), {
          select: { id: 1 },
          forUpdate: true,
        }))
      )
        return;
      await tx.mcp_tool_approval_requests.insertMany(approvalRows);
    });
    return;
  }

  const toolResults: ToolResultMessage[] = await Promise.all(
    toolUseRequests.map(async (toolUseRequest) => {
      const toolUseInfo = {
        type: "tool_result",
        tool_use_id: toolUseRequest.id,
        tool_name: toolUseRequest.name,
      } as const;
      const asResponse = (
        content: ToolResultMessage["content"],
        is_error = false,
      ) => {
        return {
          ...toolUseInfo,
          content,
          is_error,
        } satisfies ToolResultMessage;
      };
      const tool = toolUseRequest.tool;
      if (!tool) {
        if (toolUseRequest.name === compactionToolName) {
          return asResponse(
            "Compaction is unavailable. Continue the task using the existing context.",
            true,
          );
        }
        const allToolNames = await getAvailableToolNames({ dbs, chat });
        const { serverName } = getMCPToolNameParts(toolUseRequest.name) ?? {};
        const matchedTool = allToolNames.includes(toolUseRequest.name);
        const matchedMCPServer =
          matchedTool || !serverName ? undefined : (
            await dbs.mcp_servers.findOne({
              name: serverName,
            })
          );
        const errorHint = (() => {
          if (matchedTool) {
            return "is not allowed. Must enable it for this chat";
          }

          const mostSimilar = getMostSimilar(toolUseRequest.name, allToolNames);
          return (
            `is invalid.` +
            (matchedMCPServer ?
              ` Try enabling and reloading the tools for ${JSON.stringify(serverName)} MCP Server`
            : mostSimilar ? ` Did you mean ${JSON.stringify(mostSimilar)} ?`
            : ` Valid tool names: ${allToolNames}`)
          );
        })();
        return asResponse(
          `Tool name "${toolUseRequest.name}" ${errorHint}`,
          true,
        );
      }

      if (toolUseRequest.state === "denied") {
        return asResponse(
          `Tool use request for "${toolUseRequest.name}" was denied by user`,
          true,
        );
      }

      if (aborter.signal.aborted) {
        return asResponse(`Operation was aborted by user.`, true);
      }

      const { content, isError } = await callMCPServerTool({
        user,
        chat_id: chatId,
        dbs,
        serverName: tool.server_name,
        toolName: tool.tool_name,
        toolArguments: toolUseRequest.input,
        clientReq,
        toolUseId: toolUseRequest.id,
        signal: aborter.signal,
        mcp_tool_approval_requests_id: toolUseRequest.userApprovalResponse?.id,
        expectedConfigId: tool.server_config_id,
        messageId,
        jobRunId: undefined,
      }).catch((e) => ({
        content: e instanceof Error ? e.message : JSON.stringify(e),
        isError: true,
      }));

      return asResponse(content, isError);
    }),
  );

  const denied = toolUseRequests.some(({ state }) => state === "denied");
  if (toolResults.length) {
    await askLLM({
      ...args,
      type: denied ? "tool-use-result-with-denied" : "tool-use-result",
      userMessage: toolResults,
      aborter,
    });
  }
};
