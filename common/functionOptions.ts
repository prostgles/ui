import {
  getKeys,
  type AnyObject,
  type ClientServerFunction,
  type JSONB,
  type ParsedJoinPath,
  type ServerFunctionHandler,
} from "prostgles-types";
import {
  actionColumnParamsSchema,
  type ActionButtonState,
  type ActionColumnsParams,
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
  action: {
    optional: true,
    type: {
      runImmediately: actionColumnParamsSchema.runImmediately,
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
/* Keep output as a discriminant even when a display is declared separately. */
export type FunctionOptions<Output extends FunctionOutput = FunctionOutput> =
  JSONB.GetObjectType<typeof connectionFunctionOptionsSchema> &
    (Output extends keyof OutputFields ? { output: Output }
    : { output?: never });
export type FunctionResult<Output extends FunctionOutput> =
  [Output] extends [undefined] ? unknown
  : Pick<OutputFields, NonNullable<Output>>;

/** Includes workflow metadata resolved for the published job control. */
export type PublishedFunctionOptions = FunctionOptions & {
  workflowKey?: string;
  jobTableAction?: { target?: ParsedJoinPath };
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

export const getStandaloneFunctions = (methods: ServerFunctionHandler) =>
  Object.entries(methods).filter(
    ([, method]) => !getFunctionOptions(method)?.jobTableAction,
  );

export const isJobTableAction = (
  action: ActionColumnsParams["actions"][number],
  methods: ServerFunctionHandler,
) =>
  "methodName" in action &&
  !!getFunctionOptions(methods[action.methodName])?.jobTableAction;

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
