import { filterArr, type LLMMessage } from "@common/llmUtils";
import {
  getProstglesMCPFullToolName,
  type AllowedChatTool,
} from "@common/mcpUtils";
import { type PROSTGLES_MCP_SERVERS_AND_TOOLS } from "@common/prostglesMcp";
import type { JSONBTypeIfDefined } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServerTypes";
import { isDefined } from "prostgles-types";
import type { LLMMessageWithRole } from "./fetchLLMResponse";
import type {
  ToolResultMessage,
  ToolUseMessage,
} from "./runApprovedTools/runApprovedTools";

type CompactionInput = JSONBTypeIfDefined<
  (typeof PROSTGLES_MCP_SERVERS_AND_TOOLS)["prostgles-ui"]["compact_context"]["schema"]
>;
export const getCompactedMessages = ({
  nonEmptyMessages,
}: {
  nonEmptyMessages: LLMMessageWithRole[];
}) => {
  const successfulCompactionParts =
    getSuccessfulCompactionParts(nonEmptyMessages);
  const getCompactionInput = (
    message: LLMMessageWithRole,
    type: CompactionInput["type"],
  ) =>
    /* Successful calls have already passed MCP input validation. */
    filterArr(message.content, { type: "tool_use" as const }).findLast(
      (call): call is ToolUseMessage & { input: CompactionInput } =>
        successfulCompactionParts.has(call) && call.input?.type === type,
    )?.input;

  const lastConversationCompactionIndex = nonEmptyMessages.findLastIndex((m) =>
    getCompactionInput(m, "conversation"),
  );
  const lastUserMessageBeforeCompactionIndex = nonEmptyMessages.findLastIndex(
    (message, index) =>
      index < lastConversationCompactionIndex &&
      message.role === "user" &&
      message.content.some((item) => item.type === "text"),
  );

  const compactedToolUseIds = new Set<string>();
  const messagesAfterCompaction: LLMMessageWithRole[] = nonEmptyMessages
    .map((message, index) => {
      if (message.role === "system") {
        return message;
      }

      if (index < lastConversationCompactionIndex) {
        const userText =
          index === lastUserMessageBeforeCompactionIndex ?
            filterArr(message.content, { type: "text" as const })
          : [];
        return userText.length ? { ...message, content: userText } : undefined;
      }

      let content = message.content.filter(
        (part) => !successfulCompactionParts.has(part),
      );
      if (index === lastConversationCompactionIndex) {
        const conversation = getCompactionInput(message, "conversation");
        content = [
          {
            type: "text",
            text: `Previous messages have been compacted to reduce context length. Summary: ${conversation?.summary}`,
          },
          ...content,
        ];
      }

      const nextMessage = nonEmptyMessages[index + 1];
      const compaction =
        nextMessage && getCompactionInput(nextMessage, "previous-message");
      if (compaction) {
        const { summary } = compaction;
        let summaryIncluded = false;
        content = content.flatMap((c): LLMMessageWithRole["content"] => {
          /* Keep tool calls paired with their results, even when compacting an assistant message. */
          if (
            c.type === "tool_use" ||
            (message.role === "user" && c.type === "text")
          ) {
            return [c];
          }
          const text =
            summaryIncluded ? undefined : (
              `This message has been compacted to reduce context length. Summary: ${summary}`
            );
          summaryIncluded = true;
          if (c.type === "tool_result") {
            compactedToolUseIds.add(c.tool_use_id);
            return [{ ...c, content: text ?? "Compacted." }];
          }
          return text ? [{ type: "text", text }] : [];
        });
      }

      return content.length ? { ...message, content } : undefined;
    })
    .filter(isDefined);

  return { messagesAfterCompaction, compactedToolUseIds };
};

export const compactionToolName = getProstglesMCPFullToolName(
  "prostgles-ui",
  "compact_context",
);

const isCompactionResult = (
  part: LLMMessageWithRole["content"][number],
): part is ToolResultMessage & { tool_name: typeof compactionToolName } =>
  part.type === "tool_result" && part.tool_name === compactionToolName;

const getSuccessfulCompactionParts = (messages: LLMMessageWithRole[]) => {
  /* Providers can reuse IDs across batches. Keep the exact call and result objects. */
  const successfulParts = new Set<LLMMessageWithRole["content"][number]>();
  const pending = new Map<string, ToolUseMessage>();
  for (const { role, content } of messages) {
    if (role !== "user") {
      pending.clear();
    }
    for (const part of content) {
      if (part.type === "tool_use" && part.name === compactionToolName) {
        pending.set(part.id, part);
      } else if (isCompactionResult(part)) {
        const call = pending.get(part.tool_use_id);
        if (call && !part.is_error) {
          successfulParts.add(call);
          successfulParts.add(part);
        }
        pending.delete(part.tool_use_id);
      }
    }
  }
  return successfulParts;
};

export const getToolsAfterCompaction = (
  tools: AllowedChatTool[] | undefined,
  pastMessages: LLMMessage[],
) => {
  /* Ignore rejected retries so they cannot re-enable compaction on the same summary. */
  const lastInput = pastMessages.findLast(
    ({ user_id, message }) =>
      user_id &&
      message.some((part) => !isCompactionResult(part) || !part.is_error),
  );
  if (lastInput?.message.every(isCompactionResult)) {
    return tools?.filter(({ name }) => name !== compactionToolName);
  }
  return tools;
};
