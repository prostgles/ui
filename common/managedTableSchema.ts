import type { AuditTableRow, JobRecord, JSONB } from "prostgles-types";
import type { ActionColumnsParams } from "./actionColumn";
import type { ColumnConfig } from "./ColumnConfig/ColumnConfig";
import type { UserColumnFormat } from "./columnDisplayFormat.schema";
import type { DBSSchema } from "./publishUtils";
import type { RequiredKeepUndefined } from "./utils";

export const DEFAULT_JOB_ICON = "BriefcaseClockOutline";
export const jobIdColumn = "id" satisfies keyof JobRecord;
export const jobTitleColumn = "job_title";
export const jobTargetColumns = {
  table: "target_table",
  key: "target_row_pkey",
} as const satisfies Record<string, keyof JobRecord>;
export const jobProgressColumns = [
  "progress_message",
  "progress_numeric",
] as const satisfies readonly (keyof JobRecord)[];
export const jobSummaryColumn = {
  name: "job_summary",
  sourceColumn: "status" satisfies keyof JobRecord,
  selectColumns: [
    ...jobProgressColumns,
    "cancel_requested",
    "started_at",
    "warnings",
    "error",
    "output",
  ] satisfies (keyof JobRecord)[],
} as const;
export type JobProgressVariant = "compact" | "summary";
export type JobSummaryFields = Partial<
  Pick<JobRecord, (typeof jobSummaryColumn.selectColumns)[number]>
>;
export const jobQueuedAgoColumn = {
  name: "queued_ago",
  sourceColumn: "created_at" satisfies keyof JobRecord,
} as const;
export type JobDisplay = Extract<
  UserColumnFormat,
  { type: "Mapped" }
>["params"]["values"][string];

export const auditActorJoinName = "prostgles_audit_actor";

export const auditTrailColumns = [
  "created_at",
  "operation",
  "table_name",
  "actor",
  "execution_context",
  "new_row",
] satisfies (keyof AuditTableRow)[];

export const auditTrailFilterColumns = [
  "schema_name",
  "table_name",
  "old_id",
  "new_id",
] as const satisfies readonly (keyof AuditTableRow)[];

export type AuditPaths = NonNullable<ConnectionTableOptions["auditPaths"]>;

export type ClientTableAuditConfig =
  | { error: string }
  | {
      tableName: string;
      idColumns: readonly string[];
      linked?: { paths: AuditPaths; rowJoinName: string };
    };

type ConnectionTableOptions = NonNullable<
  NonNullable<DBSSchema["connections"]["table_options"]>[string]
>;

export type TableOptions = RequiredKeepUndefined<
  Omit<ConnectionTableOptions, "columns" | "auditPaths"> & {
    columns?: Partial<
      Record<
        string,
        NonNullable<NonNullable<ConnectionTableOptions["columns"]>[string]> & {
          defaultRenderAs?: InternalColumnFormat;
        }
      >
    >;
    label: string;
    managedTableType?:
      | "files"
      | "file-versions"
      | "file-pages"
      | "file-annotations"
      | "alerts"
      | "alert-deliveries"
      | "audit"
      | "jobs";
  }
> & {
  audit?: ClientTableAuditConfig;
  defaultColumns?: string[];
};

export type ClientTableOptions = Omit<TableOptions, "columns"> & {
  columnConfigs?: Record<
    string,
    Omit<ColumnConfig, "name"> & { defaultRenderAs?: InternalColumnFormat }
  >;
};

export type InternalColumnFormat = {
  type: "Internal";
  fullWidth?: boolean;
  selectColumns?: readonly string[];
  params:
    | { component: "File"; dataKey: string }
    | {
        component: "FileAnnotation";
        tableName: string;
        dataKey: string;
      }
    | { component: "Alert"; field: AlertFieldName }
    | { component: "AlertRuleSummary" }
    | { component: "AuditExecutionName" }
    | { component: "JobProgress"; variant: JobProgressVariant }
    | { component: "JobTarget" }
    | ({ component: "ActionColumns"; dataKey: string } & ActionColumnsParams);
};

export const alertFieldNames = [
  "definition",
  "schedule",
  "user_filter",
  "channels",
] as const;
export type AlertFieldName = (typeof alertFieldNames)[number];
export const alertRulePreviewColumn = "rule_preview";

export const alertScheduleSchema = {
  type: { cron: "string", timezone: "string" },
} as const satisfies JSONB.FieldType;
export type AlertSchedule = JSONB.GetType<typeof alertScheduleSchema>;

export type ColumnOptions = RequiredKeepUndefined<
  Pick<
    NonNullable<
      NonNullable<
        NonNullable<
          NonNullable<DBSSchema["connections"]["table_options"]>[string]
        >["columns"]
      >[string]
    >,
    "icon" | "renderAs" | "style"
  >
> & {
  defaultRenderAs?: InternalColumnFormat;
};

export const DEFAULT_ANNOTATION_COLOR = "var(--light-blue)";

export const annotationsTableColumns = {
  id: `INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY`,
  file_id: `UUID NOT NULL`,
  file_version: "INTEGER CHECK (file_version >= 1)",
  name: `TEXT`,
  color: `TEXT NOT NULL DEFAULT '${DEFAULT_ANNOTATION_COLOR}'`,
  text: `TEXT NOT NULL DEFAULT ''`,
  page: "INTEGER NOT NULL DEFAULT 1 CHECK (page >= 1)",
  end_page: "INTEGER CHECK (end_page >= page)",
  start_text: "TEXT",
  end_text: "TEXT",
  text_selections: {
    defaultValue: "[]",
    jsonbSchema: {
      arrayOfType: {
        page: "integer",
        startText: "string",
        endText: "string",
        rects: {
          optional: true,
          arrayOfType: {
            x: "number",
            y: "number",
            width: "number",
            height: "number",
          },
        },
        bounds: {
          optional: true,
          arrayOfType: {
            x: "number",
            y: "number",
            width: "number",
            height: "number",
          },
        },
      },
    },
  },
} as const;

export const fileTableExtractionColumns = {
  columns: {
    docling_metadata: `JSONB`,
    text_extraction_job_id: `UUID`,
  },
} as const;

export const getFilePagesTableName = (fileTable: string) =>
  fileTable === "files" ? "file_pages" : `${fileTable}_pages`;

export const filePageColumns = {
  file_id: "UUID NOT NULL",
  file_version: "INTEGER NOT NULL DEFAULT 1 CHECK (file_version >= 1)",
  page_number: "INTEGER NOT NULL CHECK (page_number >= 1)",
  page_text: "TEXT NOT NULL",
  text_format: { enum: ["text", "markdown"], defaultValue: "text" },
  segments: {
    nullable: true,
    jsonbSchema: {
      arrayOfType: {
        start: "integer",
        end: "integer",
        bounds: {
          type: { x: "number", y: "number", width: "number", height: "number" },
        },
      },
    },
  },
  search_vector:
    "TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', page_text)) STORED",
} as const;
