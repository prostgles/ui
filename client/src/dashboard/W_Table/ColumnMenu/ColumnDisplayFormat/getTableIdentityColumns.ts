import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import { getTableIdentityColumnGroups } from "@common/getTableIdentityColumnGroups";
import type { AnyObject } from "prostgles-types";

export const getTableIdentityColumns = (
  table: DBSchemaTableWJoins,
  columnConfig?: ColumnConfig[],
) => getTableIdentityColumnGroups(table, columnConfig)[0]?.columns ?? [];

export const getTableRowIdentityColumns = (
  table: DBSchemaTableWJoins,
  columnConfig?: ColumnConfig[],
  row?: AnyObject,
) => {
  const groups = getTableIdentityColumnGroups(table, columnConfig, row);
  /* Groups are shortest first. A unique subset can overlap the full primary key. */
  const primaryKey = groups.findLast(({ columns }) =>
    columns.every((column) => column.is_pkey),
  );
  return (primaryKey ?? groups[0])?.columns ?? [];
};
