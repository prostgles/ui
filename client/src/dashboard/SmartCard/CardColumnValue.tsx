import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import React from "react";
import { renderColumnLabel } from "../W_Table/ColumnMenu/ColumnDisplayFormat/columnFormatUtils";
import { getNestedFallbackColumn } from "../W_Table/ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";

/* Render joined text inside a card title or record button without nesting controls. */
export const CardColumnValue = ({
  column,
  row,
}: {
  column: Omit<ColumnConfigWithInfo, "label">;
  row: Record<string, unknown>;
}): JSX.Element => {
  const { nested, fallbackColumn } = column;
  const value = row[column.name];
  if (!nested) return renderColumnLabel(column, row);

  const rows = Array.isArray(value) ? (value as Record<string, unknown>[]) : [];
  const fields = nested.columns.filter((child) => child.show);
  if (
    fallbackColumn &&
    ((nested.display?.type === "drillable-records" &&
      nested.display.useFallbackAsLabel) ||
      getNestedFallbackColumn(nested, fields, rows))
  ) {
    return <CardColumnValue column={fallbackColumn} row={row} />;
  }
  return (
    <span className="flex-row-wrap gap-p25">
      {rows.slice(0, nested.limit).map((row, index) => (
        <React.Fragment key={index}>
          {fields.map((child) => (
            <CardColumnValue key={child.name} column={child} row={row} />
          ))}
        </React.Fragment>
      ))}
    </span>
  );
};
