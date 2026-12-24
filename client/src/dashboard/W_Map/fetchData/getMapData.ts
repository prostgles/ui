import { isDefined, type AnyObject, type SelectParams } from "prostgles-types";
import type {
  DBSchemaTableWJoins,
  MapLinkOptions,
} from "../../Dashboard/dashboardUtils";
import { getTableIdentityColumnGroups } from "@common/getTableIdentityColumnGroups";
import { isGeoCol } from "../../W_Table/TableMenu/getChartCols";
import type { LayerTable } from "../W_Map";

export const MAP_SELECT_COLUMNS = {
  geoJson: "l",
  idObj: "i",
  props: "p",
  geometryHash: "geometryHash",
} as const;

export type MapFeatureAttributes = {
  [MAP_SELECT_COLUMNS.props]?: Record<string, unknown>;
};

export const getMapSelect = (layer: LayerTable, table: DBSchemaTableWJoins) => {
  const { geomColumn } = layer;
  const keyColumns = getMapKeyColumns(table);
  const geometryHash = getGeometryHashSelect(geomColumn);
  const propertyColumns = getMapPropertyColumns(layer).filter((name) =>
    table.columns.some((column) => column.name === name && column.select),
  );
  return {
    [MAP_SELECT_COLUMNS.idObj]:
      keyColumns.length ?
        { $jsonb_build_object: keyColumns.map(({ name }) => name) }
      : geometryHash,
    /* A nullable unique group identifies only rows whose key is complete. */
    ...(keyColumns.some((column) => column.is_nullable) && {
      [MAP_SELECT_COLUMNS.geometryHash]: geometryHash,
    }),
    [MAP_SELECT_COLUMNS.geoJson]: { $ST_AsGeoJSON: [geomColumn] },
    ...(propertyColumns.length && {
      [MAP_SELECT_COLUMNS.props]: { $jsonb_build_object: propertyColumns },
    }),
  } as const satisfies SelectParams["select"];
};

export const getMapPropertyColumns = ({
  mapColorMode,
  mapShowText,
}: Pick<MapLinkOptions, "mapColorMode" | "mapShowText">) =>
  Array.from(
    new Set(
      [
        mapShowText?.columnName,
        mapColorMode?.type === "conditional" ?
          mapColorMode.columnName
        : undefined,
      ].filter(isDefined),
    ),
  );

export const toMapColorRuleValue = (
  value: unknown,
): string | null | undefined => {
  if (value === null || typeof value === "string") {
    return value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
};

export const getMapKeyColumns = (
  table: DBSchemaTableWJoins,
  projected?: Set<string>,
) => {
  const groups = getTableIdentityColumnGroups(table)
    .map(({ columns }) => columns)
    .filter((group) =>
      group.every(
        (column) =>
          !isGeoCol(column) && (!projected || projected.has(column.name)),
      ),
    );
  return (
    groups.find((group) => group.every((column) => column.is_pkey)) ??
    groups.find((group) => group.every((column) => !column.is_nullable)) ??
    groups[0] ??
    []
  );
};

export const getMapFilter = (
  geomColumn: string,
  identity: AnyObject | string,
) =>
  typeof identity === "string" ?
    { $filter: [getGeometryHashSelect(geomColumn), "=", identity] }
  : identity;

const getGeometryHashSelect = (geomColumn: string) => ({
  $md5_multi: [geomColumn],
});
