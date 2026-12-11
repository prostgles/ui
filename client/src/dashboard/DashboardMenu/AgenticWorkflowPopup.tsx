import type { DBSSchema } from "@common/publishUtils";
import Btn from "@components/Btn";
import Popup from "@components/Popup/Popup";
import { Select } from "@components/Select/Select";
import { mdiChat } from "@mdi/js";
import React, { useState } from "react";
import { usePrglCore } from "src/useAppState/PrglCoreContextProvider";
import { AgenticWorkflow } from "../AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/AgenticWorkflow/AgenticWorkflow";
import { useAgenticWorkflowChat } from "../AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/AgenticWorkflow/hooks/useAgenticWorkflowChat";
import { useLLMSetup } from "../AskLLM/Setup/LLMSetupProvider";
import type { WorkflowRunListRow } from "./getAgenticWorkflowListItem";

export const AgenticWorkflowPopup = ({
  workflow,
  relatedRuns,
  onClose,
}:
  | (AgenticWorkflowPopupProps & { relatedRuns?: never })
  | {
      workflow?: never;
      relatedRuns: {
        initialRunId: number;
        runs: WorkflowRunListRow[];
      };
      onClose: VoidFunction;
    }) => {
  const { setShowChat } = useLLMSetup();
  const { chatId } = useAgenticWorkflowChat(workflow);
  const { dbs } = usePrglCore();
  const [selectedRunId, setSelectedRunId] = useState(relatedRuns?.initialRunId);
  const {
    data: workflowRuns,
    error,
    isLoading,
  } = dbs.agentic_workflow_runs.useSubscribe(
    { workflow_id: workflow?.id },
    {
      select: { id: 1, workflow_id: 1, state: 1, created: 1 },
      orderBy: { created: -1, id: -1 },
    },
    { skip: !workflow },
  );
  const runs = relatedRuns?.runs ?? workflowRuns;
  const selectedRun =
    runs?.find(({ id }) => id === selectedRunId) ?? relatedRuns?.runs[0];
  const workflowId = workflow?.id ?? selectedRun?.workflow_id;

  return (
    <Popup
      {...(relatedRuns ?
        {
          showFullscreenToggle: { defaultValue: true },
          clickCatchStyle: { opacity: 1 },
        }
      : { positioning: "fullscreen" })}
      title={
        <div className="flex-row ai-center gap-p5">
          {workflow?.name ?? "Related workflow runs"}
          <Select
            size="small"
            title="Select workflow run"
            value={selectedRun?.id}
            optional={!!workflow}
            emptyLabel={
              runs?.length ? "Latest run"
              : error ?
                "Run history unavailable"
              : isLoading ?
                "Loading runs…"
              : "No runs yet"
            }
            fullOptions={(runs ?? []).map((run) => ({
              key: run.id,
              label: `Run ${run.id}`,
              subLabel: `${run.state.status} · ${new Date(run.created).toLocaleString()}`,
            }))}
            onChange={setSelectedRunId}
          />
        </div>
      }
      headerRightContent={
        workflow && chatId ?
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
        key={workflowId}
        workflow_id={workflowId}
        workflowRunId={selectedRun?.id}
        validatedWorkflowDataIsValid={true}
        chatId={undefined}
        inputData={undefined}
        tool_use_id={workflow?.tool_use_id ?? undefined}
        workflowValidationError={undefined}
      />
    </Popup>
  );
};

export type AgenticWorkflowPopupProps = {
  workflow: Pick<DBSSchema["agentic_workflows"], "id" | "name" | "tool_use_id">;
  onClose: () => void;
};
