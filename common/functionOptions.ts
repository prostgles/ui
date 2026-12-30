import {
  getKeys,
  type AnyObject,
  type ClientServerFunction,
  type JSONB,
  type ServerFunctionHandler,
} from "prostgles-types";
import {
  actionColumnParamsSchema,
  actionExecutionSchema,
  type ActionButtonState,
  type ActionColumnsParams,
  type ActionExecutionOption,
} from "./actionColumn";
import { jobActionSchema } from "./jobAction";

export const functionOutputFields = {
  markdownContent: "string",
  jobId: { type: "string", nullable: true },
} as const satisfies JSONB.ObjectType["type"];

export const connectionFunctionOptionsSchema = {
  title: { type: "string", optional: true },
  showInTableHeader: {
    type: "string[]",
    optional: true,
    description: "Tables whose headers should show this function's button",
  },
  showOnRelatedRows: {
    arrayOfType: { table: "string", via: { type: "string", optional: true } },
    optional: true,
    description:
      "Show this action on referencing rows. Specify via when several foreign keys match.",
  },
  action: {
    optional: true,
    type: {
      ...actionExecutionSchema,
      conditions: actionColumnParamsSchema.conditions,
      defaultValue: actionColumnParamsSchema.defaultValue,
      /** Labels for a job control function; its binding and status policy are derived automatically. */
      job: { type: jobActionSchema, optional: true },
    },
  },
  defaultArgs: { record: { values: "any" }, optional: true },
  outputTable: {
    type: "string",
    optional: true,
    description:
      "Show a related table alongside the result in the function window",
  },
} as const;

export const functionOptionsSchema = {
  ...connectionFunctionOptionsSchema,
  output: {
    enum: getKeys(functionOutputFields),
    optional: true,
    description:
      "Show Markdown or live job details from the matching result field",
  },
} as const;

export const functionOptionsJsonbSchema = {
  record: { partial: true, values: { type: connectionFunctionOptionsSchema } },
} as const;

type OutputFields = JSONB.GetObjectType<typeof functionOutputFields>;
export type FunctionOutput = keyof OutputFields | undefined;
type ConnectionFunctionOptions = JSONB.GetObjectType<
  typeof connectionFunctionOptionsSchema
>;
/* Preserve a conditional output's undefined branch when distributing over keys. */
type DisplayOutput<
  Output extends FunctionOutput,
  Optional = Extract<Output, undefined>,
> =
  Output extends keyof OutputFields ? { output: Output | Optional }
  : { output?: never };

/* A separately declared display without a placement works with any schema. */
export type FunctionOptions<
  Output extends FunctionOutput = FunctionOutput,
  ExcludedOption extends ActionExecutionOption = never,
> = Omit<ConnectionFunctionOptions, "action"> & {
  action?: Omit<
    NonNullable<ConnectionFunctionOptions["action"]>,
    ExcludedOption
  >;
} & DisplayOutput<Output> &
  (
    | { showOnRelatedRows?: never }
    | Required<Pick<ConnectionFunctionOptions, "showOnRelatedRows">>
  );
export type FunctionResult<Output extends FunctionOutput> =
  [Output] extends [undefined] ? unknown
  : Pick<OutputFields, NonNullable<Output>>;

/** Includes workflow metadata resolved for the published job control. */
export type PublishedFunctionOptions = FunctionOptions & {
  workflowKey?: string;
};
export type FunctionOptionsMap = Partial<
  Record<string, FunctionOptions<undefined>>
>;

export const hasJobOutput = (options: FunctionOptions | undefined) =>
  options?.output === "jobId";

export const getFunctionOptions = (
  method: ClientServerFunction | undefined,
) => {
  if (!method) return;
  const options = method.function_options as
    PublishedFunctionOptions | undefined;
  const binding = method.jobControl;
  const { job, ...action } = options?.action ?? {};
  return {
    ...options,
    opensJob: !!binding || hasJobOutput(options),
    action: { ...action, job: binding && { ...job, ...binding } },
  };
};

export const isJobTableAction = (
  action: ActionColumnsParams["actions"][number],
  methods: ServerFunctionHandler,
  tableName: string,
) =>
  "methodName" in action &&
  methods[action.methodName]?.jobControl?.jobsTableName === tableName;

export const getFunctionLabel = (method: ClientServerFunction | undefined) => {
  const options = getFunctionOptions(method);
  const buttonText = options?.action.defaultValue?.text?.trim();
  if (method?.jobControl && buttonText) return buttonText;
  return options?.title?.trim() || buttonText || undefined;
};

export const getFunctionActionValueKey = (key: string) =>
  `${key}__function_state`;

export const getFunctionActionValue = (
  method: ClientServerFunction | undefined,
  row: AnyObject,
  key: string,
  overrides: ActionButtonState = {},
): ActionButtonState & { confirmationText: string | undefined } => {
  const state = row[getFunctionActionValueKey(key)] as string | undefined;
  const condition =
    state ? (JSON.parse(state) as ActionButtonState) : undefined;
  const action = getFunctionOptions(method)?.action;
  return {
    ...action?.defaultValue,
    /* Conditional states must not inherit a disabled or loading default. */
    ...(state && !action?.job ?
      { disabledInfo: undefined, isLoading: undefined }
    : {}),
    ...condition,
    ...overrides,
    confirmationText: condition?.text || undefined,
  };
};
