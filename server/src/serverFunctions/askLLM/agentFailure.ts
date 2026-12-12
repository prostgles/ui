import {
  getLLMMessageToolUse,
  getLLMMessageToolUseResult,
} from "@common/llmUtils";
import type { DBS } from "@src/index";
import type { DBSSchema } from "@common/publishUtils";
import { type FullFilter, getSerialisableError } from "prostgles-types";
import { getPendingToolCalls } from "./getPendingToolCalls";

export const getLastAgentToolCalls = async (dbs: DBS, chatId: number) => {
  const limit = 3;
  const [requestMessages, resultMessages] = await Promise.all([
    dbs.llm_messages.find(
      { chat_id: chatId, message: { "@>": [{ type: "tool_use" }] } },
      /* The latest batch may still be running. */
      { select: { message: 1 }, orderBy: { id: -1 }, limit: limit + 1 },
    ),
    dbs.llm_messages.find(
      { chat_id: chatId, message: { "@>": [{ type: "tool_result" }] } },
      { select: { message: 1 }, orderBy: { id: -1 }, limit },
    ),
  ]);
  const requests = requestMessages.flatMap(getLLMMessageToolUse);
  const { pendingToolCalls } = getPendingToolCalls([
    ...requestMessages.slice(0, 1),
    ...resultMessages,
  ]);
  const finishedCalls =
    pendingToolCalls.length ?
      await dbs.mcp_server_tool_calls.find(
        {
          chat_id: chatId,
          tool_use_id: { $in: pendingToolCalls.map(({ id }) => id) },
          finished_at: { $ne: null },
        },
        {
          select: ["tool_use_id", "mcp_full_tool_name", "output", "error"],
          orderBy: [{ finished_at: -1 }, { id: -1 }],
          limit,
        },
      )
    : [];
  return [
    ...resultMessages.reverse().flatMap(getLLMMessageToolUseResult),
    ...finishedCalls.reverse().map((call) => ({
      tool_use_id: call.tool_use_id,
      tool_name: call.mcp_full_tool_name,
      content: call.output?.content ?? call.error,
      is_error: call.error !== null,
    })),
  ]
    .slice(-limit)
    .map(({ tool_use_id, tool_name, content, is_error }) => ({
      id: tool_use_id,
      name: tool_name,
      input: requests.find(({ id }) => id === tool_use_id)?.input ?? null,
      output: content,
      isError: Boolean(is_error),
    }));
};

export const setAgentFailureIfRunning = (
  dbs: DBS,
  chat: DBSSchema["llm_chats"],
  error: string,
  data: unknown = null,
) =>
  dbs.llm_chats.update(
    getActiveChatFilter(chat),
    {
      status: {
        state: "goal-failure",
        error,
        data,
        timestamp: new Date().toISOString(),
      },
    },
    { multi: false, returning: { status: 1 } },
  );

export const getActiveChatFilter = ({
  id,
  agent_info,
}: DBSSchema["llm_chats"]): FullFilter<DBSSchema["llm_chats"], void> =>
  agent_info?.type === "agent" ?
    {
      $or: [
        { id, status: null },
        { id, status: { "@>": { state: "loading" } } },
      ],
    }
  : { id };

export const getAgentErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message;
  const serialisedError = getSerialisableError(error);
  return typeof serialisedError === "string" ? serialisedError : (
      JSON.stringify(serialisedError)
    );
};

export const getChatStopMessage = (
  chat: DBSSchema["llm_chats"],
  reason: Extract<
    DBSSchema["llm_chats"]["status"],
    { state: "stopped" }
  >["reason"],
): string => {
  switch (reason) {
    case "maximum_consecutive_tool_fails":
      return `Maximum number (${chat.maximum_consecutive_tool_fails}) of failed consecutive tool requests reached`;
    case "max_iterations_reached":
      return chat.agent_info?.type === "agent" ?
          `Maximum number (${chat.agent_info.maxIterations}) of iterations reached`
        : "Maximum number of iterations reached";
    case "estimated_future_max_total_cost_usd":
      return `The next request would exceed the chat cost limit of $${chat.max_total_cost_usd}`;
    case "max_total_cost_usd":
      return `The chat cost limit of $${chat.max_total_cost_usd} was reached`;
    case "manual":
      return "Stopped by the user";
  }
};
