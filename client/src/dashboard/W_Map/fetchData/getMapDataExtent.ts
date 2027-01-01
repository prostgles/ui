import type { AnyObject } from "prostgles-types";
import type { DecKGLMapProps } from "../../Map/DeckGLMap";
import type W_Map from "../W_Map";
import { defaultWorldExtent } from "../../WindowControls/AddChartLayer";

/**
 *
 * @returns data extent for all given filters except map current extent filter
 */
export const getMapDataExtent: DecKGLMapProps["onGetFullExtent"] =
  async function (this: W_Map, fromUserClick = false) {
    const locationCheckId = ++this.locationCheckId;
    const {
      prgl: { db, sql: sqlHandler },
      layerQueries = [],
      active_row,
    } = this.props;

    let minLat, minLng, maxLat, maxLng;
    const activeLayerQueries = layerQueries.filter(
      (layer) =>
        !layer.disabled &&
        (!active_row ||
          (layer.type === "table" && layer.wid === active_row.window_id)),
    );
    for (const layer of activeLayerQueries) {
      let _xyExtent: { e: string } | AnyObject | undefined;
      if (layer.type === "osm") {
        continue;
      } else if ("tableName" in layer) {
        const { geomColumn, tableName } = layer;
        const { finalFilterWOextent } = this.getFilter(
          layer,
          defaultWorldExtent,
        );
        if (!db[tableName]?.findOne) throw `db.${tableName}.find not allowed`;
        _xyExtent =
          (await db[tableName].findOne(finalFilterWOextent, {
            select: { e: { $ST_Extent: [geomColumn] } },
          })) ?? [];
      } else {
        if (!sqlHandler) throw "SQL not allowed";
        const q = this.getSQL(
          layer,
          "ST_Extent(${geomColumn:name}::geometry) as e",
        );
        try {
          _xyExtent =
            (await sqlHandler(q.sql, q.args, { returnType: "row" })) ??
            undefined;
        } catch (error) {
          console.error(error);
        }
      }

      if (!_xyExtent?.e) {
        continue;
      }

      const [[_minLat, _minLng], [_maxLat, _maxLng]] =
        _xyExtent.e
          ?.slice(4, -1)
          ?.split(",")
          .map((v) => v.split(" ").map((v) => +v)) ?? [];

      minLat = Math.min(minLat ?? _minLat, _minLat);
      maxLat = Math.max(maxLat ?? _maxLat, _maxLat);
      minLng = Math.min(minLng ?? _minLng, _minLng);
      maxLng = Math.max(maxLng ?? _maxLng, _maxLng);
    }

    /* Only the full extent can tell us whether a linked row has any locations. */
    if (
      active_row &&
      activeLayerQueries.length &&
      this.locationCheckId === locationCheckId &&
      this.props.active_row === active_row &&
      this.mounted
    ) {
      this.setState({
        rowWithoutLocation: minLat === undefined ? active_row : undefined,
      });
    }
    if (minLat === undefined) {
      if (fromUserClick) {
        alert("No data to zoom to");
      }
      return undefined;
    }

    return [
      [minLat, minLng],
      [maxLat, maxLng],
    ];
  };
