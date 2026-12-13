import {
  auditTrailColumns,
  auditTrailFilterColumns,
} from "@common/managedTableSchema";
import Btn, { type BtnProps } from "@components/Btn";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import { mdiHistory } from "@mdi/js";
import type { AnyObject, AuditTableInsertRow } from "prostgles-types";
import React from "react";
import type { Prgl } from "../../App";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import SmartTable from "../SmartTable";
import {
  getSmartFormHeaderText,
  SmartFormHeader,
} from "../SmartForm/SmartFormPopup/SmartFormHeader";

type AuditTrailButtonProps = Pick<Prgl, "db" | "sql" | "tables" | "methods"> & {
  table: DBSchemaTableWJoins;
  row: AnyObject | undefined;
  headerText?: string;
};

export const AuditTrailButton = ({
  table,
  row,
  db,
  sql,
  tables,
  methods,
  headerText,
}: AuditTrailButtonProps) => {
  const openRowPopup = useOpenRowPopup();
  if (!table.audit || !row) {
    return null;
  }
  const audit = "error" in table.audit ? undefined : table.audit;
  const rowFilter =
    !audit ? undefined : (
      Object.fromEntries(audit.idColumns.map((column) => [column, row[column]]))
    );
  const auditHandler = audit && db[audit.tableName];
  const auditTable = audit && tables.find((t) => t.name === audit.tableName);

  const error =
    "error" in table.audit ? table.audit.error
    : (
      !rowFilter ||
      Object.values(rowFilter).some(
        (value) => value === undefined || value === null,
      ) ||
      !auditHandler?.find ||
      auditTrailFilterColumns.some(
        (name) => !auditTable?.columns.some((c) => c.name === name && c.filter),
      )
    ) ?
      "Insufficient privileges"
    : undefined;

  const openHistory: BtnProps["onClick"] = (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!error && audit && rowFilter) {
      openRowPopup((onClose) => (
        <SmartTable
          db={db}
          sql={sql}
          tables={tables}
          methods={methods}
          tableName={audit.tableName}
          title={
            <SmartFormHeader
              table={table}
              headerText={headerText ?? getSmartFormHeaderText(table, row)}
            />
          }
          subTitle={`History · ${table.label}`}
          selectedColumns={auditTrailColumns.filter(
            (name) =>
              name !== ("table_name" satisfies keyof AuditTableInsertRow),
          )}
          fixedFilter={{
            $and: [
              {
                table_name: table.qualifiedNameParts.name,
                schema_name: table.qualifiedNameParts.schema,
              },
              { $or: [{ old_id: rowFilter }, { new_id: rowFilter }] },
            ],
          }}
          allowEdit={false}
          filterMode="header"
          realtime={{ throttle: 200 }}
          onClosePopup={onClose}
        />
      ));
    }
  };

  return (
    <Btn
      data-command="AuditTrail.open"
      iconPath={mdiHistory}
      title="View audit history"
      disabledInfo={error}
      onClick={openHistory}
    />
  );
};
