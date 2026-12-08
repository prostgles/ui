import { isDefined, type SQLHandler } from "prostgles-types";
import type { DBSchemaTablesWJoins } from "../../Dashboard/dashboardUtils";
import type { GeoJSONFeature } from "../../Map/DeckGLMap";
import { isGeoCol } from "../../W_Table/TableMenu/getChartCols";
import type { LayerSQL } from "../W_Map";
import type { MapHoverField } from "../onMapHover";
import { getMapKeyColumns, MAP_SELECT_COLUMNS } from "./getMapData";

type SQLMapIdentity = (string | null)[];
export type SQLMapProperties = {
  type: "sql";
  i: SQLMapIdentity;
  getHoverRows: (identity: SQLMapIdentity) => Promise<MapHoverField[][]>;
};

export const getSQLMapData = async (
  { sql, withStatement, parameters, geomColumn }: LayerSQL,
  sqlHandler: SQLHandler,
  tables: DBSchemaTablesWJoins,
  limit: number,
) => {
  const from = `FROM (\n${sql}\n) AS map_result`;
  const { fields } = await sqlHandler(
    `${withStatement} SELECT * ${from} LIMIT 0`,
    parameters,
  );
  /* Positional aliases also work when a join returns two columns with the same name. */
  const columns = fields.map((field, index) => ({
    ...field,
    ref: `c${index}`,
  }));
  const aliases = columns.map(({ ref }) => ref).join(", ");
  const geometry = columns.find(({ name }) => name === geomColumn)?.ref;
  if (!geometry)
    throw new Error(`Map column ${geomColumn} is missing from the SQL result`);
  const keys = tables.flatMap((table) => {
    const projected = columns.filter((column) => column.tableID === table.oid);
    if (!projected.length) return [];
    const projectedNames = new Set(
      projected.map(({ columnName }) => columnName).filter(isDefined),
    );
    const keyColumns = getMapKeyColumns(table, projectedNames);
    return projected.flatMap(({ columnName, ref }) =>
      keyColumns.some(({ name }) => name === columnName) ? [ref] : [],
    );
  });
  /* A join can repeat a key beyond the plot limit. Keep the plotted geometry in the lookup. */
  const identityColumns = [...keys, `md5(ST_AsEWKB(${geometry}::geometry))`];
  const source = `${from}(${aliases})`;
  const query = `${withStatement}
    SELECT ARRAY[${identityColumns.map((column) => `${column}::text`).join(", ")}] AS ${MAP_SELECT_COLUMNS.idObj},
      ST_AsGeoJSON(ST_SetSRID(${geometry}::geometry, 4326))::json AS ${MAP_SELECT_COLUMNS.geoJson}
    ${source} LIMIT ${limit}`;
  const rows = await sqlHandler(query, parameters, { returnType: "rows" });
  const preview = columns.filter((column) => !isGeoCol(column));
  const getHoverRows: SQLMapProperties["getHoverRows"] = async (identity) => {
    if (!preview.length) return [];
    const args = { ...parameters };
    const predicates = identityColumns.map((column, index) => {
      const value = identity[index];
      if (value === null) return `${column} IS NULL`;
      let param = `mapKey${index}`;
      while (Object.hasOwn(args, param)) param += "_";
      args[param] = value;
      return `${column} = \${${param}}`;
    });
    const matches = await sqlHandler(
      `${withStatement} SELECT ${preview.map(({ ref }) => ref).join(", ")} ${source}
      WHERE ${predicates.join(" AND ")} LIMIT 2`,
      args,
      { returnType: "rows" },
    );
    return matches.map((row) =>
      preview.map(({ name, ref }): MapHoverField => [name, row[ref]]),
    );
  };
  return rows.map(
    ({
      [MAP_SELECT_COLUMNS.idObj]: i,
      [MAP_SELECT_COLUMNS.geoJson]: l,
    }): SQLMapProperties & { l: GeoJSONFeature["geometry"] | null } => ({
      l,
      i,
      type: "sql",
      getHoverRows,
    }),
  );
};
