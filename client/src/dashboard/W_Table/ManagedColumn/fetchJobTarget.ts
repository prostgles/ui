import type { jobTargetColumns } from "@common/managedTableSchema";
import { pickKeys, stableStringify, type JobRecord } from "prostgles-types";
import type { Prgl } from "src/App";
import type { DBSchemaTableWithRenderInfo } from "../../Dashboard/getTables";
import { getColumnsWithInfo } from "../tableUtils/getColumnsWithInfo";
import { getReferenceDisplay } from "../tableUtils/getReferenceColumn";
import { getTableSelect } from "../tableUtils/getTableSelect";

type TargetKey = JobRecord[typeof jobTargetColumns.key];
type Batch = {
  keys: Map<string, TargetKey>;
  display: ReturnType<typeof getJobTargetDisplay>;
  rows: Promise<Map<string, Record<string, unknown>>>;
};

const pending = new WeakMap<DBSchemaTableWithRenderInfo, Batch>();

export const fetchJobTarget = async (
  table: DBSchemaTableWithRenderInfo,
  key: TargetKey,
  { tables, db, methods }: Pick<Prgl, "tables" | "db" | "methods">,
) => {
  const find = db[table.name]?.find;
  const primaryKey = table.columns.filter((column) => column.is_pkey);
  if (
    !find ||
    !primaryKey.length ||
    primaryKey.length !== Object.keys(key).length ||
    primaryKey.some(
      ({ name, select, filter }) => !select || !filter || key[name] == null,
    )
  ) {
    return;
  }

  /* Collect the cells mounted together before querying this target table. */
  let batch = pending.get(table);
  if (!batch) {
    const keys = new Map<string, TargetKey>();
    const display = getJobTargetDisplay(table, tables);
    const rows = Promise.resolve().then(async () => {
      pending.delete(table);
      const filter = { $or: Array.from(keys.values()) };
      const names = primaryKey.map(({ name }) => name);
      const select = Object.fromEntries(
        names.map((name) => [name, 1 as const]),
      );
      if (display) {
        const query = await getTableSelect(
          { table_name: table.name, columns: display.columns },
          tables,
          db,
          filter,
          true,
          methods,
          { columns: display.columns, joinDepth: 1 },
        );
        Object.assign(select, query.select);
      }
      const targets = await find(filter, { select, limit: keys.size });
      return new Map(
        targets.map((row) => [stableStringify(pickKeys(row, names)), row]),
      );
    });
    batch = { keys, display, rows };
    pending.set(table, batch);
  }
  const id = stableStringify(key);
  batch.keys.set(id, key);
  const row = (await batch.rows).get(id);
  return row && { row, display: batch.display };
};

export const getJobTargetDisplay = (
  table: DBSchemaTableWithRenderInfo,
  tables: Prgl["tables"],
) => {
  const display = getReferenceDisplay(table);
  if (!display) {
    return;
  }
  const columns = getColumnsWithInfo(table.name, tables, display.columns, {
    joinDepth: 1,
  }).filter(({ show }) => show);
  return { ...display, columns };
};
