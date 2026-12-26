import { getFunctionActionValue } from "@common/functionOptions";
import { jobTargetColumns } from "@common/managedTableSchema";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { ROW_ACTIONS_COLUMN, useFetch } from "prostgles-client";
import type { JobRecord } from "prostgles-types";
import { useCallback } from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";
import type { getFunctionOutput } from "./getFunctionOutput";
import { getJobActionFunctions } from "./getJobActionFunctions";
import { getTableActionSelect } from "./getTableActionSelect";

const controlColumns = [
  "job_name",
  jobTargetColumns.table,
  jobTargetColumns.key,
] as const satisfies readonly (keyof JobRecord)[];
type ControlRow = Partial<Pick<JobRecord, (typeof controlColumns)[number]>>;

export const useReturnedJobControl = (
  job: ReturnType<typeof getFunctionOutput>["job"],
) => {
  const { methods, tables, db } = usePrgl();
  const jobs = job && tables.find(({ name }) => name === job.tableName);
  const findOne = jobs && db[jobs.name]?.findOne;
  const select = controlColumns.filter((name) =>
    jobs?.columns.some((column) => column.name === name && column.select),
  );
  /* Resolve once so changing runs in the picker is independent of the original job. */
  const lookup = useCallback(
    async (id: string, select: string[]) => findOne?.({ id }, { select }),
    [findOne],
  );
  const { data: run, error } = useFetch<ControlRow | undefined>(
    lookup,
    [job?.jobId, select],
    {
      skip: !findOne || !select.includes("job_name"),
    },
  );
  const matches = Object.fromEntries(
    run && job ?
      Object.entries(methods).filter(
        ([, { jobControl }]) =>
          jobControl?.jobsTableName === job.tableName &&
          jobControl.jobName === run.job_name,
      )
    : [],
  );
  const controls = Object.values(matches);
  const method =
    controls.find(({ jobControl }) => jobControl?.operations.startOrRetry) ??
    controls[0];
  const binding = method?.jobControl;
  const table = run && tables.find(({ name }) => name === run.target_table);
  const rowKey = run?.target_row_pkey;
  const jobIdColumn = binding?.rowJobIdColumn;
  const handler = table && db[table.name];
  const canRead =
    handler?.find &&
    rowKey &&
    jobIdColumn &&
    table?.columns.some(
      ({ name, select, filter }) => name === jobIdColumn && select && filter,
    );
  const target = useSubscribeOrFind(
    handler,
    rowKey ?? {},
    {
      select:
        canRead && table ?
          {
            [jobIdColumn]: 1,
            [ROW_ACTIONS_COLUMN]: 1,
            ...getTableActionSelect(matches, table, tables),
          }
        : {},
      limit: 1,
    },
    { skip: !canRead },
  );
  if (!job || !method || !binding) {
    return { error };
  }
  if (binding.manualJobIdArgName) {
    return { control: { method, manualControls: controls } };
  }
  if (!canRead || !table) {
    return { error: "Job controls require access to the linked row." };
  }
  if (target.error || target.isLoading) {
    return { error: target.error };
  }
  const [queryRow] = target.data ?? [];
  if (queryRow?.[binding.rowJobIdColumn] !== job.jobId) {
    return { error: "The row is unavailable or no longer points to this job." };
  }
  const [action] = getJobActionFunctions(
    matches,
    table,
    binding,
    queryRow[ROW_ACTIONS_COLUMN],
  );
  const published = action && matches[action.methodName];
  if (!published) {
    return {};
  }
  const buttonStyle = getFunctionActionValue(
    published,
    queryRow,
    action.methodName,
  );
  return {
    rowControlName: action.methodName,
    control: {
      method: published,
      disabledInfo: buttonStyle.disabledInfo,
      record: {
        /* The popup uses the link for status and display. */
        row: { ...rowKey, [binding.rowJobIdColumn]: job.jobId },
        queryRow,
        table,
        argName: action.argName,
        buttonStyle,
      },
    },
  };
};
