import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import { sliceText } from "@common/utils";
import Chip from "@components/Chip";
import { Icon } from "@components/Icon/Icon";
import Loading from "@components/Loader/Loading";
import type { SearchListItem } from "@components/SearchList/SearchList";
import { mdiCubeOutline } from "@mdi/js";
import {
  defineJoin,
  type Select,
  type SelectReturnType,
} from "prostgles-types";
import React from "react";
import { CustomTableAccessSummary } from "../DatabaseAccessEditor/CustomTableAccessSummary";

export const workflowListSelect = {
  id: 1,
  name: 1,
  tool_use_id: 1,
  definition_data: 1,
  definition_override: 1,
  definition_summary: 1,
} as const satisfies Select<DBSSchema["agentic_workflows"], DBGeneratedSchema>;

type WorkflowListRow = Pick<
  DBSSchema["agentic_workflows"],
  keyof typeof workflowListSelect
>;

export const getAgenticWorkflowListItem = (
  workflow: WorkflowListRow,
  isRunning: boolean,
) => {
  const access =
    workflow.definition_override?.databaseAccessDefinitions ??
    workflow.definition_data.databaseAccessDefinitions;
  return {
    key: workflow.id,
    label: workflow.name,
    subLabel: sliceText(workflow.definition_summary, 200),
    styles: {
      rowInner: { minWidth: 0 },
      labelWrapper: { minWidth: 0 },
      label: { whiteSpace: "nowrap" },
      subLabel: { whiteSpace: "nowrap" },
    },
    contentLeft:
      isRunning ? <Loading sizePx={16} /> : <Icon path={mdiCubeOutline} />,
    contentBottom: access?.mode === "custom" && (
      <CustomTableAccessSummary tablePermissions={access.tablePermissions} />
    ),
  } satisfies SearchListItem;
};

export const workflowRunListSelect = {
  id: 1,
  workflow_id: 1,
  created: 1,
  state: 1,
  log: 1,
  agentic_workflows: defineJoin({
    $leftJoin: "agentic_workflows",
    select: {
      ...workflowListSelect,
      source_key: 1,
    } satisfies Select<DBSSchema["agentic_workflows"]>,
  }),
} as const satisfies Select<
  DBSSchema["agentic_workflow_runs"],
  DBGeneratedSchema
>;

export type WorkflowRunListRow = SelectReturnType<
  DBGeneratedSchema,
  { select: typeof workflowRunListSelect },
  DBSSchema["agentic_workflow_runs"],
  false
>;

export const getWorkflowRunListItem = (run: WorkflowRunListRow) => {
  const [workflow] = run.agentic_workflows;
  const { status, message } = run.state;
  const statusMessage =
    message ??
    (status === "error" ?
      run.log.findLast(({ type }) => type === "error" || type === "stderr")
        ?.text
    : undefined);
  return {
    ...(workflow && getAgenticWorkflowListItem(workflow, status === "running")),
    key: `run-${run.id}`,
    label: workflow?.name ?? "Workflow",
    subLabel: [
      `Run ${run.id}`,
      new Date(run.created).toLocaleString(),
      sliceText(statusMessage, 100),
    ]
      .filter(Boolean)
      .join(" · "),
    title: statusMessage,
    contentRight: <Chip color={runStatusColors[status]}>{status}</Chip>,
  } satisfies SearchListItem;
};

const runStatusColors = {
  completed: "green",
  running: "blue",
  stopped: "orange",
  "timed-out": "red",
  error: "red",
} as const satisfies Record<
  DBSSchema["agentic_workflow_runs"]["state"]["status"],
  React.ComponentProps<typeof Chip>["color"]
>;
