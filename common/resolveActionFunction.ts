import {
  getActionFunctions,
  getCommonFunctionInputFields,
  getFunctionInputVariants,
  pickKeys,
  type AnyObject,
  type ClientServerFunction,
  type DBSchemaTable,
} from "prostgles-types";

/** Resolve the sole matching lookup and explain invalid action bindings. */
export const resolveActionFunction = <
  Method extends Pick<ClientServerFunction, "input">,
>(
  methods: Record<string, Method>,
  table: Parameters<typeof getActionFunctions>[1],
  { methodName, argName }: { methodName?: string; argName?: string },
) => {
  const method = methodName ? methods[methodName] : undefined;
  const matches =
    methodName && method ?
      getActionFunctions({ [methodName]: method }, table).filter(
        (action) => !argName || action.argName === argName,
      )
    : [];
  const action = matches.length === 1 ? matches[0] : undefined;
  const hasAdditionalInputs = getFunctionInputVariants(
    method?.input ?? {},
  ).some((fields) =>
    Object.keys(fields).some((name) => name !== action?.argName),
  );
  const error =
    !methodName ? "No action available"
    : !method ? `Action function "${methodName}" is not available`
    : !matches.length ?
      `Action function "${methodName}" needs a RowLookup or ValueLookup for "${table.name}"${argName ? ` named "${argName}"` : ""}`
    : !action ?
      `Action function "${methodName}" has multiple lookups for "${table.name}"; specify argName`
    : undefined;
  return { method, action, error, hasAdditionalInputs };
};

export const getActionFunctionArgs = (
  method: Pick<ClientServerFunction, "input" | "jobControl">,
  argName: string,
  row: AnyObject,
  table: Pick<DBSchemaTable, "columns">,
) => {
  const input = getCommonFunctionInputFields(method.input ?? {})[argName];
  if (typeof input !== "string" && input?.type === "ValueLookup") {
    return { [argName]: row[input.column] };
  }
  /* Job controls reload the target by primary key. Other fields may be stale. */
  const columns =
    method.jobControl?.triggerRowArgName === argName ?
      table.columns.filter((column) => column.is_pkey)
    : table.columns;
  return { [argName]: getRowLookupValue(row, columns) };
};

export const getRowLookupValue = (
  row: AnyObject,
  columns: DBSchemaTable["columns"],
) =>
  pickKeys(
    row,
    columns
      .filter(
        ({ name, select, filter }) =>
          select && filter && isLookupPrimitive(row[name]),
      )
      .map(({ name }) => name),
  );

export const isLookupPrimitive = (value: unknown) =>
  value == null || ["string", "number", "boolean"].includes(typeof value);
