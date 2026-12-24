import type { AnyObject, DBSchemaTable } from "prostgles-types";
import type { ColumnConfig } from "./ColumnConfig/ColumnConfig";

export const getTableIdentityColumnGroups = <ColumnMetadata>(
  table: DBSchemaTable<unknown, ColumnMetadata>,
  columnConfig?: ColumnConfig[],
  row?: AnyObject,
) => {
  const available = table.columns.filter((column) => {
    if (!column.select || !column.filter) {
      return false;
    }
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
  return (
    (table.uniqueColumnGroups ?? [])
      .filter(
        (group) => group.length && group.every((name) => columnNames.has(name)),
      )
      .toSorted((a, b) => a.length - b.length)
      /* Keep names in key order and column metadata in table order. */
      .map((names) => ({
        names,
        columns: available.filter(({ name }) => names.includes(name)),
      }))
  );
};
