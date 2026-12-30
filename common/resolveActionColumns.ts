import { getRowActions, type ClientServerFunction } from "prostgles-types";
import type { ActionColumnParams, ActionColumnsParams } from "./actionColumn";

export const resolveActionColumns = (
  actions: ActionColumnsParams["actions"],
  methods: Record<
    string,
    Pick<ClientServerFunction, "inputSchema" | "jobControl">
  >,
  table: Parameters<typeof getRowActions>[1],
): ({ columnName: string } | ActionColumnParams)[] =>
  actions.flatMap((action) => {
    if (!("methodsForJobColumn" in action)) {
      return [action];
    }
    return getRowActions(methods, table)
      .filter(({ methodName }) => {
        const sourceRow = methods[methodName]?.jobControl?.sourceRow;
        return (
          sourceRow?.table === table.name &&
          sourceRow.jobIdColumn === action.methodsForJobColumn
        );
      })
      .map(({ methodName, argName }) => ({ methodName, argName }));
  });
