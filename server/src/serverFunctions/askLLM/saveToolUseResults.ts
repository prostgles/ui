import { getLLMMessageToolUseResult } from "@common/llmUtils";
import type { AskLLMArgs } from "./askLLM";
import { getPastMessages } from "./getPastMessages";
import { getPendingToolCalls } from "./getPendingToolCalls";

export const saveToolUseResults = async ({
  dbs,
  chatId,
  user,
  userMessage,
  cancelRemainingCallsIfNoPendingApprovals,
}: Pick<AskLLMArgs, "dbs" | "chatId" | "userMessage"> & {
  user: Pick<AskLLMArgs["user"], "id">;
  cancelRemainingCallsIfNoPendingApprovals?: boolean;
}) => {
  return dbs.tx(async (tx) => {
    /* Serialize partial answers so concurrent submissions cannot overwrite each other. */
    await tx.llm_chats.find({ id: chatId }, { forUpdate: true });
    const pastMessages = await getPastMessages(tx, chatId);
    const { toolRequestMessage, pendingToolCalls } =
      getPendingToolCalls(pastMessages);
    if (!toolRequestMessage || !pendingToolCalls.length) {
      return;
    }

    /* Ignore late or duplicate replies to calls that already finished. */
    const toolResultsToSave = getLLMMessageToolUseResult({
      message: userMessage,
    }).filter((toolResult) =>
      pendingToolCalls.some(
        (toolCall) =>
          toolCall.id === toolResult.tool_use_id &&
          toolCall.name === toolResult.tool_name,
      ),
    );
    if (!toolResultsToSave.length) {
      return;
    }

    const remainingToolCalls = pendingToolCalls.filter(
      ({ id }) =>
        !toolResultsToSave.some((result) => result.tool_use_id === id),
    );
    /* Revoking the last pending approval leaves no reply to resume the batch.
     * Mark the remaining calls as cancelled. */
    if (
      cancelRemainingCallsIfNoPendingApprovals &&
      remainingToolCalls.length &&
      !(await tx.mcp_tool_approval_requests.findOne(
        { message_id: toolRequestMessage.id, response: null },
        { select: { id: 1 } },
      ))
    ) {
      for (const toolCall of remainingToolCalls) {
        toolResultsToSave.push({
          type: "tool_result",
          tool_name: toolCall.name,
          tool_use_id: toolCall.id,
          content: "Tool call cancelled because access changed during approval",
          is_error: true,
        });
      }
      remainingToolCalls.length = 0;
    }
    /* Keep consecutive partial results together in one chat message. */
    const lastMessage = pastMessages.at(-1);
    if (
      lastMessage?.message.every((content) => content.type === "tool_result")
    ) {
      await tx.llm_messages.update(
        { id: lastMessage.id },
        { message: [...lastMessage.message, ...toolResultsToSave] },
      );
    } else {
      await tx.llm_messages.insert({
        user_id: user.id,
        chat_id: chatId,
        llm_model_id: toolRequestMessage.llm_model_id,
        message: toolResultsToSave,
        total_tokens: 0,
      });
    }
    return { toolRequestMessage, remainingToolCalls };
  });
};
