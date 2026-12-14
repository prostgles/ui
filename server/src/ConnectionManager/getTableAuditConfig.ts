import type {
  AuditPaths,
  ClientTableAuditConfig,
} from "@common/managedTableSchema";
import {
  AUDIT_ROW_JOIN_NAME,
  type ResolvedAuditConfig,
} from "prostgles-server";
import type { DBSchemaTable } from "prostgles-types";

/** Publish UI metadata for tables included by the server's audit rules. */
export const getTableAuditConfig = (
  table: DBSchemaTable,
  auditConfig: ResolvedAuditConfig | undefined,
  paths: AuditPaths | undefined,
): ClientTableAuditConfig | undefined => {
  const config = auditConfig?.tables[table.name];
  if (!config) {
    return;
  }

  const { idColumns } = config;
  const identifiers = idColumns.map((name) =>
    table.columns.find((column) => column.name === name),
  );
  if (!identifiers.length || identifiers.some((column) => !column?.select)) {
    return { error: "Insufficient privileges" };
  }
  return {
    tableName: auditConfig.tableName,
    idColumns,
    ...(paths?.length &&
      identifiers.every((column) => column?.filter) && {
        linked: { paths, rowJoinName: AUDIT_ROW_JOIN_NAME },
      }),
  };
};
