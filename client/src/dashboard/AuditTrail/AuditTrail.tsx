import {
  auditTrailColumns,
  auditTrailFilterColumns,
} from "@common/managedTableSchema";
import { getValueAsText } from "@components/SearchList/SearchListContent";
import { SvgIcon } from "@components/SvgIcon";
import { SwitchToggle } from "@components/SwitchToggle";
import {
  AUDIT_TABLE_COLUMN_NAMES,
  getProperty,
  type AuditTableRow,
  type FullFilter,
} from "prostgles-types";
import React from "react";
import type { PrglCore } from "../../App";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import { getCardSubHeaderNames } from "../SmartCard/getTableCardColumns";
import SmartTable from "../SmartTable";
import { MappedValue } from "../W_Table/ColumnMenu/ColumnDisplayFormat/columnFormatUtils";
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
  const [fullscreen, setFullscreen] = React.useState(false);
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
  const { table_name, new_id } = AUDIT_TABLE_COLUMN_NAMES;
  const getSourceTable = (row: Partial<AuditTableRow>) =>
    prgl.tables.find(
      ({ qualifiedNameParts }) =>
        qualifiedNameParts.schema === row.schema_name &&
        qualifiedNameParts.name === row.table_name,
    );

  return (
    <SmartTable
      {...prgl}
      key={String(includeLinked)}
      showFullscreenToggle={{
        defaultValue: fullscreen,
        onChange: setFullscreen,
        getContentStyle: (expanded) => (expanded ? { maxWidth: "100%" } : {}),
      }}
      tableName={auditTable.name}
      headerIcon={table.icon && <SvgIcon icon={table.icon} />}
      title={headerText}
      subTitle={`History · ${table.label}`}
      headerLeftContent={
        linked && (
          <SwitchToggle
            label="Include linked records"
            title="Include history of currently linked records"
            disabledInfo={linked.error}
            checked={includeLinked}
            onChange={setIncludeLinked}
          />
        )
      }
      selectedColumns={auditTrailColumns.flatMap((name) =>
        name !== table_name ? [name]
        : includeLinked ? [table_name, new_id]
        : [],
      )}
      columnOverrides={{
        [table_name]: {
          width: 150,
          onRender: ({ row, value }) => {
            const source = getSourceTable(row);
            return (
              <MappedValue
                title={source?.label || String(value)}
                icon={source?.icon || "Table"}
              />
            );
          },
        },
        [new_id]: {
          label: "Record",
          width: 220,
          /* Searching or sorting the raw JSON key would not match the displayed title. */
          filter: false,
          sortable: false,
          onRender: ({ row }) =>
            renderAuditRecord(row, getSourceTable(row)?.card),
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

const renderAuditRecord = (
  row: Partial<AuditTableRow>,
  card: DBSchemaTableWJoins["card"],
) => {
  const identity = Object.entries(row.new_id ?? row.old_id ?? {})
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(" · ");
  const snapshot = row.new_row ?? row.old_row;
  const getText = (name: string | undefined) =>
    name && snapshot && getValueAsText(getProperty(snapshot, name))?.trim();
  const title = getText(card?.headerColumn);
  const subHeader = getCardSubHeaderNames(card)
    .map(getText)
    .filter(Boolean)
    .join(" · ");
  const source = `${row.schema_name}.${row.table_name} ${identity}`;
  return (
    <div
      className="flex-col min-w-0"
      title={[source, title, subHeader].filter(Boolean).join("\n")}
    >
      <span className="text-ellipsis">{title || identity}</span>
      {subHeader && (
        <span className="text-ellipsis text-2 text-sm">{subHeader}</span>
      )}
    </div>
  );
};
