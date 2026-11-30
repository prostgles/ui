import { usePromise } from "prostgles-client";
import { isDefined, type JSONB } from "prostgles-types";
import React, { useId, useState } from "react";
import FormField from "../FormField/FormField";
import { Select } from "../Select/Select";
import type { JSONBSchemaCommonProps } from "./JSONBSchema";
import {
  fetchJSONBLookupOptions,
  getJSONBLookupKey,
} from "./fetchJSONBLookupOptions";
import { isCompleteJSONB } from "./isCompleteJSONB";

export const JSONBSchemaDataLookup = ({
  schema,
  value,
  onChange,
  db,
  tables,
  noLabels,
  labelStyle,
  showErrors,
}: JSONBSchemaCommonProps & {
  schema: JSONB.RowLookup | JSONB.ValueLookup;
  onChange: (value: unknown) => void;
}) => {
  const inputId = useId();
  const [searchTerm, setSearchTerm] = useState("");
  const table = tables.find(({ name }) => name === schema.table);
  const isRowLookup = !("column" in schema);
  const isArray = schema.type.endsWith("[]");
  const getKey = (lookupValue: unknown) =>
    getJSONBLookupKey(lookupValue, table);
  const options = usePromise(
    () => fetchJSONBLookupOptions({ db, table, schema, value, searchTerm }),
    [table, db, schema, value, searchTerm],
  );

  return (
    <FormField
      id={inputId}
      label={
        noLabels ? undefined : (
          { children: schema.title, info: schema.description }
        )
      }
      labelStyle={labelStyle}
      value={value}
      onChange={onChange}
      optional={schema.optional}
      nullable={schema.nullable}
      error={
        showErrors && !isCompleteJSONB(value, schema) ? "Required" : undefined
      }
      inputContent={
        <Select
          className="max-w-full"
          btnProps={{ id: inputId }}
          multiSelect={isArray}
          fullOptions={options ?? []}
          value={
            isArray && Array.isArray(value) ? value.map(getKey) : getKey(value)
          }
          onChange={(selection) => {
            if (!isRowLookup) {
              onChange(selection);
              return;
            }
            const selectedKeys =
              Array.isArray(selection) ? selection : [selection];
            const selectedRows = selectedKeys
              .map((key) => options?.find((option) => option.key === key)?.row)
              .filter(isDefined);
            onChange(isArray ? selectedRows : selectedRows[0]);
          }}
          onSearch={setSearchTerm}
          disabledInfo={
            !table ? "Table not found"
            : !options ?
              "Loading options..."
            : undefined
          }
        />
      }
    />
  );
};
