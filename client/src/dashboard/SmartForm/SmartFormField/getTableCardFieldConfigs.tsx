import type { CardMode } from "@common/ColumnConfig/cardLayout";
import React from "react";
import type { Prgl } from "../../../App";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import type { FieldConfig } from "../../SmartCard/SmartCard";
import { getCardLayoutFieldConfigs } from "../../SmartCard/getCardLayoutFieldConfigs";
import { RenderColumn } from "../../W_Table/RenderColumn/RenderColumn";
import { getColumnsWithInfo } from "../../W_Table/tableUtils/getColumnsWithInfo";
import { getTableSelect } from "../../W_Table/tableUtils/getTableSelect";
import {
  MAX_NESTED_JOIN_DEPTH,
  type ColumnConfig,
} from "@common/ColumnConfig/ColumnConfig";
import { hasCardFieldLists } from "@common/ColumnConfig/cardLayout";
import { isEmptyColumnValue } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";
import { getColumnActions } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";

export const getTableCardFieldConfigs = async ({
  table: baseTable,
  card,
  tables,
  db,
  methods,
  columnConfig,
  cardMode = "summary",
  hideColumns,
  hideActions,
}: Pick<Prgl, "tables" | "db" | "methods"> & {
  table: DBSchemaTableWJoins;
  card?: DBSchemaTableWJoins["card"];
  columnConfig?: ColumnConfig[];
  cardMode?: CardMode;
  hideColumns?: string[];
  hideActions?: boolean;
}): Promise<FieldConfig[]> => {
  const table =
    card ? { ...baseTable, card: { ...baseTable.card, ...card } } : baseTable;
  const columns = getColumnsWithInfo(table.name, tables, columnConfig, {
    maxReferenceDepth: MAX_NESTED_JOIN_DEPTH,
    showAllColumns: cardMode !== "summary" || hasCardFieldLists(table.card),
  });
  const visibleColumns = columns.filter(
    (column) =>
      !(hideActions && getColumnActions(column)) &&
      !hideColumns?.some(
        (name) =>
          name === column.name ||
          name === column.nested?.fallbackColumn ||
          name === column.defaultConfig?.nested?.fallbackColumn,
      ),
  );
  const fields = getCardLayoutFieldConfigs(table, visibleColumns, cardMode);
  const displayedNames = new Set(fields.map(({ name }) => name));
  const { select, barchartVals } = await getTableSelect(
    { table_name: table.name, columns: columnConfig },
    tables,
    db,
    {},
    false,
    methods,
    {
      columns: columns.map((column) => ({
        ...column,
        show: displayedNames.has(column.name),
      })),
      joinDepth: 0,
    },
  );
  return [
    ...fields.map((field): FieldConfig => ({
      ...field,
      select: select[field.name],
      hideIf:
        cardMode === "summary" ?
          (_value, row) => isEmptyColumnValue(field.columnConfig, row)
        : undefined,
      render: (value, row) => (
        <RenderColumn
          column={field.columnConfig}
          row={row}
          table={table}
          tables={tables}
          barchartVals={barchartVals}
          maxCellChars={field.cardHeader?.isTitle ? Infinity : undefined}
          getValues={() => [value]}
        />
      ),
    })),
    ...Object.entries(select)
      .filter(([name]) => !displayedNames.has(name))
      .map(([name, select]) => ({ name, select, hide: true })),
  ];
};
