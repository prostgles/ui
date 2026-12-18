import type {
  ColumnConfig,
  ColumnConfigWithInfo,
} from "@common/ColumnConfig/ColumnConfig";
import type { TermSearchColumn } from "@common/filterUtils";
import { omitKeys, type ValidatedColumnInfo } from "prostgles-types";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import { getJSONDiffComputedConfig } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { getComputedColumnSelect } from "../../W_Table/tableUtils/getComputedColumnSelect";
import { getColumnsWithInfo } from "../../W_Table/tableUtils/getColumnsWithInfo";

export type SmartSearchColumn = Omit<TermSearchColumn, "mappedKeys"> & {
  tableName: string;
  label: string;
  mapping?: Extract<
    ColumnConfig["format"],
    { type: "Mapped" }
  >["params"]["values"];
  info: Pick<
    ValidatedColumnInfo,
    "name" | "tsDataType" | "udt_name" | "is_pkey"
  >;
};

export const getSmartSearchColumns = (
  tableName: string,
  tables: DBSchemaTableWJoins[],
  columnConfigs: ColumnConfig[],
): SmartSearchColumn[] => {
  return getColumnsWithInfo(tableName, tables, columnConfigs).flatMap(
    (column): SmartSearchColumn[] => {
      if (!column.show) {
        return [];
      }
      const { nested } = column;
      if (nested) {
        const target = nested.path.at(-1);
        if (
          !target ||
          nested.columns.some(
            (child) => child.show && child.computedConfig?.funcDef.isAggregate,
          )
        )
          return [];
        return nested.columns.flatMap((child) => {
          const searchColumn = getSearchColumn(child, target.table, tables);
          if (!searchColumn) return [];
          return [
            {
              ...searchColumn,
              label: `${column.label || column.name}.${searchColumn.label}`,
              path: nested.path,
              filter: nested.detailedFilter,
            },
          ];
        });
      }
      const searchColumn = getSearchColumn(column, tableName, tables);
      return searchColumn ? [searchColumn] : [];
    },
  );
};

const getSearchColumn = (
  column: ColumnConfigWithInfo,
  tableName: string,
  tables: DBSchemaTableWJoins[],
): SmartSearchColumn | undefined => {
  const table = tables.find((table) => table.name === tableName);
  const mapping =
    column.format?.type === "Mapped" ? column.format.params : undefined;
  const info =
    mapping?.column ?
      table?.columns.find(({ name }) => name === mapping.column)
    : column.info;
  if (
    !table ||
    !column.show ||
    (column.computedConfig && !mapping?.column) ||
    !info?.select ||
    !info.filter ||
    info.udt_name === "bytea"
  ) {
    return;
  }
  const computedConfig = getJSONDiffComputedConfig(column, table);
  const snapshotColumns = computedConfig?.args?.$jsonb_diff;
  if (
    snapshotColumns &&
    !Object.values(snapshotColumns).every((name) =>
      table.columns.some((column) => column.name === name && column.filter),
    )
  ) {
    return;
  }
  return {
    name: info.name,
    label: column.label || column.info?.label || column.name,
    tableName,
    info,
    mapping: mapping?.values,
    expression: computedConfig && getComputedColumnSelect(computedConfig),
  };
};

export const getTermSearchColumn = (
  column: SmartSearchColumn,
  term: string,
  matchCase: boolean,
): TermSearchColumn => {
  const result = omitKeys(column, ["tableName", "label", "info", "mapping"]);
  const { prefix, substring } = getMappedMatches(
    column.mapping,
    term,
    matchCase,
  );
  const mappedKeys = [...prefix, ...substring];
  return mappedKeys.length ? { ...result, mappedKeys } : result;
};

export const getMappedMatches = (
  mapping: SmartSearchColumn["mapping"],
  term: string,
  matchCase: boolean,
) => {
  const prefix: string[] = [];
  const substring: string[] = [];
  if (mapping && term) {
    const needle = matchCase ? term : term.toLowerCase();
    for (const [key, { title }] of Object.entries(mapping)) {
      const index = (matchCase ? title : title.toLowerCase()).indexOf(needle);
      if (index === 0) {
        prefix.push(key);
      } else if (index > 0) {
        substring.push(key);
      }
    }
  }
  return { prefix, substring };
};
