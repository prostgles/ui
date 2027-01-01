import { resolveActionColumns } from "@common/resolveActionColumns";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { resolveActionFunction } from "@common/resolveActionFunction";
import {
  isDefined,
  type DBSchemaTable,
  type ServerFunctionHandler,
} from "prostgles-types";
import { getColumnActions } from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";

export const excludeFkeyActions = (
  columns: ColumnConfigWithInfo[],
  table: DBSchemaTable,
  methods: ServerFunctionHandler,
): ColumnConfigWithInfo[] => {
  const isDuplicate = getActionMatcher(
    columns
      .filter(
        (column) =>
          column.show &&
          column.info?.references?.length &&
          !column.nested &&
          !column.computedConfig,
      )
      .flatMap((column) => getColumnActions(column) ?? []),
    table,
    methods,
  );
  if (!isDuplicate) {
    return columns;
  }
  return columns.flatMap((column) => {
    const { format } = column;
    if (column.info || column.nested || column.computedConfig) return [column];
    if (format?.type === "Action")
      return isDuplicate(format.params) ? [] : [column];
    if (format?.type !== "ActionColumns") return [column];
    const resolvedActions = resolveActionColumns(
      format.params.actions,
      methods,
      table,
    );
    const actions = resolvedActions.filter((params) => !isDuplicate(params));
    if (actions.length === resolvedActions.length) return [column];
    return actions.length ?
        [{ ...column, format: { ...format, params: { actions } } }]
      : [];
  });
};

type ResolvedAction = ReturnType<typeof resolveActionColumns>[number];

/* Explicit columns can bind a method, a stored action or all controls of a job. */
export const getActionMatcher = (
  actions: Parameters<typeof resolveActionColumns>[0],
  table: DBSchemaTable,
  methods: ServerFunctionHandler,
) => {
  const getBindingKey = (binding: ResolvedAction) => {
    /* A stored action can change methods independently on each row. */
    if ("columnName" in binding) {
      return JSON.stringify({ columnName: binding.columnName });
    }
    const job = methods[binding.methodName]?.jobControl;
    if (job?.sourceRow?.table === table.name) {
      return JSON.stringify({ jobName: job.jobName });
    }
    const argName =
      binding.argName ??
      resolveActionFunction(methods, table, binding).action?.argName;
    return argName && JSON.stringify([binding.methodName, argName]);
  };
  const keys = new Set(
    resolveActionColumns(actions, methods, table)
      .map(getBindingKey)
      .filter(isDefined),
  );
  if (!keys.size) {
    return;
  }
  return (params: ResolvedAction) => {
    const key = getBindingKey(params);
    return key && keys.has(key);
  };
};
