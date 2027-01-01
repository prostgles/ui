import { getPrimaryKeyFilter, isObject, type JSONB } from "prostgles-types";
import { getEntries } from "@common/utils";
import type { Prgl } from "../../App";

export const getSchemaFromField = (s: JSONB.FieldType): JSONB.FieldTypeObj =>
  typeof s === "string" ? { type: s } : s;

export const getJSONBError = (
  schema: JSONB.JSONBSchema & { optional?: boolean },
  value: any,
) => {
  if (
    (!schema.nullable && value === null) ||
    (!schema.optional && value === undefined)
  ) {
    return "Required";
  }

  return undefined;
};

export const isCompleteJSONB = (
  v: any,
  ss: JSONB.JSONBSchema | JSONB.OneOf | JSONB.FieldType,
  tables: Prgl["tables"],
) => {
  const s = typeof ss === "string" ? getSchemaFromField(ss) : ss;
  if ("optional" in s && s.optional && v === undefined) {
    return true;
  }
  if (s.nullable && v === null) {
    return true;
  }
  if (typeof s.type === "string" && s.type.includes("Lookup")) {
    const isArray = s.type.endsWith("[]");
    const values = isArray && Array.isArray(v) ? v : [v];
    if (isArray && !Array.isArray(v)) return false;

    if (s.type.startsWith("TableLookup")) {
      return values.every((value) => typeof value === "string");
    }
    if (s.type.startsWith("ColumnLookup")) {
      return values.every(
        (value) =>
          isObject(value) &&
          typeof value.table === "string" &&
          typeof value.column === "string",
      );
    }
    if (s.type === "RowLookup" || s.type === "RowLookup[]") {
      const table = tables.find(({ name }) => name === s.table);
      return values.every(
        (item) => table && getPrimaryKeyFilter(item, table.columns),
      );
    }
    return values.every((value) => value !== undefined && value !== null);
  } else if (typeof s.type === "string" && v !== undefined) {
    return true;
  } else if (s.enum?.includes(v)) {
    return true;
  } else if (isObject(s.type) && isObject(v)) {
    return getEntries(s.type).every(([propName, propSchema]) =>
      isCompleteJSONB(v[propName], propSchema, tables),
    );
  } else if (s.arrayOf || s.arrayOfType) {
    const arrSchema = s.arrayOf ? s.arrayOf : { type: s.arrayOfType };
    return (
      Array.isArray(v) &&
      v.every((elem) => isCompleteJSONB(elem, arrSchema, tables))
    );
  } else if (s.oneOf) {
    return s.oneOf.some((field) => isCompleteJSONB(v, field, tables));
  } else if (s.oneOfType) {
    return s.oneOfType.some((type) => isCompleteJSONB(v, { type }, tables));
  }
  return false;
};
