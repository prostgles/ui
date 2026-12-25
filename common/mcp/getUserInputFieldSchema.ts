import { isObject, type JSONB } from "prostgles-types";
import type { UserInputItem } from "./userInputSchema";

export const getUserInputFieldSchema = (
  definition: UserInputItem,
): JSONB.FieldTypeObj & { defaultValue?: unknown } => {
  if ("enum" in definition) return definition;
  const options = {
    title: definition.title,
    optional: definition.optional,
    ...("defaultValue" in definition && {
      defaultValue: definition.defaultValue,
    }),
  };
  switch (definition.type) {
    case "custom":
      return { ...options, type: definition.dataType };
    case "enum":
      return { ...options, enum: definition.values };
    case "table-column-value":
    case "table-column-values":
      return {
        ...options,
        type:
          definition.type === "table-column-value" ?
            "ValueLookup"
          : "ValueLookup[]",
        table: definition.tableName,
        column: definition.columnName,
      };
    case "table-name":
      return { ...options, type: "TableLookup" };
    case "table-column":
      return {
        ...options,
        type: "ColumnLookup",
        filter: { table: definition.tableName },
      };
    case "table-and-column":
      return { ...options, type: "ColumnLookup" };
    case "table-filter":
      return { ...options, record: { values: "unknown" } };
    case "file-path":
    case "folder-path":
    case "file-or-folder-path":
      return { ...options, type: "string" };
    case "file-paths":
    case "folder-paths":
    case "file-or-folder-paths":
      return { ...options, type: "string[]" };
    default:
      return definition;
  }
};

/* Keep saved workflow callbacks' column values in their original shape. */
export const getUserInputJSONBValue = (
  definition: UserInputItem,
  value: unknown,
): unknown => {
  if ("enum" in definition || value == null) return value;
  if (definition.type === "table-column") {
    return { table: definition.tableName, column: value };
  }
  if (definition.type === "table-and-column" && isObject(value)) {
    return { table: value.tableName, column: value.columnName };
  }
  return value;
};

export const getUserInputValueFromJSONB = (
  definition: UserInputItem,
  value: unknown,
): unknown => {
  if ("enum" in definition || !isObject(value)) return value;
  if (definition.type === "table-column") return value.column;
  if (definition.type === "table-and-column") {
    return { tableName: value.table, columnName: value.column };
  }
  return value;
};
