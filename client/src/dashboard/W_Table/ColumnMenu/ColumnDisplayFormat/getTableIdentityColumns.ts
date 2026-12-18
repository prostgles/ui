import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import type { AnyObject } from "prostgles-types";

export const getTableIdentityColumns = (
  table: DBSchemaTableWJoins,
  columnConfig?: ColumnConfig[],
) => getTableIdentityColumnGroups(table, columnConfig)[0] ?? [];

export const getTableIdentityColumnGroups = (
  table: DBSchemaTableWJoins,
  columnConfig?: ColumnConfig[],
  row?: AnyObject,
) => {
  const available = table.columns.filter((column) => {
    if (!column.select || !column.filter) return false;
    const config = columnConfig?.find(({ name }) => name === column.name);
    return (
      (row ? row[column.name] != null : !columnConfig || config?.show) &&
      !config?.computedConfig &&
      !config?.nested &&
      config?.format?.type !== "Action" &&
      config?.format?.type !== "ActionColumns"
    );
  });
  const columnNames = new Set(available.map(({ name }) => name));
  return (table.uniqueColumnGroups ?? [])
    .filter(
      (group) => group.length && group.every((name) => columnNames.has(name)),
    )
    .toSorted((a, b) => a.length - b.length)
    .map((group) => available.filter(({ name }) => group.includes(name)));
};

export const getTableRowIdentityColumns = (
  table: DBSchemaTableWJoins,
  columnConfig?: ColumnConfig[],
  row?: AnyObject,
) => {
  const groups = getTableIdentityColumnGroups(table, columnConfig, row);
  /* Groups are shortest first. A unique subset can overlap the full primary key. */
  return (
    groups.findLast((group) => group.every((column) => column.is_pkey)) ??
    groups[0] ??
    []
  );
};
