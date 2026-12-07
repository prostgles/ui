import {
  getActionFunctions,
  type AnyObject,
  type ClientServerFunction,
  type DBSchemaTable,
  type JSONB,
} from "prostgles-types";
import {
  actionColumnParamsSchema,
  getActionCaseSelect,
  type ActionButtonState,
} from "./actionColumn";
import {
  getJobActionSelect,
  getJobActionValue,
  jobActionSchema,
} from "./jobAction";

export const functionOptionsSchema = {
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
  outputTable: { type: "string", optional: true },
  renderOutputAsMarkdown: {
    type: "boolean",
    optional: true,
    description: "Render string results as Markdown",
  },
} as const;

export const functionOptionsJsonbSchema = {
  record: { partial: true, values: { type: functionOptionsSchema } },
} as const;

export type FunctionOptions = JSONB.GetObjectType<typeof functionOptionsSchema>;
/** Includes workflow metadata resolved for the published job control. */
export type PublishedFunctionOptions = FunctionOptions & {
  workflowName?: string;
};
export type FunctionOptionsMap = Partial<Record<string, FunctionOptions>>;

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
    action: { ...action, job: binding && { ...job, ...binding } },
  };
};

export const getFunctionLabel = (method: ClientServerFunction | undefined) => {
  const options = getFunctionOptions(method);
  const buttonText = options?.action.defaultValue?.text?.trim();
  if (method?.jobControl && buttonText) return buttonText;
  return options?.title?.trim() || buttonText || undefined;
};

export const getFunctionActionValueKey = (key: string) =>
  `${key}__function_state`;

export const getFunctionActionSelect = (
  method: ClientServerFunction | undefined,
  key: string,
  tables: DBSchemaTable[],
  allowJoins: boolean,
): AnyObject => {
  const action = getFunctionOptions(method)?.action;
  const expression = getActionCaseSelect(
    action?.job ? { ...action, defaultValue: {} } : (action ?? {}),
  );
  return {
    ...(allowJoins && getJobActionSelect(action?.job, tables)),
    ...(expression ? { [getFunctionActionValueKey(key)]: expression } : {}),
  };
};

export const getTableFunctionActionSelect = (
  methods: Record<string, ClientServerFunction>,
  table: Parameters<typeof getActionFunctions>[1],
  tables: DBSchemaTable[],
  allowJoins = true,
): AnyObject =>
  Object.assign(
    {},
    ...getActionFunctions(methods, table).map(({ methodName }) =>
      getFunctionActionSelect(
        methods[methodName],
        methodName,
        tables,
        allowJoins,
      ),
    ),
  );

export const getFunctionActionValue = (
  method: ClientServerFunction | undefined,
  row: AnyObject,
  key: string,
  overrides: ActionButtonState = {},
  includeJobState = true,
): ActionButtonState => {
  const state = row[getFunctionActionValueKey(key)] as string | undefined;
  const action = getFunctionOptions(method)?.action;
  const values = {
    ...action?.defaultValue,
    // Conditional states must not inherit a disabled or loading default.
    ...(state && !action?.job ?
      { disabledInfo: undefined, isLoading: undefined }
    : {}),
    ...(state ? (JSON.parse(state) as ActionButtonState) : {}),
    ...overrides,
  };
  const jobValue = getJobActionValue(
    includeJobState ? action?.job : undefined,
    row,
  );
  return {
    ...values,
    ...jobValue,
    disabledInfo: jobValue.disabledInfo || values.disabledInfo,
  };
};
