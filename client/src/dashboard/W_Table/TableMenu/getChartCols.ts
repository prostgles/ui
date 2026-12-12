import type { ParsedJoinPath, ValidatedColumnInfo } from "prostgles-types";
import { isDefined } from "../../../utils/utils";
import type {
  DBSchemaTableWJoins,
  DBSchemaTablesWJoins,
  WindowSyncItem,
} from "../../Dashboard/dashboardUtils";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import type { ChartableSQL } from "../../W_SQL/getChartableSQL";
import { getAllJoins } from "../ColumnMenu/JoinPathSelectorV2";
import { getColumnsWithInfo } from "../tableUtils/getColumnsWithInfo";
import { getJoinPathError } from "../tableUtils/getJoinPaths";

export type ColInfo = Pick<
  ValidatedColumnInfo,
  "name" | "udt_name" | "is_pkey"
>;
type JoinedChartColumn = {
  key: string;
  type: "joined";
  label: string;
  displayLabel: string;
  path: ParsedJoinPath[];
  otherColumns: ColInfo[];
} & ColInfo;

type NormalChartColumn = {
  key: string;
  type: "normal";
  otherColumns: ColInfo[];
} & ColInfo;

export type ChartColumn = JoinedChartColumn | NormalChartColumn;
export const isGeoCol = (c: Pick<ColInfo, "udt_name">) =>
  ["geography", "geometry"].includes(c.udt_name);
export const isDateCol = (c: ColInfo) =>
  c.udt_name.startsWith("timestamp") || c.udt_name === "date";

export const getChartColumnLabel = (
  table: DBSchemaTableWJoins | undefined,
  name: string,
) => table?.columns.find((column) => column.name === name)?.label || name;

type Args =
  | {
      type: "table";
      w: WindowData<"table"> | WindowSyncItem<"table">;
      tables: DBSchemaTablesWJoins;
    }
  | {
      type: "sql";
      w: WindowData<"sql"> | WindowSyncItem<"sql">;
      chartableSQL: ChartableSQL;
    };
export const getChartCols = (
  args: Args,
): {
  geoCols: ChartColumn[];
  dateCols: ChartColumn[];
  barCols: ChartColumn[];
  sql?: string;
  withStatement?: string;
} => {
  if (args.type === "sql") {
    return args.chartableSQL;
  }
  const { w, tables } = args;

  const getOtherCols = (cols: ValidatedColumnInfo[]): ColInfo[] =>
    cols.toSorted((b, a) => {
      /** Sort primary keys down */
      return (
        Number(b.is_pkey || false) - Number(a.is_pkey || false) ||
        (b.references?.length ?? 0) - (a.references?.length ?? 0)
      );
    });

  const allJoins = getAllJoins({
    tableName: w.table_name,
    tables,
    value: undefined,
  }).allJoins.filter(
    (join) => !getJoinPathError(tables, w.table_name, join.path),
  );
  const dateColsJoined = allJoins
    .flatMap((j) =>
      j.table.columns.filter(isDateCol).map(
        (c) =>
          ({
            key: `${j.label}.${c.name}`,
            type: "joined",
            ...j,
            is_pkey: c.is_pkey,
            label: j.label,
            name: c.name,
            udt_name: c.udt_name,
            otherColumns: getOtherCols(j.table.columns),
          }) satisfies ChartColumn,
      ),
    )
    .filter(isDefined);
  const geoColsJoined = allJoins
    .flatMap((j) =>
      j.table.columns.filter(isGeoCol).map(
        (c) =>
          ({
            key: `${j.label}.${c.name}`,
            type: "joined",
            ...j,
            is_pkey: c.is_pkey,
            name: c.name,
            label: j.label,
            udt_name: c.udt_name,
            otherColumns: getOtherCols(j.table.columns),
          }) satisfies ChartColumn,
      ),
    )
    .filter(isDefined);

  const cols = getColumnsWithInfo(w.table_name, tables, w.columns).map((c) => ({
    ...c,
    is_pkey: Boolean(c.info?.is_pkey),
  }));

  const windowDateCols: ChartColumn[] = cols.filter(isDateCol).map((c) => ({
    ...c,
    key: c.name,
    type: "normal",
    otherColumns: getOtherCols(
      tables.find((t) => t.name === w.table_name)?.columns || [],
    ),
  }));
  const windowGeoCols: ChartColumn[] = cols.filter(isGeoCol).map((c) => ({
    ...c,
    key: c.name,
    type: "normal",
    otherColumns: getOtherCols(
      tables.find((t) => t.name === w.table_name)?.columns || [],
    ),
  }));

  const dateCols: ChartColumn[] = [...windowDateCols, ...dateColsJoined];
  const geoCols: ChartColumn[] = [...windowGeoCols, ...geoColsJoined];
  const barCols: ChartColumn[] = cols.map((c) => ({
    ...c,
    key: c.name,
    type: "normal",
    otherColumns: getOtherCols(
      tables.find((t) => t.name === w.table_name)?.columns || [],
    ),
  }));

  return {
    dateCols,
    geoCols,
    barCols,
  };
};
