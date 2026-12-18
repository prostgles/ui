import { useEffect, useState } from "react";
import { usePrglCore } from "src/useAppState/PrglCoreContextProvider";

export const useAgenticWorkflowState = ({
  workflow_id,
  workflowRunId,
  validatedWorkflowDataIsValid,
}: {
  workflow_id: number | undefined;
  workflowRunId?: number;
  validatedWorkflowDataIsValid: boolean | undefined;
}) => {
  const [activeTab, setActiveTab] = useState(
    workflow_id ? "Details" : "Definition",
  );
  useEffect(() => {
    if (validatedWorkflowDataIsValid) {
      setActiveTab("Details");
    }
  }, [validatedWorkflowDataIsValid]);

  const { dbs } = usePrglCore();
  const { data: latestRun } = dbs.agentic_workflow_runs.useSubscribeOne(
    {
      ...(workflowRunId === undefined ?
        { workflow_id }
      : { id: workflowRunId, workflow_id }),
    },
    {
      select: { log: 0 },
      orderBy: { created: -1 },
    },
    {
      skip: workflow_id === undefined,
    },
  );

  return {
    activeTab,
    setActiveTab,
    workflow_id,
    latestRun,
  };
};
