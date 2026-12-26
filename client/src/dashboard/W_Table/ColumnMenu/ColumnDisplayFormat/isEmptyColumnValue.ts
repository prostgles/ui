import type {
  ColumnConfigWithInfo,
  NestedColumnConfig,
} from "@common/ColumnConfig/ColumnConfig";
import { isObject } from "prostgles-types";
import { jobTargetColumns } from "@common/managedTableSchema";
import { isFileAnnotationPreview } from "../../ManagedColumn/fileAnnotation";
import {
  getColumnActions,
  getColumnFormat,
  getMappedValueColumn,
} from "./getFormatColumnSelect";
import { getAuditExecutionName } from "../../../AuditTrail/getAuditExecutionName";

export const isEmptyColumnValue = (
  column: Pick<
    ColumnConfigWithInfo,
    "name" | "format" | "info" | "nested" | "computedConfig"
  >,
  row: Record<string, unknown>,
  { ignoreEmptyStrings = false } = {},
): boolean => {
  const isEmpty = (value: unknown) =>
    value == null || (ignoreEmptyStrings && value === "");
  const value = row[column.name];
  if (column.nested) return value == null;
  const format = getColumnFormat(column);
  if (format?.type === "Mapped") {
    return isEmpty(row[getMappedValueColumn(column, format)]);
  }
  const internalFormat =
    format?.type === "Internal" ? format.params : undefined;

  if (internalFormat?.component === "AuditExecutionName") {
    return !getAuditExecutionName(row);
  }
  if (internalFormat?.component === "JobTarget") {
    return row[jobTargetColumns.table] === null;
  }
  if (format?.type === "Stopwatch") {
    return row[format.params.startColumn] == null;
  }
  if (
    format?.type === "Avatar" &&
    (format.params?.firstNameColumn || format.params?.lastNameColumn)
  ) {
    return ![format.params.firstNameColumn, format.params.lastNameColumn].some(
      (columnName) => {
        const name = columnName && row[columnName];
        return typeof name === "string" && !!name.trim();
      },
    );
  }

  if (!isEmpty(value)) {
    return false;
  }
  /* Actions determine their own visibility from the row and permissions. */
  if (getColumnActions(column)) return false;

  if (format?.type === "JSON Diff" || format?.type === "Text Diff") {
    return (
      row[format.params.oldColumn] === undefined ||
      row[format.params.newColumn] === undefined
    );
  }
  if (format?.type === "URL") {
    const { urlColumn, linkText } = format.params ?? {};
    const url = urlColumn && row[urlColumn];
    return !(
      linkText &&
      ((typeof url === "string" && url.trim()) || typeof url === "number")
    );
  }
  if (internalFormat) {
    if (
      internalFormat.component === "AlertRuleSummary" ||
      (internalFormat.component === "Alert" &&
        internalFormat.field === "definition")
    ) {
      return value !== null;
    }
    if (!("dataKey" in internalFormat)) return true;
    const joinedValue = row[internalFormat.dataKey];
    const joinedRow = Array.isArray(joinedValue) ? joinedValue[0] : joinedValue;
    if (internalFormat.component === "FileAnnotation") {
      return !isFileAnnotationPreview(joinedRow);
    }
    if (internalFormat.component === "File") {
      return !(
        isObject(joinedRow) &&
        typeof joinedRow.id === "string" &&
        joinedRow.id
      );
    }
  }
  return true;
};

export const getNestedFallbackColumn = (
  nested: NestedColumnConfig,
  shownColumns: ColumnConfigWithInfo[],
  rows: Record<string, unknown>[],
) => {
  if (!rows.length) return nested.fallbackColumn;
  if (
    !nested.fallbackOnEmpty ||
    (nested.display && nested.display.type !== "values") ||
    !shownColumns.length
  )
    return;
  const empty = rows.every((row) =>
    shownColumns.every(
      ({ name, format }) =>
        format?.type !== "Action" &&
        format?.type !== "ActionColumns" &&
        (row[name] == null || row[name] === ""),
    ),
  );
  return empty ? nested.fallbackColumn : undefined;
};
