import type { CardMode } from "@common/ColumnConfig/cardLayout";
import React from "react";
import type { Prgl } from "../../../App";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import type { FieldConfig } from "../../SmartCard/SmartCard";
import { getTableCardColumns } from "../../SmartCard/getTableCardColumns";
import { RenderColumn } from "../../W_Table/RenderColumn/RenderColumn";
import { getColumnsWithInfo } from "../../W_Table/tableUtils/getColumnsWithInfo";
import { getTableSelect } from "../../W_Table/tableUtils/getTableSelect";
import {
  MAX_NESTED_JOIN_DEPTH,
  type ColumnConfig,
} from "@common/ColumnConfig/ColumnConfig";
import { hasCardFieldLists } from "@common/ColumnConfig/cardLayout";
import { isEmptyColumnValue } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";

export const getTableCardFieldConfigs = async ({
  table: baseTable,
  card,
  tables,
  db,
  methods,
  columnConfig,
  cardMode = "summary",
  hideColumns,
}: Pick<Prgl, "tables" | "db" | "methods"> & {
  table: DBSchemaTableWJoins;
  card?: DBSchemaTableWJoins["card"];
  columnConfig?: ColumnConfig[];
  cardMode?: CardMode;
  hideColumns?: string[];
}): Promise<FieldConfig[]> => {
  const table =
    card ? { ...baseTable, card: { ...baseTable.card, ...card } } : baseTable;
  const columns = getColumnsWithInfo(table.name, tables, columnConfig, {
    maxReferenceDepth: MAX_NESTED_JOIN_DEPTH,
    showAllColumns: cardMode !== "summary" || hasCardFieldLists(table.card),
  });
  const visibleColumns = columns.filter(
    (column) =>
      !hideColumns?.some(
        (name) =>
          name === column.name ||
          name === column.nested?.fallbackColumn ||
          name === column.defaultConfig?.nested?.fallbackColumn,
      ),
  );
  const {
    avatarColumn,
    headerColumn,
    headerColumns,
    bodyColumns,
    headerActionColumns,
  } = getTableCardColumns(table, visibleColumns, cardMode);
  const displayedColumns = [
    ...[...headerColumns, ...headerActionColumns].map((column) => ({
      column,
      hideLabel: true,
      style: {},
      cardSection: undefined,
    })),
    ...bodyColumns,
  ];
  const displayedNames = new Set(
    displayedColumns.map(({ column }) => column.name),
  );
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
    ...displayedColumns.map(({ column: config, ...field }): FieldConfig => ({
      name: config.name,
      columnConfig: config,
      select: select[config.name],
      hideIf:
        cardMode === "summary" ?
          (_value, row) => isEmptyColumnValue(config, row)
        : undefined,
      label: field.hideLabel ? "" : config.label,
      cardSection: field.cardSection,
      cardHeaderActionOnly: headerActionColumns.includes(config),
      cardHeader:
        headerColumns.includes(config) ?
          {
            column: config,
            isAvatar: config === avatarColumn,
            isTitle: config === headerColumn,
          }
        : undefined,
      style: field.style,
      render: (value, row) => (
        <RenderColumn
          column={config}
          row={row}
          table={table}
          tables={tables}
          barchartVals={barchartVals}
          maxCellChars={config === headerColumn ? Infinity : undefined}
          getValues={() => [value]}
        />
      ),
    })),
    ...Object.entries(select)
      .filter(([name]) => !displayedNames.has(name))
      .map(([name, select]) => ({ name, select, hide: true })),
  ];
};
