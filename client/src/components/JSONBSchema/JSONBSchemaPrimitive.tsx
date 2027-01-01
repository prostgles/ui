import { FormFieldDebounced } from "@components/FormField/FormFieldDebounced";
import {
  getProperty,
  type JSONB,
  type ValidatedColumnInfo,
} from "prostgles-types";
import React from "react";
import { getInputType } from "../../dashboard/SmartForm/SmartFormField/fieldUtils";
import FormField, { type FormFieldProps } from "../FormField/FormField";
import type { FullOption } from "../Select/Select";
import type { JSONBSchemaCommonProps } from "./JSONBSchema";
import { isCompleteJSONB } from "./isCompleteJSONB";

type Schema = JSONB.BasicType | JSONB.EnumType;
type P = JSONBSchemaCommonProps & {
  className?: string;
  style?: React.CSSProperties;
  schema: Schema;
  value: JSONB.GetType<Schema>;
  onChange: (newValue: JSONB.GetType<Schema>) => void;
};
export const JSONBSchemaPrimitiveMatch = (
  s: JSONB.JSONBSchema,
): s is JSONB.BasicType | JSONB.EnumType =>
  !(typeof s.type === "string" && s.type.includes("Lookup")) &&
  (!!s.enum?.length ||
    (!s.allowedValues?.length && typeof s.type === "string"));

export const JSONBSchemaPrimitive = ({
  value,
  schema,
  tables,
  onChange,
  showErrors,
  noLabels,
  debounceInputs,
  labelStyle,
}: P) => {
  const Field = debounceInputs === false ? FormField : FormFieldDebounced;
  let fullOptions: FullOption[] | undefined = undefined;
  if (schema.enum?.length || schema.allowedValues?.length) {
    fullOptions = (schema.enum || schema.allowedValues!).map((key) => ({
      key,
    }));
  }

  const transformedType = {
    ...((schema.type && getProperty(schemaTypeToColType, schema.type)) ?? {
      tsDataType: "string",
      udt_name: "text",
    }),
  };

  let arrayType: FormFieldProps<"text">["arrayType"];
  if (schema.type?.endsWith("[]")) {
    const tsDataType = schema.type.slice(0, -2) as any;
    arrayType = {
      ...(schemaTypeToColType[tsDataType!] ?? {
        tsDataType: "string",
        udt_name: "text",
      }),
    };
  }

  const inputType = getInputType({
    ...transformedType,
    name: schema.title ?? "text",
  });

  const error =
    showErrors && !isCompleteJSONB(value, schema, tables) ?
      "Required"
    : undefined;

  return (
    <Field
      name={schema.title}
      labelStyle={labelStyle}
      label={
        /**
         * Hacky. TODO: find a better approach for showing JSONB controls within a form with existing top label and bottom hint.
         * Should the main column label be removed?!
         */
        noLabels && schema.type !== "boolean" ?
          undefined
        : { children: schema.title, info: schema.description }
      }
      value={value === undefined ? schema.defaultValue : value}
      placeholder={noLabels ? schema.title : undefined}
      className="JSONBSchemaPrimitive"
      //@ts-ignore
      type={inputType}
      nullable={schema.nullable}
      optional={schema.optional}
      arrayType={arrayType}
      inputProps={schema.type === "integer" ? { step: 1 } : undefined}
      fullOptions={fullOptions}
      hintWrapperStyle={{ gap: 0 }}
      multiSelect={!!schema.allowedValues?.length && schema.type.endsWith("[]")}
      onChange={(newVal) => {
        if (schema.type === "number[]" || schema.type === "integer[]") {
          if (Array.isArray(newVal) && newVal.every(canConvertToNumber)) {
            onChange(newVal.map(Number));
            return;
          }
        }
        if (
          (schema.type === "number" || schema.type === "integer") &&
          canConvertToNumber(newVal)
        ) {
          onChange(+newVal);
          return;
        }
        onChange(newVal);
      }}
      error={error}
    />
  );
};

const schemaTypeToColType: Record<
  Required<Schema>["type"],
  Pick<ValidatedColumnInfo, "udt_name" | "tsDataType">
> = {
  Date: {
    tsDataType: "string",
    udt_name: "date",
  },
  "Date[]": {
    tsDataType: "string",
    udt_name: "date",
  },
  boolean: {
    tsDataType: "boolean",
    udt_name: "bool",
  },
  "boolean[]": {
    tsDataType: "boolean[]",
    udt_name: "bool",
  },
  integer: {
    tsDataType: "number",
    udt_name: "int4",
  },
  "integer[]": {
    tsDataType: "number[]",
    udt_name: "int4",
  },
  time: {
    tsDataType: "string",
    udt_name: "time",
  },
  "time[]": {
    tsDataType: "string[]",
    udt_name: "time",
  },
  timestamp: {
    tsDataType: "string",
    udt_name: "timestamp",
  },
  "timestamp[]": {
    tsDataType: "string[]",
    udt_name: "timestamp",
  },
  string: {
    tsDataType: "string",
    udt_name: "text",
  },
  "string[]": {
    tsDataType: "string[]",
    udt_name: "text",
  },
  number: {
    tsDataType: "number",
    udt_name: "numeric",
  },
  "number[]": {
    tsDataType: "number[]",
    udt_name: "numeric",
  },
  any: {
    tsDataType: "any",
    udt_name: "text",
  },
  "any[]": {
    tsDataType: "any",
    udt_name: "text",
  },
  unknown: {
    tsDataType: "any",
    udt_name: "text",
  },
  "unknown[]": {
    tsDataType: "any",
    udt_name: "text",
  },
  Blob: {
    tsDataType: "any",
    udt_name: "bytea",
  },
  "Blob[]": {
    tsDataType: "any",
    udt_name: "bytea",
  },
  Uint8Array: {
    tsDataType: "any",
    udt_name: "bytea",
  },
  "Uint8Array[]": {
    tsDataType: "any",
    udt_name: "bytea",
  },
  FileLike: {
    tsDataType: "any",
    udt_name: "bytea",
  },
  "FileLike[]": {
    tsDataType: "any",
    udt_name: "bytea",
  },
};

const canConvertToNumber = (value: unknown) => {
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "string") return false;
  const trimmedValue = value.trim();
  return trimmedValue !== "" && Number.isFinite(Number(trimmedValue));
};
