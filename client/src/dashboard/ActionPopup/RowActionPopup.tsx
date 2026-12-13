import type { DBSchemaTable, AnyObject } from "prostgles-types";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";
import { getActionButtonState } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getActionButtonState";
import { getFormatColumnSelect } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { getTableRowIdentityColumns } from "../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { ActionPopup } from "./ActionPopup";

export const RowActionPopup = ({
  state,
  table,
  anchorXY,
  onClose,
}: RowActionPopupProps) => {
  const { db, methods, tables } = usePrgl();
  const tableInfo = tables.find(({ name }) => name === table.name);
  const identityColumns =
    tableInfo ?
      getTableRowIdentityColumns(
        tableInfo,
        tableInfo.columns.map(({ name }) => ({
          name,
          show: state.row?.[name] != null,
        })),
      )
    : [];
  const filter = Object.fromEntries(
    identityColumns.map(({ name }) => [name, state.row?.[name]]),
  );
  const { data, error } = useSubscribeOrFind(
    db[table.name],
    filter,
    {
      select:
        tableInfo ?
          getFormatColumnSelect({
            column: {
              name: state.stateKey,
              format: { type: "Action", params: state.params },
            },
            table: tableInfo,
            tables,
            methods,
          })
        : {},
      limit: 1,
    },
    { skip: !identityColumns.length },
  );
  const [selectedQueryRow] = data ?? [];
  const queryRow = selectedQueryRow ?? state.queryRow;
  const row = (queryRow[state.stateKey] as AnyObject | undefined) ?? state.row;
  const currentState = getActionButtonState({
    ...state,
    methods,
    table,
    row,
    queryRow,
  });
  if (!state.method) return null;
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
            argName: state.action.argName,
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
  state: NonNullable<ReturnType<typeof getActionButtonState>>;
  table: DBSchemaTable;
  anchorXY: { x: number; y: number };
  onClose: VoidFunction;
};
