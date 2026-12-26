import type {
  AnyObject,
  ClientServerFunction,
  DBSchemaTable,
  JobControlBinding,
  JobControlOperation,
  JobRecord,
  JSONB,
} from "prostgles-types";
import {
  getFunctionInputVariants,
  getJobControlInputOperations,
  getKeys,
  omitKeys,
} from "prostgles-types";
import type { ActionButtonState } from "./actionColumn";
import type { FunctionOptions } from "./functionOptions";

/** Optional output.summary shown on a successful job. */
export const jobSummarySchema = {
  title: "string",
  description: { type: "string", nullable: true },
} as const satisfies JSONB.ObjectType["type"];

export type JobSummary = JSONB.GetObjectType<typeof jobSummarySchema>;

export const jobActionSchema = {
  runningText: { type: "string", optional: true },
  succeededText: { type: "string", optional: true },
  retryText: { type: "string", optional: true },
} as const;

type JobLabels = JSONB.GetObjectType<typeof jobActionSchema>;
type JobAction = JobLabels & JobControlBinding;

export const getJobControlLabel = (
  operation: JobControlOperation,
  labels: JobLabels | undefined,
  confirmationText?: string,
) => {
  if (operation === "cancel") {
    return labels?.runningText ?? "Cancel";
  }
  if (operation === "rerun") {
    return labels?.succeededText ?? confirmationText ?? "Rerun";
  }
  return labels?.retryText ?? "Retry";
};

export type JobActionRow = Pick<JobRecord, "status"> &
  Partial<Pick<JobRecord, "cancel_requested" | "warnings">>;

export type JobActionValue = ActionButtonState & {
  isRetry?: true;
  warningCount?: number;
};

export const jobDetailsUnavailable = "Job details unavailable";

export const getJobStatusSelect = (
  table: DBSchemaTable | undefined,
  additionalColumns: readonly (keyof JobRecord)[] = [],
) => {
  const columns: Partial<Record<keyof JobRecord, 1>> = {};
  for (const key of [
    "status",
    "cancel_requested",
    ...additionalColumns,
  ] as const satisfies (keyof JobRecord)[]) {
    if (table?.columns.some(({ name, select }) => name === key && select)) {
      columns[key] = 1;
    }
  }
  return columns.status ? columns : undefined;
};

export const getJobActionValue = (
  options: JobAction | undefined,
  { row, queryRow }: { row: AnyObject | undefined; queryRow: AnyObject },
  operation?: JobControlOperation,
  confirmationText?: string,
): JobActionValue => {
  if (!options?.triggerRowArgName) {
    return {};
  }
  const job: JobActionRow | undefined =
    queryRow[getJobActionValueKey(options)]?.[0];
  /* Only a null job ID confirms that the row has no run. */
  if (!job && row?.[options.rowJobIdColumn] !== null) {
    return { disabledInfo: jobDetailsUnavailable };
  }
  return getJobRunActionValue(options, job, operation, confirmationText);
};

export const getJobRunActionValue = (
  options: JobAction | undefined,
  job: JobActionRow | undefined,
  operation: JobControlOperation | undefined = getSingleJobOperation(options),
  confirmationText?: string,
): JobActionValue => {
  if (!options) return {};

  const allowedStatuses =
    operation ?
      (options.operations[operation] ?? [])
    : Object.values(options.operations).flat();
  const disabledInfo =
    !job ? "Job has not started"
    : allowedStatuses.includes(job.status) ? undefined
    : `Job control is not allowed while the job is ${job.status}`;

  if (operation === "cancel" || operation === "rerun") {
    return {
      text: getJobControlLabel(operation, options, confirmationText),
      isLoading:
        operation === "cancel" &&
        !!job?.cancel_requested &&
        (job.status === "pending" || job.status === "running"),
      disabledInfo,
    };
  }
  if (!job)
    return {
      text: confirmationText || "Start",
      isLoading: false,
      ...(!options.operations.startOrRetry && { disabledInfo }),
    };
  const warningCount = job.warnings?.length;
  if (job.status === "pending" || job.status === "running") {
    return {
      text:
        options.runningText ??
        (job.status === "pending" ? "Queued" : "Running"),
      color: warningCount ? "warn" : undefined,
      warningCount,
      isLoading: true,
      disabledInfo,
    };
  }
  if (job.status === "succeeded") {
    return {
      text: options.succeededText ?? "Complete",
      color: warningCount ? "warn" : "green",
      warningCount,
      cardPlacement: "header",
      isLoading: false,
      disabledInfo,
    };
  }
  return {
    isRetry: true,
    text: getJobControlLabel("startOrRetry", options),
    color: "warn",
    isLoading: false,
    disabledInfo,
  };
};

export const getJobControlMethods = (
  method: ClientServerFunction,
): ClientServerFunction[] => {
  const job = method.jobControl;
  if (!job || !method.input) return [method];
  const variants = getFunctionInputVariants(method.input);
  if (!variants.some(getJobControlInputOperations)) return [method];
  const { operations } = job;
  const options = method.function_options as FunctionOptions | undefined;
  return getKeys(operations).flatMap((operation) => {
    const allowedStatuses = operations[operation];
    const fields = variants.find((fields) =>
      getJobControlInputOperations(fields)?.includes(operation),
    );
    if (!allowedStatuses || !fields) return [];
    return [
      {
        ...method,
        ...(operation !== "startOrRetry" &&
          options?.action?.job && {
            function_options: {
              ...options,
              action: { ...options.action, job: undefined },
            },
          }),
        input: omitKeys(fields, ["operation"]),
        jobControl: {
          ...job,
          operations: { [operation]: allowedStatuses },
        },
        run: (args?: Record<string, unknown>) =>
          method.run({ ...args, operation }),
      },
    ];
  });
};

export const getJobTableActionName = ({
  methodName,
  operation,
}: {
  methodName: string;
  operation: JobControlOperation;
}) => `${methodName}_${operation}_byJobId`;

export const getSingleJobOperation = (job: JobControlBinding | undefined) => {
  if (!job) return;
  const [operation, secondOperation] = getKeys(job.operations);
  return secondOperation ? undefined : operation;
};

/* Every control for the same job link shares one lookup, across action columns. */
export const getJobActionValueKey = ({
  jobsTableName,
  rowJobIdColumn,
}: JobControlBinding) =>
  `__job_${JSON.stringify([jobsTableName, rowJobIdColumn])}`;
