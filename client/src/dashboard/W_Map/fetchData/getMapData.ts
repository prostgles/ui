import type { AnyObject, SelectParams } from "prostgles-types";
import type {
  DBSchemaTableWJoins,
  LinkSyncItem,
} from "../../Dashboard/dashboardUtils";
import { getTableIdentityColumnGroups } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { isGeoCol } from "../../W_Table/TableMenu/getChartCols";
import type { LayerTable } from "../W_Map";

export const MAP_SELECT_COLUMNS = {
  geoJson: "l",
  idObj: "i",
  props: "p",
  geometryHash: "geometryHash",
} as const;

export const getMapSelect = (
  { geomColumn, linkId }: Pick<LayerTable, "geomColumn" | "linkId">,
  table: DBSchemaTableWJoins,
  myLinks: LinkSyncItem[],
) => {
  const keyColumns = getMapKeyColumns(table);
  const geometryHash = getGeometryHashSelect(geomColumn);
  const opts = myLinks.find((link) => link.id === linkId)?.options;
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
    ...(opts?.type === "map" && opts.mapShowText?.columnName ?
      {
        [MAP_SELECT_COLUMNS.props]: {
          $jsonb_build_object: [opts.mapShowText.columnName],
        },
      }
    : {}),
  } as const satisfies SelectParams["select"];
};

export const getMapKeyColumns = (
  table: DBSchemaTableWJoins,
  projected?: Set<string>,
) => {
  const groups = getTableIdentityColumnGroups(table).filter((group) =>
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
