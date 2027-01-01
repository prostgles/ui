import {
  getPrimaryKeyFilter,
  type AnyObject,
  type DBSchemaTable,
} from "prostgles-types";
import ErrorComponent from "@components/ErrorComponent";
import { MarkdownWithPlugins } from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import Popup from "@components/Popup/Popup";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";
import { SavedAgenticWorkflowsAndContainers } from "../DashboardMenu/SavedAgenticWorkflowsAndContainers";
import { getActionButtonState } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getActionButtonState";
import { getStoredAction } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getColumnActionStates";
import { getFormatColumnSelect } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { ActionPopup } from "./ActionPopup";

export const RowActionPopup = ({
  table,
  onClose,
  ...popup
}: RowActionPopupProps) => {
  const { db, methods, tables } = usePrgl();
  const tableInfo = tables.find(({ name }) => name === table.name);
  const sourceRow = popup.type === "details" ? popup.row : popup.state.row;
  const filter =
    getPrimaryKeyFilter(sourceRow, table.columns) ??
    (tableInfo && sourceRow ?
      Object.fromEntries(
        getTableRowIdentityColumns(tableInfo, undefined, sourceRow).map(
          ({ name }) => [name, sourceRow[name]],
        ),
      )
    : {});
  const { data, error } = useSubscribeOrFind(
    db[table.name],
    filter,
    {
      select:
        popup.type === "details" ? { [popup.columnName]: 1 }
        : tableInfo ?
          getFormatColumnSelect({
            column: {
              name: popup.state.stateKey,
              format: { type: "Action", params: popup.state.params },
            },
            table: tableInfo,
            tables,
            methods,
          })
        : {},
      limit: 1,
    },
    { skip: !Object.keys(filter).length },
  );
  const [selectedQueryRow] = data ?? [];
  if (popup.type === "details") {
    const { columnName, row } = popup;
    const details = getStoredAction(columnName, selectedQueryRow ?? row, table)
      ?.stored.details;
    return (
      <Popup title="Action details" onClose={onClose}>
        <ErrorComponent error={error} />
        {details && <MarkdownWithPlugins content={details} />}
        <SavedAgenticWorkflowsAndContainers
          filter={{ table, row }}
          onOpenChat={onClose}
        />
      </Popup>
    );
  }
  const { state, anchorXY } = popup;
  if (!state.method) {
    return null;
  }
  const queryRow = selectedQueryRow ?? state.queryRow;
  const row = (queryRow[state.stateKey] as AnyObject | undefined) ?? state.row;
  const currentState = getActionButtonState({
    ...state,
    methods,
    table,
    row,
    queryRow,
  });
  return (
    <ActionPopup
      anchorXY={anchorXY}
      title={
        state.method.jobControl ?
          state.actionName
        : (currentState?.text ?? state.text)
      }
      disabledInfo={
        data && !selectedQueryRow ? "Record is no longer available"
        : currentState?.matchesLookup ?
          currentState.disabledInfo
        : "Action is no longer available for this row"
      }
      details={state.stored?.details}
      method={state.method}
      record={
        state.action && row ?
          {
            row,
            queryRow,
            table,
            action: state.action,
            buttonStyle: (currentState ?? state).popupButton,
          }
        : undefined
      }
      error={error}
      onClose={onClose}
    />
  );
};

export type RowActionPopupProps = {
  table: DBSchemaTable;
  onClose: VoidFunction;
} & (
  | {
      type: "run";
      state: NonNullable<ReturnType<typeof getActionButtonState>>;
      anchorXY: { x: number; y: number };
    }
  | { type: "details"; columnName: string; row: AnyObject }
);
