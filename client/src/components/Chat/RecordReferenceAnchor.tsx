import type { DBSSchema } from "@common/publishUtils";
import { getRecordReferenceCallFilter } from "@common/recordLinks";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React, { createContext, useContext, useState } from "react";
import { ToolCall } from "src/dashboard/AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/AgenticWorkflow/AgenticWorkflowActivity/ToolCall";

export type RecordReferenceMessage = Pick<
  DBSSchema["llm_messages"],
  "chat_id" | "created"
>;

const RecordReferences = createContext<
  | {
      chatId: number;
      calls:
        | Pick<
            DBSSchema["mcp_server_tool_calls"],
            "id" | "tool_use_id" | "finished_at"
          >[]
        | undefined;
      open: (toolCallId: number) => void;
    }
  | undefined
>(undefined);

export const RecordReferencesProvider = ({
  chatId,
  children,
}: {
  chatId: number;
  children: React.ReactNode;
}) => {
  const { dbs } = usePrgl();
  const [selectedToolCallId, setSelectedToolCallId] = useState<number>();
  const { data: calls } = dbs.mcp_server_tool_calls.useSubscribe(
    getRecordReferenceCallFilter(chatId),
    {
      select: { id: 1, tool_use_id: 1, finished_at: 1 },
      orderBy: [{ finished_at: -1 }, { id: -1 }],
      limit: null,
    },
  );

  return (
    <RecordReferences.Provider
      value={{ calls, chatId, open: setSelectedToolCallId }}
    >
      {children}
      {selectedToolCallId && (
        <ToolCall
          key={selectedToolCallId}
          toolCallId={selectedToolCallId}
          onClose={() => setSelectedToolCallId(undefined)}
        />
      )}
    </RecordReferences.Provider>
  );
};

export const RecordReferenceAnchor = ({
  href,
  message,
  children,
}: {
  href: string;
  message: RecordReferenceMessage;
  children: React.ReactNode;
}) => {
  const registry = useContext(RecordReferences);
  if (!registry || registry.chatId !== message.chat_id || !message.created)
    return children;
  const toolUseId = href.slice(1);
  const messageTime = Date.parse(message.created);
  const reference = registry.calls?.find(
    (call) =>
      call.tool_use_id === toolUseId &&
      call.finished_at &&
      Date.parse(call.finished_at) <= messageTime,
  );
  if (!reference) return children;
  return (
    <a
      href={href}
      className="link"
      onClick={(event) => {
        event.preventDefault();
        registry.open(reference.id);
      }}
    >
      {children}
    </a>
  );
};
