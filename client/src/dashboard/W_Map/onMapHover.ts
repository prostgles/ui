import { omitKeys, type AnyObject } from "prostgles-types";
import type { GeoJSONFeature, HoverCoords } from "../Map/DeckGLMap";
import type { FieldConfig } from "../SmartCard/SmartCard";
import { getSelectForFieldConfigs } from "../SmartCard/getSelectForFieldConfigs";
import { getTableCardFieldConfigs } from "../SmartForm/SmartFormField/getTableCardFieldConfigs";
import { isGeoCol } from "../W_Table/TableMenu/getChartCols";
import type W_Map from "./W_Map";
import { getMapFilter } from "./fetchData/getMapData";
import { IS_OSM_SOURCE_KEY } from "./OSM/getOSMData";

export type MapHoverField = [name: string, value: unknown];
export type MapHoverData =
  | { fields: MapHoverField[] }
  | {
      row: AnyObject;
      card: { tableName: string; fieldConfigs: FieldConfig[] };
    };

export function onMapHover(
  this: W_Map,
  feature?: GeoJSONFeature,
  coords?: HoverCoords,
) {
  clearTimeout(this.hoverTimeout);
  this.hoverTimeout = undefined;
  const properties = feature?.properties;
  if (
    coords &&
    properties &&
    IS_OSM_SOURCE_KEY in properties &&
    properties[IS_OSM_SOURCE_KEY]
  ) {
    const row = omitKeys(properties, [IS_OSM_SOURCE_KEY]);
    this.setState({ hover: { coords, data: { fields: Object.entries(row) } } });
    return;
  }

  this.setState({ hover: undefined });
  if (!coords || !properties?.type) return;
  const timeout = setTimeout(async () => {
    try {
      const data = await getMapHoverData(this, properties);
      if (data && this.hoverTimeout === timeout) {
        this.setState({ hover: { coords, data } });
      }
    } catch (error) {
      console.error("Could not load map hover data", error);
    }
  }, 300);
  this.hoverTimeout = timeout;
}

export const getMapHoverData = async (
  map: W_Map,
  properties: GeoJSONFeature["properties"],
): Promise<MapHoverData | undefined> => {
  if (properties.type === "aggregate") {
    return { fields: [["Count", properties.c]] };
  }
  if (properties.type === "sql") {
    const rows = await properties.getHoverRows(properties.i);
    return getSingleHoverRow(rows.map((fields) => ({ fields })));
  }
  if (properties.type !== "table") return;
  const { prgl, w } = map.props;
  const { layer } = properties;
  const { tableName, geomColumn } = layer;
  const table = prgl.tables.find((table) => table.name === tableName);
  const handler = prgl.db[tableName];
  if (!table || !handler?.find) return;
  const filter = getMapFilter(geomColumn, properties.i);
  /* Use the same spatial bounds as the plotted table to narrow geometry hash lookups. */
  const bounds = w.options.extent;
  const layerFilter =
    typeof properties.i === "string" && bounds ?
      map.getFilter(layer, bounds).finalFilter
    : { $and: layer.externalFilters };
  const spatialColumns = table.columns.filter(isGeoCol).map(({ name }) => name);
  const fieldConfigs = (
    await getTableCardFieldConfigs({
      ...prgl,
      table,
      cardMode: "summary",
      hideActions: true,
      hideColumns: spatialColumns,
    })
  ).filter(
    (field) =>
      !spatialColumns.includes(typeof field === "string" ? field : field.name),
  );
  if (!fieldConfigs.length) return;
  const rows = await handler.find(
    { $and: [filter, layerFilter] },
    {
      select: getSelectForFieldConfigs(fieldConfigs),
      limit: 2,
    },
  );
  return getSingleHoverRow(
    rows.map((row) => ({ row, card: { tableName, fieldConfigs } })),
  );
};

const getSingleHoverRow = ([row, secondRow]: MapHoverData[]):
  MapHoverData | undefined =>
  secondRow ?
    { fields: [["Location", "Multiple records match this feature"]] }
  : row;
