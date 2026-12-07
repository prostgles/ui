import { canManageBusinessAccess } from "@common/authTypesAndConstants";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import { useAlert } from "@components/AlertProvider";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { SearchList } from "@components/SearchList/SearchList";
import { mdiPlus } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import {
  defineJoin,
  pickKeys,
  type AnyObject,
  type DBSchemaTable,
  type FilterItem,
  type FullFilter,
  type Select,
} from "prostgles-types";
import React, { useMemo, useState } from "react";
import { ActionColumnChats } from "../W_Table/ColumnMenu/ColumnDisplayFormat/ActionColumnChats";
import { AgenticWorkflowPopup } from "./AgenticWorkflowPopup";
import { DashboardMenuSection } from "./DashboardMenuSection";
import {
  getAgenticWorkflowListItem,
  getWorkflowRunListItem,
  workflowListSelect,
  workflowRunListSelect,
} from "./getAgenticWorkflowListItem";

export const SavedAgenticWorkflowsAndContainers = ({
  filter,
  onOpenChat,
}: {
  filter?: WorkflowFilter;
  onOpenChat?: VoidFunction;
}) => {
  const { dbs, connectionId, sql, user } = usePrgl();
  const { addAlert } = useAlert();
  const [selection, setSelection] = useState<{
    type: "workflow" | "run";
    id: number;
  }>();
  const workflowName =
    filter && "jobId" in filter ? filter.workflowName : undefined;
  const runFilter = filter && getWorkflowRunFilter(filter);
  const { data: filteredRuns, error } = dbs.agentic_workflow_runs.useSubscribe(
    runFilter && {
      $and: [
        {
          $existsJoined: { agentic_workflows: { connection_id: connectionId } },
        },
        runFilter,
      ],
    },
    { select: workflowRunListSelect, orderBy: { created: -1 } },
    { skip: !runFilter },
  );
  const runs = runFilter && filteredRuns;
  const showDefinition =
    !filter ||
    (!!workflowName &&
      !runs?.some((run) => run.agentic_workflows[0]?.name === workflowName));

  const { data: agenticWorkflows } = dbs.agentic_workflows.useSubscribe(
    {
      connection_id: connectionId,
      ...(workflowName && { name: workflowName, source_key: { "<>": null } }),
    },
    {
      select: {
        ...workflowListSelect,
        saved: 1,
        agentic_workflow_runs: defineJoin({
          $leftJoin: "agentic_workflow_runs",
          select: { id: 1 } satisfies Select<
            DBSSchema["agentic_workflow_runs"]
          >,
          limit: 1,
          filter: {
            state: { "@>": { status: "running" } },
          } satisfies FilterItem<DBSSchema["agentic_workflow_runs"]>,
        }),
      },
      ...(workflowName && { limit: 2 }),
      orderBy: [{ key: "created", asc: false }],
    },
    { skip: !showDefinition },
  );

  const items = useMemo(() => {
    const runItems = (runs ?? []).map((run) => ({
      ...getWorkflowRunListItem(run),
      onPress: () => setSelection({ type: "run", id: run.id }),
    }));
    if (!showDefinition) return runItems;
    /* Only link a configured name when it identifies one visible definition. */
    if (workflowName && agenticWorkflows?.length !== 1) {
      return [
        { key: `workflow-${workflowName}`, label: workflowName },
        ...runItems,
      ];
    }
    const workflowItems = (agenticWorkflows ?? [])
      .filter(
        (workflow) =>
          workflowName ||
          workflow.saved ||
          workflow.agentic_workflow_runs.length,
      )
      .map((workflow) => ({
        ...getAgenticWorkflowListItem(
          workflow,
          !workflowName && !!workflow.agentic_workflow_runs.length,
        ),
        onPress: () => setSelection({ type: "workflow", id: workflow.id }),
      }));
    return [...workflowItems, ...runItems];
  }, [agenticWorkflows, workflowName, showDefinition, runs]);
  const selectedWorkflow =
    selection?.type === "workflow" &&
    showDefinition &&
    agenticWorkflows?.find(({ id }) => id === selection.id);

  const title = filter ? "Related workflows" : "Agentic workflows";
  const workflowSection = (
    <DashboardMenuSection
      title={title}
      itemCount={items.length}
      addButton={
        !filter &&
        sql &&
        canManageBusinessAccess(user?.type) && (
          <Btn
            title="Create Agentic Workflow"
            iconPath={mdiPlus}
            size="small"
            color="action"
            onClick={() => {
              addAlert({
                children: (
                  <>
                    Agentic workflows are created through the{" "}
                    <strong>Create workflow</strong> prompt in the AI Assistant
                    chat.
                  </>
                ),
              });
            }}
          />
        )
      }
    >
      <SearchList
        placeholder="Search agentic workflows"
        data-command={filter ? undefined : "SavedAgenticWorkflowsAndContainers"}
        items={items}
        noResultsContent={null}
        noSearchLimit={filter ? Infinity : undefined}
        limit={filter ? Infinity : undefined}
        searchEmpty={true}
        style={{ maxWidth: "600px" }}
      />
      {selectedWorkflow && (
        <AgenticWorkflowPopup
          workflow={selectedWorkflow}
          onClose={() => setSelection(undefined)}
        />
      )}
      {selection?.type === "run" && runs && runs.length > 0 && (
        <AgenticWorkflowPopup
          relatedRuns={{ initialRunId: selection.id, runs }}
          onClose={() => setSelection(undefined)}
        />
      )}
    </DashboardMenuSection>
  );
  if (!filter) return workflowSection;
  return (
    <>
      <ErrorComponent error={runFilter && error} />
      {items.length ?
        <section aria-label={title}>{workflowSection}</section>
      : "row" in filter ?
        <ActionColumnChats {...filter} onOpen={onOpenChat} />
      : null}
    </>
  );
};

type WorkflowFilter =
  | { jobId: string | undefined; workflowName: string | undefined }
  | { table: DBSchemaTable; row: AnyObject };

const getWorkflowRunFilter = (
  filter: WorkflowFilter,
):
  | FullFilter<DBSSchema["agentic_workflow_runs"], DBGeneratedSchema>
  | undefined => {
  if ("jobId" in filter) {
    return filter.jobId ? { invocation_id: filter.jobId } : undefined;
  }
  const { table, row } = filter;
  const rowFilters = table.uniqueColumnGroups
    ?.filter(
      (columns) =>
        columns.length && columns.every((column) => row[column] != null),
    )
    .map(
      (columns) =>
        ({
          related_records: {
            "@>": [{ tableName: table.name, row: pickKeys(row, columns) }],
          },
        }) satisfies FilterItem<DBSSchema["agentic_workflow_runs"]>,
    );
  return rowFilters?.length ? { $or: rowFilters } : undefined;
};
