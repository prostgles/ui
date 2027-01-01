import type { WindowData } from "@common/ColumnConfig/WindowData";
import type { DBSSchema } from "@common/publishUtils";
import type { DBSchemaTablesWJoins } from "../Dashboard/dashboardUtils";
import { resolveTableColumns } from "../W_Table/tableUtils/resolveTableColumns";
import type { EditedAccessRule } from "./AccessControl";

export type PublishedWorkspace = Pick<
  DBSSchema["workspaces"],
  "id" | "name"
> & {
  windows: Pick<WindowData, "table_name" | "columns">[];
};

export const resolveWorkspaceAccess = (
  workspaces: PublishedWorkspace[],
  tables: DBSchemaTablesWJoins,
  { dbPermissions, dbsPermissions }: Partial<EditedAccessRule>,
) => {
  const selectedWorkspaceIds =
    dbsPermissions?.viewPublishedWorkspaces?.workspaceIds ?? [];
  if (!selectedWorkspaceIds.length) {
    if (dbPermissions && !dbsPermissions?.createWorkspaces) {
      return {
        error:
          "Allow users to create workspaces or select a published workspace.",
      };
    }
    return {};
  }

  const missingWorkspaceIds = selectedWorkspaceIds.filter(
    (id) => !workspaces.some((workspace) => workspace.id === id),
  );
  if (missingWorkspaceIds.length) {
    return {
      error: `Published workspaces not found: ${missingWorkspaceIds.join(", ")}`,
    };
  }
  if (dbPermissions?.type !== "Custom") {
    return {};
  }

  /* Merge visible fields across windows for tables with no rule yet. */
  const tableNames = new Set<string>();
  const fieldsByTableWithoutRule = new Map<string, Set<string>>();
  for (const { id, windows } of workspaces) {
    if (!selectedWorkspaceIds.includes(id)) {
      continue;
    }
    for (const { table_name, columns } of windows) {
      if (!table_name) {
        continue;
      }
      const table = tables.find(({ name }) => name === table_name);
      if (!table) {
        return { error: `Workspace contains an invalid table: ${table_name}` };
      }
      tableNames.add(table_name);
      const tableRule = dbPermissions.customTables.find(
        ({ tableName }) => tableName === table_name,
      );
      if (tableRule?.select) {
        continue;
      }
      if (tableRule) {
        return { error: `Must allow SELECT on workspace table ${table_name}` };
      }
      const fields =
        fieldsByTableWithoutRule.get(table_name) ?? new Set<string>();
      for (const column of resolveTableColumns(
        table,
        tables,
        columns,
        false,
        0,
      )) {
        /* Grant access to the source field behind the computed name. */
        const sourceColumnName = column.computedConfig?.column ?? column.name;
        if (
          column.show &&
          table.columns.some(({ name }) => name === sourceColumnName)
        ) {
          fields.add(sourceColumnName);
        }
      }
      fieldsByTableWithoutRule.set(table_name, fields);
    }
  }
  if (!fieldsByTableWithoutRule.size) {
    return { tableNames };
  }

  /* Return suggested rules so the editor can resolve missing SELECT access. */
  const dbPermissionsWithWorkspaceDefaults = {
    type: "Custom",
    customTables: [
      ...Array.from(fieldsByTableWithoutRule, ([tableName, fieldNames]) => {
        const fields = [...fieldNames];
        return {
          tableName,
          select: { fields, filterFields: fields },
        };
      }),
      ...dbPermissions.customTables,
    ],
  } satisfies EditedAccessRule["dbPermissions"];
  return {
    tableNames,
    error: `Must allow SELECT on all tables from the published workspaces. Missing tables: ${[...fieldsByTableWithoutRule.keys()].join(", ")}`,
    dbPermissionsWithWorkspaceDefaults,
  };
};
