import { getAlertKeyColumns, type AlertRecords } from "@common/alertRecords";
import {
  getKeys,
  isEmpty,
  isObject,
  omitKeys,
  pickKeys,
  type AnyObject,
  type DBSchemaTable,
} from "prostgles-types";

export const getAlertRecordSelection = (
  table: DBSchemaTable,
  select: unknown,
) => {
  const primaryKey = getAlertKeyColumns(table);
  if (!primaryKey) {
    return;
  }

  /* Only extend plain column lists. Adding a key to an aggregate changes the result. */
  const included = (value: unknown) => value === 1 || value === true;
  const fields = isObject(select) && !isEmpty(select) ? select : undefined;
  const columns =
    Array.isArray(select) && select.every((name) => typeof name === "string") ?
      select
    : fields && Object.values(fields).every(included) ? getKeys(fields)
    : undefined;
  const includeUnlisted =
    fields &&
    (included(fields["*"]) ||
      Object.values(fields).every((value) => value === 0 || value === false));
  const hasKey =
    select === "*" ||
    (fields &&
      primaryKey.every((name) =>
        Object.hasOwn(fields, name) ? included(fields[name]) : includeUnlisted,
      ));
  if (!columns && !hasKey) {
    return;
  }
  const added =
    hasKey ? [] : primaryKey.filter((name) => !columns?.includes(name));
  const keys = new Map<AnyObject, AlertRecords["keys"][number]>();
  return {
    select: columns && added.length ? [...columns, ...added] : undefined,
    /* Templates and deduplication must only see the rule's original selection. */
    project: (row: AnyObject) => {
      const projected = added.length ? omitKeys(row, added) : row;
      keys.set(projected, pickKeys(row, primaryKey));
      return projected;
    },
    getKey: (row: AnyObject) => {
      const key = keys.get(row);
      if (!key) {
        throw new Error("Missing record key for alert row");
      }
      return key;
    },
  };
};
