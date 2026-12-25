import { USER_TYPES } from "@common/authTypesAndConstants";
import { getFinishedAgentMessage } from "@common/llmUtils";
import Btn from "@components/Btn";
import { RecordReferencesProvider } from "@components/Chat/RecordReferenceAnchor";
import { Chat } from "@components/Chat/Chat";
import { FlexCol } from "@components/Flex";
import Popup from "@components/Popup/Popup";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React from "react";
import { useDebouncedCallback } from "src/hooks/useDebouncedCallback";
import type { Prgl } from "../../../App";
import type { LoadedSuggestions } from "../../Dashboard/dashboardUtils";
import { AskLLMChatActionBar } from "../ChatActionBar/AskLLMChatActionBar";
import { AskLLMChatActionBarMCPTools } from "../ChatActionBar/AskLLMChatActionBarMCPTools";
import type { LLMSetupStateReady } from "../Setup/LLMSetupProvider";
import { AskLLMChatHeader } from "./AskLLMChatHeader";
import { useAskLLMChatSend } from "./useAskLLMChatSend";
import { useLLMChat } from "./useLLMChat";
import { useLLMSchemaStr } from "./useLLMSchemaStr";
import type { DBSSchema } from "@common/publishUtils";
const CHAT_WIDTH = 900;

export type AskLLMChatProps = Pick<
  Required<Prgl["dbsMethods"]>,
  "askLLM" | "stopAskLLM"
> & {
  setupState: LLMSetupStateReady;
  onClose: VoidFunction;
  workspaceId: string | undefined;
  loadedSuggestions: LoadedSuggestions | undefined;
  selectedChat:
    | { type: "toolApproval"; id: number }
    | {
        type: "agent";
        id: number;
        parent_message_id: DBSSchema["llm_messages"]["id"];
      }
    | {
        type: "agenticWorkflow";
        id: number;
        parent_agentic_workflow_run_id: DBSSchema["agentic_workflow_runs"]["id"];
      }
    | undefined;
};

export const AskLLMChat = (props: AskLLMChatProps) => {
  const {
    onClose,
    setupState,
    workspaceId,
    loadedSuggestions,
    askLLM,
    stopAskLLM,
    selectedChat,
  } = props;
  const { tables, user, connectionId, connection, dbs, sql } = usePrgl();
  const chatState = useLLMChat({
    ...setupState,
    loadedSuggestions,
    dbs,
    user,
    connectionId,
    workspaceId,
    selectedChat,
  });
  const {
    messages,
    activeChat,
    activeChatId,
    latestChats,
    llmMessages,
    prompt,
  } = chatState;
  const { preferredPromptId, createNewChat } = chatState;
  const { dbSchemaForPrompt } = useLLMSchemaStr({
    tables,
    sql,
    connection,
    activeChat,
  });
  const isAdmin = user?.type === USER_TYPES.ADMIN;
  const { chatIsLoading, onStopSending, sendMessage } = useAskLLMChatSend({
    askLLM,
    stopAskLLM,
    activeChatId,
    activeChat,
    dbSchemaForPrompt,
  });
  const onCurrentlyTypedMessageChange = useDebouncedCallback(
    (currently_typed_message: string) => {
      if (!activeChatId || chatIsLoading) return;
      void dbs.llm_chats.update(
        { id: activeChatId },
        { currently_typed_message },
      );
    },
    [activeChatId, chatIsLoading, dbs.llm_chats],
  );

  const agentChat =
    selectedChat?.type === "agent" || selectedChat?.type === "agenticWorkflow" ?
      activeChat
    : undefined;

  /* Prevents flickering when popup is opened */
  if (!messages) return;

  const showFullscreen =
    user?.options?.llmChatWindowPositioning === "fullscreen";

  return (
    <Popup
      key={showFullscreen.toString()}
      data-command="AskLLM.popup"
      data-key={activeChat?.agent_info?.type}
      showFullscreenToggle={{
        getContentStyle: (isFullscreen) =>
          isFullscreen && !window.isLowWidthScreen ?
            { alignItems: "center" }
          : {},
        getStyle: (isFullscreen) =>
          isFullscreen ?
            {}
          : {
              width: `min(calc(100vw - 2px), ${CHAT_WIDTH}px)`,
              minWidth: "0",
              maxWidth: `${CHAT_WIDTH}px`,
            },
        defaultValue: showFullscreen ? true : undefined,
      }}
      title={(rootDiv) => (
        <AskLLMChatHeader
          {...setupState}
          {...chatState}
          chatRootDiv={rootDiv}
        />
      )}
      positioning={agentChat ? "center" : "right-panel"}
      clickCatchStyle={agentChat ? undefined : { opacity: 0.1 }}
      onClickClose={false}
      onClose={onClose}
      contentClassName="p-0 f-1"
      rootStyle={{
        flex: 1,
      }}
      rootChildStyle={{
        flex: 1,
      }}
      contentStyle={{
        width: "100%",
        overflow: "unset",
      }}
      rootChildClassname="AskLLMChat"
    >
      {activeChat && (
        <FlexCol
          className="min-h-0 f-1"
          style={{
            whiteSpace: "pre-line",
            /**
             * Expand to 800px but shrink on smaller screens
             */
            minWidth: "min(100%, max(800px, 100%))",
            width: "100%",
          }}
        >
          <RecordReferencesProvider key={activeChat.id} chatId={activeChat.id}>
            <Chat
              style={chatStyle}
              messages={messages}
              maxWidth={CHAT_WIDTH}
              onSend={sendMessage}
              disabledInfo={getFinishedAgentMessage(activeChat)}
              currentlyTypedMessage={activeChat.currently_typed_message}
              onCurrentlyTypedMessageChange={onCurrentlyTypedMessageChange}
              isLoading={chatIsLoading}
              onStopSending={onStopSending}
              actionBar={
                isAdmin ?
                  <AskLLMChatActionBar
                    activeChat={activeChat}
                    setupState={setupState}
                    prompt={prompt}
                    dbSchemaForPrompt={dbSchemaForPrompt}
                    llmMessages={llmMessages ?? []}
                  />
                : <AskLLMChatActionBarMCPTools activeChat={activeChat} />
              }
            />
          </RecordReferencesProvider>
        </FlexCol>
      )}

      {latestChats && !activeChat && (
        <Btn
          onClickPromise={async () => createNewChat(preferredPromptId)}
          className="m-2"
          color="action"
          variant="filled"
          data-command="AskLLMChat.NewChat"
        >
          Start new chat
        </Btn>
      )}
    </Popup>
  );
};

const chatStyle = {
  minWidth: `min(${CHAT_WIDTH}px, 100%)`,
  minHeight: "0",
} satisfies React.CSSProperties;
