import type { JSONB } from "prostgles-types";
import { getKeys, isEmpty, isObject, pickKeys } from "prostgles-types";
import React from "react";
import { areEqual } from "../../utils/utils";
import { LookupSelect } from "../Select/LookupSelect";
import type { JSONBSchemaCommonProps } from "./JSONBSchema";
import { JSONBSchemaDataLookup } from "./JSONBSchemaDataLookup";

type Schema = JSONB.Lookup;
type P = JSONBSchemaCommonProps & {
  schema: Schema;
  onChange: (newValue: JSONB.GetType<Schema>) => void;
};

const LOOKUP_TYPES: readonly JSONB.Lookup["type"][] = [
  "RowLookup",
  "RowLookup[]",
  "ValueLookup",
  "ValueLookup[]",
  "TableLookup",
  "TableLookup[]",
  "ColumnLookup",
  "ColumnLookup[]",
];
export const JSONBSchemaLookupMatch = (s: JSONB.JSONBSchema): s is Schema =>
  typeof s.type === "string" &&
  LOOKUP_TYPES.includes(s.type as JSONB.Lookup["type"]);

export const JSONBSchemaLookup = ({
  value: rawValue,
  schema,
  onChange,
  db,
  tables,
  ...otherProps
}: P) => {
  const setValue = (newValue: unknown) => {
    onChange(newValue as JSONB.GetType<Schema>);
  };

  if (
    schema.type === "RowLookup" ||
    schema.type === "RowLookup[]" ||
    schema.type === "ValueLookup" ||
    schema.type === "ValueLookup[]"
  ) {
    return (
      <JSONBSchemaDataLookup
        {...otherProps}
        schema={schema}
        value={rawValue}
        onChange={setValue}
        db={db}
        tables={tables}
      />
    );
  }

  const isTableLookup =
    schema.type === "TableLookup" || schema.type === "TableLookup[]";
  const isColumnLookup =
    schema.type === "ColumnLookup" || schema.type === "ColumnLookup[]";

  if (isTableLookup || isColumnLookup) {
    const filter = isColumnLookup ? schema.filter : undefined;
    const tableFilter = filter?.table;
    const columnFilter =
      filter && !isEmpty(filter) && (filter.udt_name || filter.tsDataType) ?
        pickKeys(filter, ["tsDataType", "udt_name"], true)
      : undefined;
    const matchingTables = tables.filter(
      (table) => !tableFilter || table.name === tableFilter,
    );
    const delimiter = `||_prgl$_||?!#$@#@$@$#"4$`;
    const fullOptions =
      isColumnLookup ?
        matchingTables.flatMap((table) =>
          table.columns
            .filter(
              (column) =>
                !columnFilter ||
                areEqual(columnFilter, column, getKeys(columnFilter)),
            )
            .map((column) => ({
              key: [table.name, column.name].join(delimiter),
              label: [table.name, column.name].join("."),
              subLabel: column.udt_name,
            })),
        )
      : matchingTables.map((table) => ({
          key: table.name,
          subLabel: table.columns.map((column) => column.name).join(", "),
        }));
    const isArray = schema.type.endsWith("[]");
    const selectedValue =
      isColumnLookup ?
        Array.isArray(rawValue) ?
          rawValue
            .filter(isObject)
            .map((value) => [value.table, value.column].join(delimiter))
        : isObject(rawValue) ? [rawValue.table, rawValue.column].join(delimiter)
        : rawValue
      : rawValue;

    return (
      <LookupSelect
        autofill={!!otherProps.autofillLookups}
        label={otherProps.noLabels ? undefined : schema.title}
        value={selectedValue}
        optional={schema.optional}
        fullOptions={fullOptions}
        multiSelect={isArray}
        variant="chips-lg"
        onChange={(selection) => {
          if (!isColumnLookup) {
            setValue(selection);
            return;
          }

          const selectedKeys =
            Array.isArray(selection) ? selection
            : typeof selection === "string" ? [selection]
            : [];
          const references = selectedKeys.map((key) => {
            const [table, column] = key.split(delimiter);
            return { table, column };
          });
          setValue(isArray ? references : references[0]);
        }}
      />
    );
  }

  return null;
};
