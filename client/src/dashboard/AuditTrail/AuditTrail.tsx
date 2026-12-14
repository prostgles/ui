import {
  auditTrailColumns,
  auditTrailFilterColumns,
} from "@common/managedTableSchema";
import { FlexRowWrap } from "@components/Flex";
import { SwitchToggle } from "@components/SwitchToggle";
import {
  AUDIT_TABLE_COLUMN_NAMES,
  type AuditTableRow,
  type FullFilter,
} from "prostgles-types";
import React from "react";
import type { PrglCore } from "../../App";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { SmartFormHeader } from "../SmartForm/SmartFormPopup/SmartFormHeader";
import SmartTable from "../SmartTable";
import { getLinkedAuditFilters } from "./getLinkedAuditFilters";

export const AuditTrail = ({
  table,
  auditTable,
  rowFilter,
  headerText,
  onClose,
  ...prgl
}: PrglCore & {
  table: DBSchemaTableWJoins;
  auditTable: DBSchemaTableWJoins;
  rowFilter: Record<string, unknown>;
  headerText: string;
  onClose: VoidFunction;
}) => {
  const [includeLinked, setIncludeLinked] = React.useState(false);
  const canShowRecord = auditTrailFilterColumns.every((name) =>
    auditTable.columns.some((column) => column.name === name && column.select),
  );
  const linked =
    canShowRecord ?
      getLinkedAuditFilters(table, prgl.tables, rowFilter)
    : undefined;
  const rowHistory = {
    $and: [
      {
        table_name: table.qualifiedNameParts.name,
        schema_name: table.qualifiedNameParts.schema,
      },
      { $or: [{ old_id: rowFilter }, { new_id: rowFilter }] },
    ],
  } satisfies FullFilter<AuditTableRow, void>;
  const { table_name } = AUDIT_TABLE_COLUMN_NAMES;

  return (
    <SmartTable
      {...prgl}
      key={String(includeLinked)}
      tableName={auditTable.name}
      title={
        <FlexRowWrap>
          <SmartFormHeader table={table} headerText={headerText} />
          {linked && (
            <SwitchToggle
              label="Include linked records"
              title="Include history of currently linked records"
              disabledInfo={linked.error}
              checked={includeLinked}
              onChange={setIncludeLinked}
            />
          )}
        </FlexRowWrap>
      }
      subTitle={`History · ${table.label}`}
      selectedColumns={auditTrailColumns.filter(
        (name) => includeLinked || name !== table_name,
      )}
      columnOverrides={{
        [table_name]: {
          label: "Record",
          width: 220,
          onRender: ({ row }) => renderAuditRecord(row),
        },
      }}
      fixedFilter={
        includeLinked && linked?.filters ?
          { $or: [rowHistory, ...linked.filters] }
        : rowHistory
      }
      skipCount={includeLinked}
      allowEdit={false}
      filterMode="header"
      realtime={{ throttle: 200 }}
      onClosePopup={onClose}
    />
  );
};

const renderAuditRecord = ({
  schema_name,
  table_name,
  old_id,
  new_id,
}: Partial<AuditTableRow>) => {
  const identity = Object.entries(new_id ?? old_id ?? {})
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(" · ");
  return (
    <div
      className="flex-col min-w-0"
      title={`${schema_name}.${table_name} ${identity}`}
    >
      <span className="text-ellipsis">{table_name}</span>
      <span className="text-ellipsis text-2 text-sm">{identity}</span>
    </div>
  );
};
