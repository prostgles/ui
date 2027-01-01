import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import type { ActionColumnParams } from "@common/actionColumn";
import type { ActionColumnValue } from "@common/createActionColumn";
import { resolveActionColumns } from "@common/resolveActionColumns";
import {
  isEmpty,
  omitKeys,
  type AnyObject,
  type DBSchemaTable,
  type ServerFunctionHandler,
} from "prostgles-types";
import { getActionButtonState } from "./getActionButtonState";
import { getActionColumnConfig } from "./getFormatColumnSelect";

export type ActionColumnProps = {
  column: Pick<ColumnConfigWithInfo, "name" | "format" | "info" | "nested">;
  row: AnyObject;
  table: DBSchemaTable;
};

export const getColumnActionStates = (
  { column, row, table }: ActionColumnProps,
  methods: ServerFunctionHandler,
) => {
  const config = getActionColumnConfig(column);
  if (!config) return;
  const { params, dataKey } = config;
  const sourceRow = row[dataKey] as AnyObject | undefined;
  const actions = resolveActionColumns(
    "actions" in params ? params.actions : [params],
    methods,
    table,
  );
  const buttons = actions.flatMap((action, index) => {
    const key = `${dataKey}_${index}`;
    const binding =
      "columnName" in action ?
        getStoredAction(action.columnName, sourceRow, table)
      : {
          params: action,
          stateKey: "actions" in params ? key : dataKey,
          variantKey: hasActionOverrides(action) ? `action:${key}` : undefined,
        };
    if (!binding) return [];
    const state = getActionButtonState({
      ...binding,
      row: sourceRow,
      queryRow: row,
      table,
      methods,
    });
    if (!state) return [];
    const headerKey =
      binding.variantKey ??
      JSON.stringify([
        state.params.methodName,
        state.action?.argName ?? state.params.argName,
      ]);
    return [{ key, state, headerKey }];
  });

  const functionButtons = buttons.filter(({ state }) => !state.stored);
  const fallback =
    functionButtons.some(({ state }) => !state.buttonDisabledInfo) ? undefined
    : functionButtons[0];
  return buttons.filter((button) => {
    const { state } = button;
    if (
      state.method?.jobControl &&
      buttons.find((other) => other.state.method === state.method) !== button
    )
      return false;
    return state.stored || !state.buttonDisabledInfo || button === fallback;
  });
};

export const getStoredAction = (
  columnName: string,
  row: AnyObject | undefined,
  table: DBSchemaTable,
) => {
  const column = table.columns.find(
    ({ name, select }) => name === columnName && select,
  );
  const value = row?.[columnName] as ActionColumnValue | null | undefined;
  if (!column || !value) return;
  const defaults = column.jsonbSchema?.defaultValue as
    ActionColumnValue | undefined;
  const methodName = value.methodName ?? defaults?.methodName ?? "";
  return {
    params: {
      methodName,
      argName: value.argName,
      defaultValue: value,
    } satisfies ActionColumnParams,
    stateKey: methodName,
    stored: { columnName, details: value.details },
    variantKey: hasActionOverrides(value) ? `column:${columnName}` : undefined,
  };
};

/* A bare method reference inherits all of its behavior from the function. */
const hasActionOverrides = (binding: ActionColumnParams | ActionColumnValue) =>
  !isEmpty(omitKeys(binding, ["methodName", "argName"]));
