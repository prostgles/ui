import type { DBSSchema } from "@common/publishUtils";
import Btn from "@components/Btn";
import Popup from "@components/Popup/Popup";
import { mdiChat } from "@mdi/js";
import React from "react";
import { AgenticWorkflow } from "../AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/AgenticWorkflow/AgenticWorkflow";
import { useAgenticWorkflowChat } from "../AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/AgenticWorkflow/hooks/useAgenticWorkflowChat";
import { useLLMSetup } from "../AskLLM/Setup/LLMSetupProvider";

export const AgenticWorkflowPopup = ({
  workflow,
  onClose,
}: AgenticWorkflowPopupProps) => {
  const { setShowChat } = useLLMSetup();
  const { chatId } = useAgenticWorkflowChat(workflow);

  return (
    <Popup
      positioning="fullscreen"
      title={workflow.name}
      headerRightContent={
        chatId ?
          <Btn
            onClick={() => {
              setShowChat({ selectedChatId: chatId });
              onClose();
            }}
            iconPath={mdiChat}
            variant="faded"
            color="action"
          >
            Show chat
          </Btn>
        : undefined
      }
      onClose={onClose}
    >
      <AgenticWorkflow
        workflow_id={workflow.id}
        validatedWorkflowDataIsValid={true}
        chatId={undefined}
        inputData={undefined}
        tool_use_id={workflow.tool_use_id ?? undefined}
        workflowValidationError={undefined}
      />
    </Popup>
  );
};

export type AgenticWorkflowPopupProps = {
  workflow: Pick<DBSSchema["agentic_workflows"], "id" | "name" | "tool_use_id">;
  onClose: () => void;
};
