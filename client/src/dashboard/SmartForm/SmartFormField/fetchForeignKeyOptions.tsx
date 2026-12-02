import type { FileTable } from "@common/utils";
import { MediaViewer } from "@components/MediaViewer/MediaViewer";
import type { FullOption, OptionKey } from "@components/Select/Select";
import type { LookupOptions } from "@components/Select/LookupSelect";
import { SvgIconFromURL } from "@components/SvgIcon";
import {
  _PG_numbers,
  includes,
  isDefined,
  isEmpty,
  type AnyObject,
  type ValidatedColumnInfo,
} from "prostgles-types";
import React from "react";
import type { Prgl } from "src/App";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import type { SmartFormFieldForeignKeyProps } from "./SmartFormFieldForeignKey";
import type { TableHandlerClient } from "prostgles-client";

type FetchForeignKeyOptionsArgs = Pick<
  SmartFormFieldForeignKeyProps,
  "column" | "db" | "row" | "table" | "tables"
> & {
  term: string;
};

type GetRootFkeyTableArgs = Pick<
  FetchForeignKeyOptionsArgs,
  "table" | "tables" | "db"
> & {
  prevPath: { tableName: string; on: [string, string][] }[];
  columnName: string;
};

export const fetchForeignKeyOptions = async ({
  column,
  table,
  db,
  tables,
  row,
  term,
}: FetchForeignKeyOptionsArgs): Promise<
  LookupOptions<FullOption<OptionKey>>
> => {
  const rootFkeyTable = getFtableSearchOpts({
    column,
    table,
    tables,
    db,
    term,
    row,
  });

  if (!rootFkeyTable) {
    const options = await fetchSearchResults({
      mainColumn: column.name,
      textColumn: undefined,
      db,
      table,
      term,
      filter: undefined,
    });
    return { options, canAutofill: false };
  }

  const { filterFilterWithoutCurrentValue } = rootFkeyTable;
  const result = await fetchSearchResults({
    ...rootFkeyTable,
    db,
    term,
    filter: filterFilterWithoutCurrentValue,
  });

  /** We must add current value */
  const currentValue = row?.[column.name];

  const isNumericSoMightBeString = includes(_PG_numbers, column.udt_name);
  if (
    row &&
    isDefined(currentValue) &&
    currentValue !== null &&
    !result.some((o) =>
      isNumericSoMightBeString ? o.key == currentValue : o.key === currentValue,
    )
  ) {
    const [currentValueOption] = await fetchSearchResults({
      ...rootFkeyTable,
      db,
      term: "",
      filter: {
        [rootFkeyTable.mainColumn]: currentValue,
      },
    });
    if (currentValueOption) {
      result.unshift(currentValueOption);
    }
  }

  return { options: result, canAutofill: column.references.length === 1 };
};

/**
 * Given a column that is a foreign key, we want to find the best table from the reference chain to extract a suitable text column to help the user
 * pick a value from the foreign table.
 */
const getRootFkeyTable = ({
  tables,
  columnName,
  table,
  db,
  prevPath = [],
}: GetRootFkeyTableArgs):
  | undefined
  | (Pick<GetRootFkeyTableArgs, "table" | "prevPath"> & {
      column: ValidatedColumnInfo;
      bestTextCol: string | undefined;
      table: DBSchemaTableWJoins;
    }) => {
  const column = table.columns.find((c) => c.name === columnName);
  if (!column || (prevPath.length && !db[table.name]?.find)) return;
  const getCurrentTarget = () => {
    if (!prevPath.length) return;
    const bestTextCols = getBestTextColumns(
      table,
      prevPath.flatMap(({ on }) => on.map((o) => o[1])),
    ).map((c) => c.name);
    return {
      column,
      table,
      prevPath,
      bestTextCol: bestTextCols[0],
    };
  };
  if (prevPath.length && (column.is_pkey || !column.references?.length)) {
    return getCurrentTarget();
  }
  const fcolsInfo =
    column.references
      ?.map((fk) => {
        if (prevPath.some((p) => p.tableName === fk.ftable)) return;
        const fcol = fk.fcols[fk.cols.indexOf(column.name)];
        if (!fcol) return;
        return {
          ftable: fk.ftable,
          fcol,
          on: fk.cols.map(
            (col, i) => [col, fk.fcols[i]!] satisfies [string, string],
          ),
        };
      })
      .filter(isDefined) ?? [];

  const referencedTarget = fcolsInfo
    .flatMap((fcolInfo) => {
      const ftable = tables.find((t) => t.name === fcolInfo.ftable);
      if (!ftable) return;
      const res = getRootFkeyTable({
        tables,
        columnName: fcolInfo.fcol,
        table: ftable,
        prevPath: [
          ...prevPath,
          { on: fcolInfo.on, tableName: fcolInfo.ftable },
        ],
        db,
      });
      return res;
    })
    .find((d) => d);
  return referencedTarget ?? getCurrentTarget();
};

const getFtableSearchOpts = ({
  column,
  table,
  db,
  tables,
  row,
}: FetchForeignKeyOptionsArgs) => {
  const rootFkeyTable = getRootFkeyTable({
    columnName: column.name,
    prevPath: [],
    table,
    tables,
    db,
  });
  if (!rootFkeyTable) return;

  let filterFilterWithoutCurrentValue = {};

  const tableJoin = rootFkeyTable.prevPath[0];

  /**
   * If we have a current row AND the fkey relationship is on multiple columns we add other column values into the filter
   */
  if (
    tableJoin &&
    (tableJoin.on.length > 1 || rootFkeyTable.prevPath.length > 1)
  ) {
    const nextTableFilter = {};
    tableJoin.on.forEach(([col, fcol]) => {
      if (col !== column.name && row?.[col] != null) {
        nextTableFilter[fcol] = row[col];
      }
    });
    const tableName = table.name;
    const path = rootFkeyTable.prevPath
      .map((p, i) => {
        return {
          ...p,
          on: [Object.fromEntries(p.on.map(([col, fcol]) => [fcol, col]))],
          tableName: rootFkeyTable.prevPath[i - 1]?.tableName ?? tableName,
        };
      })
      .reverse()
      .map((p) => ({ table: p.tableName, on: p.on }));

    filterFilterWithoutCurrentValue =
      path.length > 1 ?
        {
          $existsJoined: {
            path: path.slice(0, -1),
            filter: nextTableFilter,
          },
        }
      : nextTableFilter;
  }
  return {
    mainColumn: rootFkeyTable.column.name,
    textColumn: rootFkeyTable.bestTextCol,
    table: rootFkeyTable.table,
    filterFilterWithoutCurrentValue,
  };
};

type Args = {
  term: string;
  mainColumn: string;
  textColumn: string | undefined;
  searchColumns?: string[];
  limit?: number;
  table: DBSchemaTableWJoins;
  filter: AnyObject | undefined;
  db: Prgl["db"];
};
export const fetchSearchResults = async ({
  mainColumn,
  textColumn,
  db,
  filter,
  table,
  term,
  searchColumns,
  limit = OPTIONS_LIMIT,
}: Args): Promise<FullOption<OptionKey>[]> => {
  const { name: tableName, rowIconColumn, isFileTable } = table;
  const fileUrl = isFileTable ? "url" : undefined;
  const extraColumns =
    rowIconColumn ? [rowIconColumn]
    : fileUrl ? [fileUrl]
    : [];
  const tableHandler = db[tableName] as TableHandlerClient | undefined;
  if (!tableHandler?.find) return [];
  const filterColumns = [mainColumn, textColumn].filter(isDefined);
  const termColumns = searchColumns ?? filterColumns;

  const finalFilter = getLookupSearchFilter(term, termColumns, filter);

  const res = await tableHandler.find(finalFilter, {
    select: Array.from(new Set([...filterColumns, ...extraColumns])),
    groupBy: true,
    limit,
  });
  return res.map((row) => {
    const rowIconSrc = rowIconColumn && row[rowIconColumn];
    const label = textColumn ? (row[textColumn] ?? undefined) : undefined;
    return {
      leftContent:
        rowIconSrc ?
          <SvgIconFromURL
            className="mr-p5 text-0"
            url={rowIconSrc}
            style={{
              width: "24px",
              height: "24px",
            }}
          />
        : fileUrl ?
          <MediaViewer
            {...(typeof row.id === "string" ?
              { fileId: row.id }
            : { url: row[fileUrl] })}
            variant="thumbnail"
            style={{
              marginRight: "1em",
              maxHeight: "80px",
              maxWidth: "80px",
              pointerEvents: "none",
              alignSelf: "center",
            }}
          />
        : null,
      key: row[mainColumn],
      label,
      subLabel: isDefined(label) ? row[mainColumn]?.toString() : undefined,
    } satisfies FullOption<OptionKey>;
  });
};

const isTextColumn = (col: ValidatedColumnInfo) =>
  (["text", "varchar", "citext", "char"] as const).some(
    (textType) => textType === col.udt_name,
  );

/**
 * When a non-text column is referencing another table,
 * we want to try and show the most representative text column of that table
 * to make it easier for the user to pick a value
 */
export const getBestTextColumns = (
  table: DBSchemaTableWJoins,
  excludeCols: string[],
) => {
  if (table.card?.headerColumn) {
    const column = table.columns.find(
      (c) => c.name === table.card?.headerColumn,
    );
    if (column && isTextColumn(column) && !excludeCols.includes(column.name)) {
      return [column];
    }
  }
  if (table.isFileTable) {
    return table.columns.filter((c) =>
      includes(["original_name"] satisfies (keyof FileTable)[], c.name),
    );
  }
  const nonSelectableNullableTextCols = table.columns
    .filter(isTextColumn)
    .filter((c) => c.select && !excludeCols.includes(c.name));
  const hasNonNullableTextCol = nonSelectableNullableTextCols.some(
    (c) => !c.is_nullable,
  );
  const fTableTextColumns = nonSelectableNullableTextCols
    .filter(
      (c) =>
        /** Allow non nullable text cols if we don't have other options */
        !hasNonNullableTextCol || !c.is_nullable,
    )
    .map((column) => {
      const shortestUnique = table.uniqueColumnGroups
        ?.filter((g) => g.includes(column.name))
        .sort((a, b) => a.length - b.length)[0];
      return {
        column,
        shortestUnique,
        shortestUniqueLength: shortestUnique?.length ?? 100,
      };
    })
    .sort((a, b) => a.shortestUniqueLength - b.shortestUniqueLength);
  return fTableTextColumns.map((c) => c.column);
};

export const getLookupSearchFilter = (
  term: string,
  columns: string[],
  filter: AnyObject | undefined,
) => {
  const termFilter =
    term ?
      { $or: columns.map((column) => ({ [column]: { $ilike: `%${term}%` } })) }
    : undefined;
  return { $and: [filter, termFilter].filter((value) => !isEmpty(value)) };
};

export const OPTIONS_LIMIT = 20;
