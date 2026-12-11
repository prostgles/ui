import { pickKeys, type AnyObject } from "prostgles-types";
import type {
  DBSchemaTablesWJoins,
  WindowSyncItem,
} from "../../Dashboard/dashboardUtils";
import type { ActiveRow } from "../W_Table";
import { getTableRowIdentityColumns } from "../ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";

export const getTableRowSelection = (
  tableWindow: WindowSyncItem<"table">,
  row: AnyObject | undefined,
  tables: DBSchemaTablesWJoins,
): ActiveRow | undefined => {
  if (!row) return undefined;
  const { id, table_name, type } = tableWindow;
  const table = tables.find(({ name }) => name === table_name);
  if (!table) return undefined;
  const identityColumns = getTableRowIdentityColumns(
    table,
    tableWindow.columns ?? undefined,
    row,
  );
  const isGrouped = tableWindow.columns?.some(
    (column) => column.show && column.computedConfig?.funcDef.isAggregate,
  );
  const filterKeys =
    identityColumns.length ? identityColumns.map(({ name }) => name)
    : row.$rowhash != null ? ["$rowhash"]
    : !isGrouped && table.columns.some((column) => column.is_pkey) ? []
    : table.columns
        .filter(
          (column) =>
            column.filter &&
            row[column.name] !== undefined &&
            (column.tsDataType === "number" || column.tsDataType === "string"),
        )
        .map(({ name }) => name);
  if (!filterKeys.length) return undefined;

  return {
    type,
    window_id: id,
    table_name,
    row_filter: pickKeys(row, filterKeys, false),
  };
};
