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

type JobAction = JSONB.GetObjectType<typeof jobActionSchema> &
  JobControlBinding;
export type JobActionRow = Pick<JobRecord, "status"> &
  Partial<Pick<JobRecord, "cancel_requested">>;

export type JobActionValue = ActionButtonState & { isRetry?: true };

export const getJobActionSelect = (
  job: JobAction | undefined,
  tables: DBSchemaTable[],
): AnyObject =>
  job?.triggerRowArgName ?
    {
      [getJobActionValueKey(job)]: {
        $leftJoin: [
          {
            table: job.jobsTableName,
            on: [{ [job.rowJobIdColumn]: "id" }],
          },
        ],
        select: {
          ...getJobStatusSelect(
            tables.find(({ name }) => name === job.jobsTableName),
          ),
          progress_message: 1,
        },
      },
    }
  : {};

export const getJobStatusSelect = (table: DBSchemaTable | undefined) =>
  ({
    status: 1,
    ...(table?.columns.some(
      ({ name, select }) => name === "cancel_requested" && select,
    ) && {
      cancel_requested: 1 as const,
    }),
  }) as const;

export const getJobActionValue = (
  options: JobAction | undefined,
  row: AnyObject,
  operation?: JobControlOperation,
  confirmationText?: string,
): JobActionValue =>
  getJobRunActionValue(
    options,
    options?.triggerRowArgName ?
      row[getJobActionValueKey(options)]?.[0]
    : undefined,
    operation,
    confirmationText,
  );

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
      text:
        operation === "cancel" ?
          (options.runningText ?? "Cancel")
        : (options.succeededText ?? confirmationText ?? "Rerun"),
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
  if (job.status === "pending" || job.status === "running") {
    return {
      text:
        options.runningText ??
        (job.status === "pending" ? "Queued" : "Running"),
      isLoading: true,
      disabledInfo,
    };
  }
  if (job.status === "succeeded") {
    return {
      text: options.succeededText ?? "Complete",
      color: "green",
      cardPlacement: "header",
      isLoading: false,
      disabledInfo,
    };
  }
  return {
    isRetry: true,
    text: options.retryText ?? "Retry",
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

export const getSingleJobOperation = (job: JobControlBinding | undefined) => {
  if (!job) return;
  const [operation, secondOperation] = getKeys(job.operations);
  return secondOperation ? undefined : operation;
};

/* Every control for the same job link shares one lookup, across action columns. */
const getJobActionValueKey = ({
  jobsTableName,
  rowJobIdColumn,
}: JobControlBinding) =>
  `__job_${JSON.stringify([jobsTableName, rowJobIdColumn])}`;
