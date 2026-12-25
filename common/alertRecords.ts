import { includes, type DBSchemaTable, type JSONB } from "prostgles-types";
import { getTableIdentityColumnGroups } from "./getTableIdentityColumnGroups";

const keyTypes = ["string", "number", "boolean"] as const;
export const MAX_ALERT_RECORDS = 1_000;

const alertRecordKeysSchema = {
  type: {
    table: "string",
    keys: {
      arrayOf: {
        record: { values: { oneOf: keyTypes } },
      },
    },
  },
} as const satisfies JSONB.FieldType;

export const alertRecordsSchema = {
  oneOf: [alertRecordKeysSchema, { type: { recordLimit: "integer" } }],
} as const satisfies JSONB.FieldType;

export type AlertRecords = JSONB.GetType<typeof alertRecordKeysSchema>;
export type AlertRecordData = JSONB.GetType<typeof alertRecordsSchema>;

export const getAlertKeyColumns = (table: DBSchemaTable) => {
  const primaryKey = table.columns.filter((column) => column.is_pkey);
  /* The recipient's schema may only expose part of a composite key. */
  return getTableIdentityColumnGroups(table).find(
    ({ columns }) =>
      columns.length === primaryKey.length &&
      columns.every(
        ({ is_pkey, tsDataType }) => is_pkey && includes(keyTypes, tsDataType),
      ),
  )?.names;
};
