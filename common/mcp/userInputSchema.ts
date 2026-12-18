import { envNames } from "../envNames";
import { fixIndent } from "../utils";
import type { JSONB } from "prostgles-types";

const fieldOptions = {
  title: { type: "string", optional: true },
  description: { type: "string", optional: true },
  optional: { type: "boolean", optional: true },
  nullable: { type: "boolean", optional: true },
  defaultValue: { type: "unknown", optional: true },
} as const;

export const workflowInputsDisabled = `Local file and folder inputs require Electron or an administrator-configured ${envNames.workflowInputRoot} directory.`;

export const userInputSchema = {
  optional: true,
  description: fixIndent(`
    Use JSONB fields: { type: "string" }, { type: "number" }, { type: "boolean" }, { type: "Date" }, { enum: ["a", "b"] }, or database lookups.
    Prefer ValueLookup with table and column, TableLookup, and ColumnLookup over unrestricted text. ColumnLookup returns { table, column }. Add [] to lookup types for multiple selections.
    Use table-filter for database filters and file/folder path inputs with accessMode for container mounts. Older input definitions remain supported for saved workflows.
  `),
  record: {
    values: {
      oneOfType: [
        {
          ...fieldOptions,
          type: { enum: ["string", "number", "boolean", "Date"] },
        },
        { ...fieldOptions, enum: "string[]" },
        {
          ...fieldOptions,
          type: { enum: ["ValueLookup", "ValueLookup[]"] },
          table: "string",
          column: "string",
          filter: { record: { values: "unknown" }, optional: true },
          searchColumns: { type: "string[]", optional: true },
        },
        {
          ...fieldOptions,
          type: { enum: ["TableLookup", "TableLookup[]"] },
        },
        {
          ...fieldOptions,
          type: { enum: ["ColumnLookup", "ColumnLookup[]"] },
          filter: {
            optional: true,
            type: {
              table: { type: "string", optional: true },
              tsDataType: { type: "string", optional: true },
              udt_name: { type: "string", optional: true },
            },
          },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["table-column-value"] },
          tableName: "string",
          columnName: "string",
          defaultValue: { type: "any", optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["table-column-values"] },
          tableName: "string",
          columnName: "string",
          defaultValue: { type: "any[]", optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["table-filter"] },
          tableName: "string",
          defaultValue: { record: { values: "any" }, optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["table-column"] },
          tableName: "string",
          defaultValue: { type: "string", optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["table-name"] },
          defaultValue: { type: "string", optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["table-and-column"] },
          defaultValue: {
            type: { tableName: "string", columnName: "string" },
            optional: true,
          },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["enum"] },
          values: "string[]",
          defaultValue: { type: "string", optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["custom"] },
          dataType: { enum: ["string", "number", "boolean", "Date"] },
          defaultValue: { type: "unknown", optional: true },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: { enum: ["folder-path", "file-path", "file-or-folder-path"] },
          accessMode: { enum: ["read", "read-write"] },
        },
        {
          title: "string",
          optional: { type: "boolean", optional: true },
          type: {
            enum: ["folder-paths", "file-paths", "file-or-folder-paths"],
          },
          accessMode: { enum: ["read", "read-write"] },
        },
      ],
    },
  },
} as const;

export type UserInputDefinition = JSONB.GetType<typeof userInputSchema>;
export type UserInputItem = UserInputDefinition[string];
