import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { useFetch } from "prostgles-client";
import { find, getKeys, isDefined, isObject, pickKeys } from "prostgles-types";
import { useCallback } from "react";
import type { DBSchemaTableWJoins } from "src/dashboard/Dashboard/dashboardUtils";
import { getCardSubHeaderNames } from "src/dashboard/SmartCard/getTableCardColumns";
import { getTableRowIdentityColumns } from "src/dashboard/W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import type { ProstglesMCPToolsProps } from "../ProstglesToolUseMessage";

type UpdatePage = {
  updateInput: ProstglesMCPToolsProps["toolUseContent"]["input"];
  rows: Record<string, unknown>[];
};

export const useUpdatedRows = ({
  table,
  ...page
}: UpdatePage & { table: DBSchemaTableWJoins | undefined }) => {
  const { db } = usePrgl();
  const findRows = table && db[table.name]?.find;
  const lookup = useCallback(
    async ({ updateInput, rows }: UpdatePage) => {
      const { returning, data } = updateInput ?? {};
      if (!table || !findRows) {
        return;
      }
      const keys = rows.map((row) => getReturnedKey(table, row, returning));
      const filters = keys.filter(isDefined);
      if (!filters.length) {
        return;
      }
      const fields = new Set([
        table.card?.headerColumn,
        ...getCardSubHeaderNames(table.card),
        ...rows.flatMap(getKeys),
        ...(isObject(data) ? getKeys(data) : []),
      ]);
      const select = table.columns
        .filter((column) => column.select && fields.has(column.name))
        .map(({ name }) => name);
      const currentRows = await findRows(
        { $or: filters },
        { select, limit: filters.length },
      );
      /* Keep the recorded order and leave missing records at their original values. */
      return keys.map((key) => key && find(currentRows, key));
    },
    [findRows, table],
  );
  const skip = !page.updateInput?.returning || !page.rows.length;
  const result = useFetch(lookup, skip ? [] : [page], { skip });
  return { ...result, isLoading: !skip && result.isLoading };
};

const getReturnedKey = (
  table: DBSchemaTableWJoins,
  row: Record<string, unknown>,
  returning: unknown,
) => {
  /* Only literal column values can identify records. Ignore computed aliases. */
  const directColumns = getKeys(row).filter((name) => {
    const selection: unknown =
      isObject(returning) ? returning[name] : undefined;
    return (
      typeof row[name] !== "object" &&
      (selection === undefined || selection === 1 || selection === true)
    );
  });
  const keyNames = getTableRowIdentityColumns(
    table,
    undefined,
    pickKeys(row, directColumns),
  ).map(({ name }) => name);
  if (
    !keyNames.length ||
    !keyNames.every((name) => directColumns.includes(name))
  ) {
    return;
  }
  return pickKeys(row, keyNames);
};
