import type { RecordReferenceMessage } from "@components/Chat/RecordReferenceAnchor";
import Btn from "@components/Btn";
import { Marked } from "@components/Chat/Marked";
import { Expander } from "@components/Expander";
import { mdiBrain } from "@mdi/js";
import type { SQLHandler } from "prostgles-client";
import React from "react";
import type { LoadedSuggestions } from "src/dashboard/Dashboard/dashboardUtils";
import { type LLMMessageContent } from "../ToolUseChatMessage/ToolUseChatMessage";

export const LLMChatMessageContentText = (props: {
  message: RecordReferenceMessage;
  messageContent: Extract<LLMMessageContent, { type: "text"; text: string }>;
  loadedSuggestions: LoadedSuggestions | undefined;
  sqlHandler: SQLHandler | undefined;
}) => {
  const {
    message,
    messageContent: { reasoning, text },
    loadedSuggestions,
    sqlHandler,
  } = props;
  return (
    <React.Fragment>
      {reasoning && (
        <Expander
          getButton={() => (
            <Btn
              title="Reasoning"
              iconPath={mdiBrain}
              variant="text"
              size="small"
            >
              Reasoning
            </Btn>
          )}
        >
          <Marked
            codeHeader={undefined}
            content={reasoning}
            message={message}
            sqlHandler={sqlHandler}
            loadedSuggestions={loadedSuggestions}
          />
        </Expander>
      )}
      {text && (
        <Marked
          codeHeader={undefined}
          content={text}
          message={message}
          sqlHandler={sqlHandler}
          loadedSuggestions={loadedSuggestions}
        />
      )}
    </React.Fragment>
  );
};
