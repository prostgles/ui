import { auditTrailFilterColumns } from "@common/managedTableSchema";
import Btn, { type BtnProps } from "@components/Btn";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import { mdiHistory } from "@mdi/js";
import type { AnyObject } from "prostgles-types";
import React from "react";
import type { PrglCore } from "../../App";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { getSmartFormHeaderText } from "../SmartForm/SmartFormPopup/SmartFormHeader";
import { AuditTrail } from "./AuditTrail";

type AuditTrailButtonProps = PrglCore & {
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
    if (!error && auditTable && rowFilter) {
      openRowPopup((onClose) => (
        <AuditTrail
          db={db}
          sql={sql}
          tables={tables}
          methods={methods}
          auditTable={auditTable}
          table={table}
          rowFilter={rowFilter}
          headerText={headerText ?? getSmartFormHeaderText(table, row)}
          onClose={onClose}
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
