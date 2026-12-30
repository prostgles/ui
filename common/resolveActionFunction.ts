import {
  getFunctionInputVariants,
  getRowActions,
  type RowActionMethod,
  type ValidatedColumnInfo,
} from "prostgles-types";
import type { ActionColumnParams, ActionExecutionOption } from "./actionColumn";
import type { FunctionOptions } from "./functionOptions";

/** Resolve the sole matching lookup and explain invalid action bindings. */
export const resolveActionFunction = <Method extends RowActionMethod>(
  methods: Record<string, Method>,
  table: Parameters<typeof getRowActions>[1],
  params: Partial<ActionColumnParams>,
) => {
  const { methodName, argName } = params;
  const method = methodName ? methods[methodName] : undefined;
  const matches =
    methodName && method ?
      getRowActions({ [methodName]: method }, table).filter(
        (action) => !argName || action.argName === argName,
      )
    : [];
  const action = matches.length === 1 ? matches[0] : undefined;
  const hasAdditionalInputs = getFunctionInputVariants(
    method?.inputSchema ?? {},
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
    : getActionExecutionError(method, params);
  return { method, action, error, hasAdditionalInputs };
};

export const getActionExecutionError = (
  { jobControl }: RowActionMethod,
  {
    runImmediately,
    mustConfirm,
  }: Pick<ActionColumnParams, ActionExecutionOption>,
) =>
  jobControl && runImmediately !== undefined ?
    `Job control for "${jobControl.jobName}" cannot use runImmediately. Use mustConfirm to request confirmation.`
  : !jobControl && mustConfirm !== undefined ?
    "Only job controls can use mustConfirm. Use runImmediately for regular actions."
  : undefined;

/* Resolve against the full schema at startup and the readable schema in the UI. */
export const resolveRelatedAction = <
  Table extends {
    name: string;
    columns: Pick<ValidatedColumnInfo, "name" | "references" | "select">[];
  },
>(
  tables: Table[],
  methods: Parameters<typeof getRowActions>[0],
  methodName: string,
  { table, via }: NonNullable<FunctionOptions["showOnRelatedRows"]>[number],
) => {
  const source = tables.find((candidate) => candidate.name === table);
  const matches = source?.columns.flatMap((column) => {
    if (!column.select || (via && column.name !== via)) {
      return [];
    }
    return (column.references ?? []).flatMap((reference) => {
      const target = tables.find(({ name }) => name === reference.ftable);
      if (
        !target ||
        !reference.cols.every((name) =>
          source.columns.some((field) => field.name === name && field.select),
        )
      ) {
        return [];
      }
      const { method, action } = resolveActionFunction(methods, target, {
        methodName,
      });
      /* A job's generated jobId lookup is for controlling an existing run. */
      if (
        !action ||
        (method?.jobControl && action.lookup.type !== "RowLookup")
      ) {
        return [];
      }
      return [{ column, reference, target, action }];
    });
  });
  return matches?.length === 1 ? matches[0] : undefined;
};
