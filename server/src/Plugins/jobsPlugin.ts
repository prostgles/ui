import { CHIP_COLOR_NAMES } from "@common/ColumnConfig/chipColors";
import {
  DEFAULT_JOB_ICON,
  jobProgressColumns,
  jobQueuedAgoColumn,
  jobSummaryColumn,
  jobTargetColumns,
  jobTitleColumn,
  type JobDisplay,
  type TableOptions,
} from "@common/managedTableSchema";
import type { FunctionOptionsMap } from "@common/functionOptions";
import type { FunctionDefinitionWithDisplay } from "../cli/overrides/defineFunction";
import type { SchemaConfig } from "../schemaConfig";
import type { JobRecord, JobStatus } from "prostgles-server";
import { mergeDefinitions } from "./mergeDefinitions";
import type { PluginDefinition } from "./Plugins";

export const getJobsPlugin = ({
  tableName,
  jobs,
  functions,
  functionOptions,
  plugins,
  hasLocalUsersTable,
}: Pick<SchemaConfig, "jobs" | "functions"> & {
  tableName: string;
  functionOptions: FunctionOptionsMap | null | undefined;
  plugins: PluginDefinition[];
  hasLocalUsersTable: boolean;
}):
  | (PluginDefinition & {
      jobs: NonNullable<SchemaConfig["jobs"]>;
      displays: Record<string, JobDisplay>;
    })
  | undefined => {
  let definitions = jobs?.definitions;
  for (const plugin of plugins) {
    definitions = mergeDefinitions(definitions, plugin.jobDefinitions, "Job");
  }
  if (!definitions) return;

  const startOptions = new Map<string, Partial<JobDisplay>>();
  for (const source of [...plugins, { functions }]) {
    const controls = Object.values(source.functions ?? {}).flatMap((group) =>
      Object.entries<FunctionDefinitionWithDisplay>(group.functions),
    );
    for (const [name, { jobControl, display }] of controls) {
      if (!jobControl || startOptions.has(jobControl.jobName)) continue;
      const { operation } = jobControl;
      if (
        typeof operation === "string" ?
          operation !== "startOrRetry"
        : !operation.includes("startOrRetry")
      )
        continue;
      const configured = functionOptions?.[name];
      const button = {
        ...display?.action?.defaultValue,
        ...configured?.action?.defaultValue,
      };
      const title = configured?.title ?? display?.title ?? button.text;
      if (title || button.icon || button.color) {
        startOptions.set(jobControl.jobName, {
          title,
          icon: button.icon,
          color: button.color,
        });
      }
    }
  }
  const displays = Object.fromEntries(
    Object.entries(definitions).map(([name, job]) => {
      const options = startOptions.get(name);
      return [
        name,
        {
          title: job.display?.title ?? options?.title ?? name,
          icon: job.display?.icon ?? options?.icon ?? DEFAULT_JOB_ICON,
          color: job.display?.color ?? options?.color,
        } satisfies JobDisplay,
      ] as const;
    }),
  );
  return {
    jobs: { ...jobs, tableName, definitions },
    displays,
    tableConfig:
      hasLocalUsersTable ?
        {
          [tableName]: {
            constraints: {
              [getJobUserForeignKeyName(tableName)]:
                `FOREIGN KEY (user_id) REFERENCES users(id)${jobs?.userForeignKey ? " NOT VALID" : ""}`,
            },
          },
        }
      : undefined,
    tableOptions: {
      [tableName]: getJobsTableOptions(displays),
    },
  };
};

export const getJobUserForeignKeyName = (tableName: string) =>
  `${tableName}_user_id_fkey`;

const jobStatusColors = {
  pending: "yellow",
  running: "blue",
  succeeded: "green",
  failed: "red",
  cancelled: "gray",
} satisfies Record<JobStatus, keyof typeof CHIP_COLOR_NAMES>;

const jobAgeFormat = {
  type: "Age",
  params: { variant: "short", showAgo: true, showTimestamp: true },
} as const;

const jobErrorColumn = {
  name: "error_json",
  sourceColumn: "error" satisfies keyof JobRecord,
} as const;

const jobErrorStyle = {
  type: "Fixed",
  textColor: CHIP_COLOR_NAMES.red.textColor,
  chipColor: CHIP_COLOR_NAMES.red.color,
} as const;

type JobColumnName =
  | keyof JobRecord
  | "duration"
  | typeof jobTitleColumn
  | typeof jobSummaryColumn.name
  | typeof jobErrorColumn.name
  | typeof jobQueuedAgoColumn.name;
type JobColumnConfig = NonNullable<
  NonNullable<TableOptions["columns"]>[string]
>;

const getJobsTableOptions = (
  displays: Record<string, JobDisplay>,
): TableOptions => ({
  label: "Jobs",
  icon: DEFAULT_JOB_ICON,
  managedTableType: "jobs",
  rowIconColumn: undefined,
  defaultColumns: [
    jobTitleColumn,
    jobTargetColumns.key,
    "status",
    ...jobProgressColumns,
    "attempts",
    "created_at",
    "duration",
    "warnings",
    "error",
    "output",
  ] satisfies JobColumnName[],
  sort: [{ key: "created_at", asc: false }],
  referenceDisplay: { columns: [{ name: "status" }] },
  card: {
    headerColumn: jobTitleColumn,
    subHeaderColumn: jobTargetColumns.key,
    summaryFields: [jobSummaryColumn.name],
    excludeFromAdditional: [
      jobSummaryColumn.sourceColumn,
      ...jobProgressColumns,
      "warnings",
      jobErrorColumn.sourceColumn,
      jobQueuedAgoColumn.name,
    ] satisfies JobColumnName[],
    layoutSections: [
      {
        items: [
          "attempts",
          "created_at",
          "duration",
          jobErrorColumn.name,
          "output",
          "id",
          "started_at",
          "finished_at",
          jobTargetColumns.table,
          "params",
          "user_id",
          {
            key: "logs" satisfies keyof JobRecord,
            labelPlacement: "hidden",
            columnSpan: 2,
          },
        ],
      },
    ],
  },
  columns: {
    id: { label: "Job ID" },
    job_name: { label: "Job name" },
    [jobTitleColumn]: {
      label: "Job",
      width: 220,
      renderAs: {
        type: "Mapped",
        params: {
          column: "job_name" satisfies keyof JobRecord,
          values: displays,
          defaultIcon: DEFAULT_JOB_ICON,
        },
      },
    },
    [jobSummaryColumn.name]: {
      ...getJobColumnAlias({
        column: jobSummaryColumn.sourceColumn,
        label: "Job summary",
        tsDataType: "string",
        udt_name: "text",
      }),
      defaultRenderAs: {
        type: "Internal",
        fullWidth: true,
        selectColumns: jobSummaryColumn.selectColumns,
        params: { component: "JobProgress", variant: "summary" },
      },
    },
    status: {
      label: "Status",
      width: 120,
      style: {
        type: "Conditional",
        conditions: Object.entries(jobStatusColors).map(
          ([condition, color]) => {
            const style = CHIP_COLOR_NAMES[color];
            return {
              operator: "=",
              condition,
              chipColor: style.color,
              textColor: style.textColor,
              borderColor: style.borderColor,
            };
          },
        ),
      },
    },
    progress_message: { label: "Progress message", width: 260 },
    progress_numeric: {
      label: "Progress",
      width: 180,
      defaultRenderAs: {
        type: "Internal",
        params: { component: "JobProgress", variant: "compact" },
      },
    },
    attempts: { label: "Attempts", width: 100 },
    created_at: { label: "Queued", width: 160, renderAs: jobAgeFormat },
    [jobQueuedAgoColumn.name]: {
      ...getJobColumnAlias({
        column: jobQueuedAgoColumn.sourceColumn,
        label: "Queued",
        tsDataType: "string",
        udt_name: "timestamptz",
      }),
      renderAs: {
        ...jobAgeFormat,
        params: { ...jobAgeFormat.params, showTimestamp: false },
      },
    },
    started_at: { label: "Started", width: 160, renderAs: jobAgeFormat },
    finished_at: { label: "Finished", width: 160, renderAs: jobAgeFormat },
    duration: {
      label: "Duration",
      width: 140,
      renderAs: {
        type: "Stopwatch",
        params: { startColumn: "started_at", endColumn: "finished_at" },
      },
      computedConfig: {
        column: "finished_at",
        tsDataType: "any",
        udt_name: "interval",
        funcDef: {
          key: "$duration",
          label: "Duration",
          subLabel:
            "Duration of the latest attempt, excluding queue and retry waits",
        },
        args: { $duration: { otherColumn: "started_at" } },
      },
    },
    logs: { label: "Job logs", renderAs: { type: "Logs" } },
    warnings: { label: "Warnings", width: 260 },
    error: {
      label: "Error",
      width: 320,
      renderAs: { type: "JSON Summary", params: { path: ["message"] } },
      style: jobErrorStyle,
    },
    [jobErrorColumn.name]: {
      ...getJobColumnAlias({
        column: jobErrorColumn.sourceColumn,
        label: "Error",
        tsDataType: "any",
        udt_name: "jsonb",
      }),
      renderAs: { type: "JSON Summary", params: { path: [] } },
      style: jobErrorStyle,
    },
    output: {
      label: "Output",
      width: 140,
      renderAs: { type: "JSON Summary", params: { path: [] } },
    },
    [jobTargetColumns.table]: { label: "Target table" },
    [jobTargetColumns.key]: {
      label: "Target row",
      width: 220,
      defaultRenderAs: {
        type: "Internal",
        selectColumns: [jobTargetColumns.table],
        params: { component: "JobTarget" },
      },
    },
    params: { label: "Parameters" },
    user_id: { label: "User" },
    occurrence: { label: "Occurrence", renderAs: jobAgeFormat },
    reason: { label: "Reason" },
    max_attempts: { label: "Maximum attempts" },
    delay_ms: { label: "Retry delay (ms)" },
    backoff: { label: "Retry backoff" },
    cancel_requested: { label: "Cancellation requested" },
    checkpoint: { label: "Checkpoint" },
    has_checkpoint: { label: "Has checkpoint" },
    run_at: { label: "Run at", renderAs: jobAgeFormat },
    lease_token: { label: "Lease token" },
    locked_until: {
      label: "Locked until",
      renderAs: jobAgeFormat,
    },
    max_stalled_count: { label: "Maximum stalled attempts" },
    stalled_count: { label: "Stalled attempts" },
  } satisfies Partial<Record<JobColumnName, JobColumnConfig>>,
});

const getJobColumnAlias = ({
  label,
  ...source
}: Pick<
  NonNullable<JobColumnConfig["computedConfig"]>,
  "tsDataType" | "udt_name"
> & {
  column: keyof JobRecord;
  label: string;
}): JobColumnConfig => ({
  label,
  computedConfig: {
    ...source,
    funcDef: { key: "$column", label, subLabel: "" },
  },
});
