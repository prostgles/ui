import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type {
  AnyObject,
  DBSchemaTable,
  ServerFunctionHandler,
} from "prostgles-types";
import React, { createContext, useContext } from "react";
import { ActionButton } from "./ActionButton";
import {
  getColumnActionStates,
  type ActionColumnProps,
} from "./getColumnActionStates";

export const CardActionColumnsContext = createContext<
  ReturnType<typeof getCardActionColumns> | undefined
>(undefined);

export const ActionColumns = (props: ActionColumnProps) => {
  const { methods } = usePrgl();
  const card = useContext(CardActionColumnsContext);
  if (card?.row === props.row) {
    const body = card.bodyByColumn.get(props.column.name);
    if (body !== undefined) return body;
  }
  const actions = getColumnActionStates(props, methods);
  if (!actions) return;
  return renderActionGroup(
    actions.map(({ key, state }) => (
      <ActionButton key={key} state={state} table={props.table} />
    )),
  );
};

export const getCardActionColumns = (
  columns: ActionColumnProps["column"][],
  row: AnyObject,
  table: DBSchemaTable,
  methods: ServerFunctionHandler,
) => {
  const headerButtons = new Map<string, React.ReactElement>();
  const bodyByColumn = new Map<string, React.ReactElement | null>();
  for (const column of columns) {
    if (column.nested) continue;
    const actions = getColumnActionStates({ column, row, table }, methods);
    if (!actions) continue;

    const bodyButtons: React.ReactElement[] = [];
    for (const { key, state, headerKey } of actions) {
      const placement = state.values.cardPlacement ?? state.defaultJobPlacement;
      const inHeader = state.matchesLookup && placement === "header";
      const button = (
        <ActionButton
          key={key}
          state={state}
          table={table}
          compactJob={inHeader && !state.values.cardPlacement}
        />
      );
      if (!inHeader) {
        bodyButtons.push(button);
      } else if (state.stored || !headerButtons.has(headerKey)) {
        headerButtons.set(headerKey, button);
      }
    }
    bodyByColumn.set(
      column.name,
      bodyButtons.length ? renderActionGroup(bodyButtons) : null,
    );
  }
  return { row, headerButtons: [...headerButtons.values()], bodyByColumn };
};

const renderActionGroup = (buttons: React.ReactElement[]) => (
  <div
    className="flex-row-wrap ai-center gap-1"
    role="group"
    aria-label="Actions"
  >
    {buttons}
  </div>
);
