import { getEntries } from "@common/utils";
import { pickKeys, type JSONB, type PrimitiveTypeMap } from "prostgles-types";
import type { AppContextProps } from "src/App";

export type JSONBExample = {
  label: string;
  schema: JSONB.FieldTypeObj;
  value: unknown;
};

export const getJSONBExamples = (
  user: AppContextProps["user"],
): JSONBExample[] => {
  const userRow = user && pickKeys(user, ["id", "username", "type"]);
  const primitiveValues: Record<keyof PrimitiveTypeMap, unknown> = {
    string: "Example text",
    number: 12.5,
    integer: 0,
    boolean: false,
    Date: "2026-01-15",
    time: "09:30",
    timestamp: "2026-01-15T09:30",
    any: "Any value",
    unknown: "Unknown value",
    Uint8Array: new Uint8Array([65, 66]),
    Blob: new Blob(["Example"]),
    FileLike: {
      name: "example.txt",
      type: "text/plain",
      data: new Uint8Array([65]),
    },
  };
  const userSearch = {
    table: "users",
    searchColumns: ["username"],
  };

  return [
    ...getEntries(primitiveValues).flatMap(([type, value]): JSONBExample[] => [
      { label: type, schema: { type, title: type }, value },
      {
        label: `${type}[]`,
        schema: { type: `${type}[]`, title: `${type}[]` },
        value: [value],
      },
    ]),
    {
      label: "Required · empty",
      schema: {
        type: "string",
        title: "Required text",
        description: "A required field with no value.",
      },
      value: undefined,
    },
    {
      label: "Optional · unset",
      schema: { type: "string", title: "Optional text", optional: true },
      value: undefined,
    },
    {
      label: "Nullable · null",
      schema: { type: "string", title: "Nullable text", nullable: true },
      value: null,
    },
    {
      label: "Optional and nullable · populated",
      schema: {
        type: "string",
        title: "Optional nullable text",
        optional: true,
        nullable: true,
      },
      value: "Clear or set to null",
    },
    {
      label: "Enum",
      schema: { title: "Status", enum: ["Draft", "Review", "Published"] },
      value: "Review",
    },
    {
      label: "Allowed values · single",
      schema: { title: "Priority", type: "integer", allowedValues: [0, 1, 2] },
      value: 0,
    },
    {
      label: "Allowed values · multiple",
      schema: {
        title: "Tags",
        type: "string[]",
        allowedValues: ["Design", "Development", "Review"],
      },
      value: ["Design", "Review"],
    },
    ...(["string", "string[]"] as const).map((type): JSONBExample => ({
      label: `Labeled options · ${type}`,
      schema: {
        type,
        title: "Status",
        allowedValues: [
          { value: "draft", label: "Draft", subLabel: "Work in progress" },
          {
            value: "published",
            label: "Published",
            subLabel: "Ready to share",
          },
        ],
      },
      value: type === "string" ? "draft" : ["draft", "published"],
    })),
    {
      label: "One of · described options",
      schema: {
        title: "Visibility",
        oneOf: [
          { enum: ["private"], description: "Only you can view this" },
          { enum: ["shared"], description: "Visible to the team" },
        ],
      },
      value: "private",
    },
    {
      label: "Object · nested and optional fields",
      schema: {
        type: {
          name: "string",
          enabled: "boolean",
          address: { type: { city: "string", postcode: "string" } },
          notes: { type: "string", optional: true },
          details: { type: { owner: "string" }, optional: true },
        },
      },
      value: {
        name: "Example",
        enabled: true,
        address: { city: "London", postcode: "SW1A 1AA" },
      },
    },
    {
      label: "Object · optional populated",
      schema: {
        optional: true,
        type: { name: "string", notes: { type: "string", optional: true } },
      },
      value: { name: "Example", notes: "Optional field is present" },
    },
    {
      label: "One of type · object variants",
      schema: {
        oneOfType: [
          { kind: { enum: ["email"] }, address: "string" },
          { kind: { enum: ["webhook"] }, url: "string", retries: "integer" },
        ],
      },
      value: { kind: "email", address: "review@example.com" },
    },
    {
      label: "Array of · primitives",
      schema: { title: "Names", arrayOf: "string" },
      value: ["Alex", "Sam"],
    },
    {
      label: "Array of · nested schema",
      schema: {
        title: "Groups",
        arrayOf: { type: { name: "string", active: "boolean" } },
      },
      value: [{ name: "Reviewers", active: true }],
    },
    {
      label: "Array of type · objects",
      schema: {
        title: "Tasks",
        arrayOfType: { name: "string", done: "boolean" },
      },
      value: [{ name: "Review controls", done: false }],
    },
    {
      label: "Array of · empty",
      schema: { title: "Items", arrayOf: "string" },
      value: [],
    },
    {
      label: "Record · typed values",
      schema: { record: { values: "string" } },
      value: { environment: "Development", owner: "Review team" },
    },
    {
      label: "Record · nested values",
      schema: {
        record: { values: { type: { enabled: "boolean", limit: "integer" } } },
      },
      value: { previews: { enabled: true, limit: 10 } },
    },
    {
      label: "Record · empty",
      schema: { record: {} },
      value: {},
    },
    ...(["RowLookup", "RowLookup[]"] as const).map((type): JSONBExample => ({
      label: type,
      schema: {
        ...userSearch,
        type,
        title: "User",
        displayColumns: ["username"],
      },
      value:
        type === "RowLookup" ? userRow
        : userRow ? [userRow]
        : [],
    })),
    ...(["ValueLookup", "ValueLookup[]"] as const).flatMap(
      (type): JSONBExample[] => [
        {
          label: `${type} · title`,
          schema: { type, title: "User ID", table: "users", column: "id" },
          value:
            type === "ValueLookup" ? user?.id
            : user ? [user.id]
            : [],
        },
        {
          label: `${type} · search`,
          schema: {
            ...userSearch,
            type,
            title: "Username",
            column: "username",
          },
          value:
            type === "ValueLookup" ? user?.username
            : user ? [user.username]
            : [],
        },
        {
          label: `${type} · select`,
          schema: {
            type,
            title: "User type",
            table: "users",
            column: "type",
            optional: true,
            nullable: true,
          },
          value:
            type === "ValueLookup" ? user?.type
            : user ? [user.type]
            : [],
        },
      ],
    ),
    {
      label: "RowLookup · title",
      schema: { type: "RowLookup", title: "User", table: "users" },
      value: user && pickKeys(user, ["id"]),
    },
    {
      label: "RowLookup · incomplete key",
      schema: { type: "RowLookup", title: "User", table: "users" },
      value: user && pickKeys(user, ["username"]),
    },
    {
      label: "ValueLookup · filtered",
      schema: {
        ...userSearch,
        type: "ValueLookup",
        title: "Current username",
        column: "username",
        filter: { id: user?.id },
      },
      value: undefined,
    },
    {
      label: "TableLookup",
      schema: { type: "TableLookup", title: "State table" },
      value: "users",
    },
    {
      label: "TableLookup[]",
      schema: { type: "TableLookup[]", title: "State tables" },
      value: ["users", "connections"],
    },
    {
      label: "ColumnLookup",
      schema: { type: "ColumnLookup", title: "State column" },
      value: { table: "users", column: "username" },
    },
    {
      label: "ColumnLookup[] · filtered",
      schema: {
        type: "ColumnLookup[]",
        title: "User text columns",
        filter: { table: "users", tsDataType: "string" },
      },
      value: [{ table: "users", column: "username" }],
    },
  ];
};
