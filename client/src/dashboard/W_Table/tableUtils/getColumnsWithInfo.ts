import { omitKeys, pickKeys, type ValidatedColumnInfo } from "prostgles-types";
import type { DBSchemaTableWithRenderInfo } from "src/dashboard/Dashboard/getTables";
import {
  MAX_NESTED_JOIN_DEPTH,
  type ColumnConfig,
  type ColumnConfigWithInfo,
} from "@common/ColumnConfig/ColumnConfig";
import { resolveTableColumns } from "./resolveTableColumns";

export const getColumnsWithInfo = (
  tableName: string,
  tables: DBSchemaTableWithRenderInfo[],
  cols: ColumnConfig[] | null | undefined,
  {
    maxReferenceDepth = 1,
    joinDepth = 0,
    showAllColumns = false,
  }: {
    maxReferenceDepth?: number;
    joinDepth?: number;
    showAllColumns?: boolean;
  } = {},
): ColumnConfigWithInfo[] => {
  const table = tables.find((t) => t.name === tableName);
  if (!table) return [];
  const tableColumns = table.columns.slice(0);
  const isAdditionalComputed = (
    computedConfig: ColumnConfigWithInfo["computedConfig"],
  ) => computedConfig && !computedConfig.isColumn;

  const getColumnWithInfo = (
    c: ColumnConfig & Pick<ColumnConfigWithInfo, "defaultConfig">,
  ): ColumnConfigWithInfo => {
    const { computedConfig, nested } = c;
    const tableColumnName =
      nested || isAdditionalComputed(c.computedConfig) ? undefined : (
        (computedConfig?.column ?? c.name)
      );

    const tableColumn =
      tableColumnName ?
        tableColumns.find(
          ({ select, name }) => select && name === tableColumnName,
        )
      : undefined;

    const columnDataType: Pick<ValidatedColumnInfo, "tsDataType" | "udt_name"> =
      nested ? NESTED_DATA_TYPE : (
        pickKeys(
          c.computedConfig ??
            tableColumn ?? { tsDataType: "any", udt_name: "jsonb" },
          ["tsDataType", "udt_name"],
        )
      );

    const defaultConfig = c.defaultConfig && getColumnWithInfo(c.defaultConfig);
    const fallbackColumn =
      nested?.fallbackColumn ?
        getColumnWithInfo({ name: nested.fallbackColumn })
      : undefined;
    return {
      ...c,
      ...columnDataType,
      format: c.format ?? tableColumn?.renderAs,
      style: c.style ?? tableColumn?.style,
      fallbackColumn: fallbackColumn?.info && fallbackColumn,
      nested:
        nested &&
        (nested === c.defaultConfig?.nested ?
          defaultConfig?.nested
        : {
            ...nested,
            columns: getColumnsWithInfo(
              nested.path.at(-1)!.table,
              tables,
              nested.columns,
              {
                maxReferenceDepth,
                joinDepth: joinDepth + 1,
              },
            ),
          }),
      info: tableColumn && omitKeys(tableColumn, ["renderAs", "style"]),
      defaultConfig,
    };
  };
  const columns = resolveTableColumns(
    table,
    tables,
    cols,
    joinDepth < maxReferenceDepth,
    MAX_NESTED_JOIN_DEPTH - joinDepth,
    showAllColumns,
  )
    .map(getColumnWithInfo)
    .filter((c) => {
      /** Remove dropped columns */
      if (
        c.nested &&
        !tables.some((table) => table.name === c.nested?.path.at(-1)?.table)
      ) {
        return false;
      }
      if (
        c.computedConfig?.column &&
        !tableColumns.some(
          ({ name, select }) => select && name === c.computedConfig?.column,
        )
      ) {
        return false;
      }
      if (
        !c.computedConfig &&
        !c.info &&
        !c.nested &&
        c.format?.type !== "Action" &&
        c.format?.type !== "ActionColumns"
      ) {
        return false;
      }
      return true;
    });

  return structuredClone(columns).filter((c) => !c.info || c.info.select);
};

export const NESTED_DATA_TYPE: Pick<
  ValidatedColumnInfo,
  "tsDataType" | "udt_name"
> = {
  tsDataType: "any[]",
  udt_name: "jsonb",
};
