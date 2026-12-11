import { isObject } from "@common/publishUtils";
import { LinkedRecordButton } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/LinkedRecordButton";
import { Marked } from "@components/Chat/Marked";
import React from "react";
import type { SmartColumnInfo } from "../SmartFormField/SmartFormField";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";

export const SmartFormViewAsMarkdown = ({
  displayedColumns,
  currentRow,
}: {
  displayedColumns: SmartColumnInfo[];
  currentRow: Record<string, unknown> | undefined;
}) => {
  const prgl = usePrgl();
  if (!currentRow) return null;

  return (
    <div className="f-1 p-1 flex-col gap-1">
      {displayedColumns.map((column) => {
        const value = getColumnValueAsMarkdown(column, currentRow[column.name]);
        const [reference, ...others] = column.references ?? [];
        const table =
          reference &&
          !others.length &&
          prgl.tables.find((table) => table.name === reference.ftable);
        const rowFilter = reference?.fcols.map((fieldName, index) => ({
          fieldName,
          value: currentRow[reference.cols[index]!],
        }));
        return (
          <div key={column.name}>
            <strong>{column.label || column.name}:</strong>
            <div>
              {(
                table &&
                rowFilter?.length &&
                rowFilter.every(({ value }) => value != null)
              ) ?
                <LinkedRecordButton
                  {...prgl}
                  table={table}
                  rowFilter={rowFilter}
                  buttonProps={{ variant: "text" }}
                >
                  {value}
                </LinkedRecordButton>
              : <Marked
                  content={value}
                  codeHeader={undefined}
                  loadedSuggestions={undefined}
                  sqlHandler={undefined}
                />
              }
            </div>
          </div>
        );
      })}
    </div>
  );
};

const getColumnValueAsMarkdown = (
  column: SmartColumnInfo,
  value: unknown,
): string => {
  if (value === undefined) return "";
  if (value === null) return "<i>NULL</i>";

  if (typeof value === "string") return value;
  if (
    typeof value === "boolean" ||
    typeof value === "number" ||
    typeof value === "bigint"
  ) {
    return value.toString();
  }
  if (
    isObject(value) ||
    Array.isArray(value) ||
    column.udt_name.startsWith("json")
  ) {
    return "```json\n" + JSON.stringify(value, null, 2) + "\n```";
  }

  return JSON.stringify(value);
};
