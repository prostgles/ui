import {
  getLLMMessageToolUse,
  getLLMMessageToolUseResult,
  isAssistantMessageRequestingToolUse,
  type LLMMessage,
} from "@common/llmUtils";

export const getPendingToolCalls = <
  Message extends Pick<LLMMessage, "message">,
>(
  messages: Message[],
) => {
  const requestIndex = messages.findLastIndex(
    isAssistantMessageRequestingToolUse,
  );
  const toolRequestMessage = messages[requestIndex];
  if (!toolRequestMessage) {
    return { requestIndex, toolRequestMessage, pendingToolCalls: [] };
  }

  /* Results for the latest batch can arrive in several messages. */
  const completedToolCallIds = new Set(
    messages
      .slice(requestIndex + 1)
      .flatMap(getLLMMessageToolUseResult)
      .map(({ tool_use_id }) => tool_use_id),
  );
  const pendingToolCalls = getLLMMessageToolUse(toolRequestMessage).filter(
    ({ id }) => !completedToolCallIds.has(id),
  );
  return { requestIndex, toolRequestMessage, pendingToolCalls };
};
