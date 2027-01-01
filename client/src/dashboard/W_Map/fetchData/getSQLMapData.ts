import {
  _PG_numbers_str,
  includes,
  isDefined,
  type SQLHandler,
} from "prostgles-types";
import type { DBSchemaTablesWJoins } from "../../Dashboard/dashboardUtils";
import type { GeoJSONFeature } from "../../Map/DeckGLMap";
import { isGeoCol } from "../../W_Table/TableMenu/getChartCols";
import type { LayerSQL } from "../W_Map";
import type { MapHoverField } from "../onMapHover";
import {
  getMapKeyColumns,
  getMapPropertyColumns,
  MAP_SELECT_COLUMNS,
  type MapFeatureAttributes,
} from "./getMapData";

type SQLMapIdentity = (string | null)[];
export type SQLMapProperties = {
  type: "sql";
  i: SQLMapIdentity;
  getHoverRows: (identity: SQLMapIdentity) => Promise<MapHoverField[][]>;
} & MapFeatureAttributes;

export const getSQLMapData = async (
  layer: LayerSQL,
  sqlHandler: SQLHandler,
  tables: DBSchemaTablesWJoins,
  limit: number,
) => {
  const { withStatement, parameters, geomColumn } = layer;
  const { columns, source } = await getSQLMapSource(layer, sqlHandler);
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
  const propertyColumns = getMapPropertyColumns(layer)
    .map((name) => columns.find((column) => column.name === name))
    .filter(isDefined);
  const propertyRefs = propertyColumns.map(({ ref, udt_name }) =>
    includes(_PG_numbers_str, udt_name) ? `${ref}::text` : ref,
  );
  const propertiesSelect =
    propertyRefs.length ?
      `, jsonb_build_array(${propertyRefs.join(", ")}) AS ${MAP_SELECT_COLUMNS.props}`
    : "";
  const query = `${withStatement}
    SELECT ARRAY[${identityColumns.map((column) => `${column}::text`).join(", ")}] AS ${MAP_SELECT_COLUMNS.idObj},
      ST_AsGeoJSON(ST_SetSRID(${geometry}::geometry, 4326))::json AS ${MAP_SELECT_COLUMNS.geoJson}${propertiesSelect}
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
      [MAP_SELECT_COLUMNS.props]: propertyValues,
    }): SQLMapProperties & { l: GeoJSONFeature["geometry"] | null } => ({
      l,
      i,
      type: "sql",
      getHoverRows,
      ...(propertyColumns.length && {
        [MAP_SELECT_COLUMNS.props]: Object.fromEntries(
          propertyColumns.map(({ name }, index) => [
            name,
            propertyValues[index],
          ]),
        ),
      }),
    }),
  );
};

export const getSQLMapSource = async (
  { sql, withStatement, parameters }: LayerSQL,
  sqlHandler: SQLHandler,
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
  return {
    columns,
    source: `${from}(${columns.map(({ ref }) => ref).join(", ")})`,
  };
};
