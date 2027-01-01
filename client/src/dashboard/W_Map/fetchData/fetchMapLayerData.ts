import { getIcon } from "@components/SvgIcon";
import { extent, scaleLinear } from "d3";
import type { AnyObject, SelectParams } from "prostgles-types";
import { pickKeys } from "prostgles-types";
import type { GeoJSONFeature, GeoJsonLayerProps } from "../../Map/DeckGLMap";
import { getMapFeatureStyle } from "../getMapFeatureStyle";
import { getOSMData } from "../OSM/getOSMData";
import type W_Map from "../W_Map";
import type { W_MapState } from "../W_Map";
import { MAP_SELECT_COLUMNS, getMapSelect } from "./getMapData";
import { getSQLMapData } from "./getSQLMapData";
import type { Extent } from "@common/ColumnConfig/mapConstants";

type MapLayerRow = { l: GeoJSONFeature["geometry"] | null } & Extract<
  GeoJSONFeature["properties"],
  { type: "table" | "aggregate" | "sql" }
>;

const AGGREGATION_CELLS_PER_SHORT_SIDE = 14;
const pointRadiusPixels = scaleLinear()
  .domain([20, 4])
  .range([4, 8])
  .clamp(true);

export const DEFAULT_GET_COLOR: Pick<
  GeoJsonLayerProps,
  "getFillColor" | "getLineColor"
> = {
  getLineColor: (f: GeoJSONFeature) =>
    f.geometry.type === "Polygon" ? [200, 0, 80, 55] : [0, 129, 167, 255],
  getFillColor: (f: GeoJSONFeature) =>
    f.geometry.type === "Polygon" ? [200, 0, 80, 255] : [0, 129, 167, 255],
};

export const fetchMapLayerData = async function (this: W_Map, dataAge: number) {
  const {
    prgl: { tables, db, sql: sqlHandler },
    layerQueries = [],
  } = this.props;
  const { w } = this.d;
  if (!w || !this.mounted) return;

  const ext4326: Extent = w.options.extent || [-180, -90, 180, 90];

  let result: Pick<W_MapState, "layers"> = {},
    error;
  const AGG_LIMIT = 100000;

  let { bytesPerSec } = this.state;
  if (this.state.loadingLayers) {
    this.loadAgain = true;
    return;
  }

  for (const l of this.props.myLinks) {
    const opts = l.options;
    if (opts.type === "map" && opts.mapIcons) {
      if (opts.mapIcons.type === "fixed") {
        await getIcon(opts.mapIcons.iconPath);
      } else {
        for (const c of opts.mapIcons.conditions) {
          await getIcon(c.iconPath);
        }
      }
    }
  }

  if (w.options.extent) {
    try {
      this.setState({ loadingLayers: true });

      this.lastDataRequest = Date.now();

      /** Remove subscriptions that are not used anymore */
      this.layerSubs
        .filter(
          (s) =>
            !layerQueries.find(
              (l) => "tableName" in l && l.tableName === s.tableName,
            ),
        )
        .map((s) => {
          s.sub.unsubscribe();
        });

      const layers: GeoJsonLayerProps[] = [];
      await Promise.all(
        layerQueries
          .filter((q) => !q.disabled)
          .map(async (q, i) => {
            let rows: MapLayerRow[],
              dataSignature = "",
              tableFilterWOExtent: AnyObject = {},
              opts: SelectParams = {};

            let willAggregate = false;
            let aggregationGridSize: number | undefined;

            if (q.type === "osm") {
              const [b, a, b1, a1] = w.options.extent ?? [];
              const osmBbox = w.options.extent ? [a, b, a1, b1].join(",") : "";
              const { features } =
                !osmBbox ?
                  { features: [] }
                : await getOSMData(q.query, osmBbox);
              layers.push({
                dataSignature,
                id: q._id,
                features,
                pickable: true,
                stroked: true,
                filled: true,
                ...DEFAULT_GET_COLOR,
                display: undefined,
              });
              return;
            } else if (q.type === "table") {
              const { tableName, geomColumn } = q;
              const { ...f } = this.getFilter(q, ext4326);

              const table = tables.find((t) => t.name === tableName);
              if (!table) {
                this.setState({
                  error: "Could not find columns for table: " + tableName,
                });
                return;
              }

              const tableHandler = db[tableName];
              if (
                !tableHandler?.find ||
                !tableHandler.findOne ||
                !tableHandler.size
              ) {
                throw `db.${tableName} handler is missing one of the required permissions: find, findOne, size`;
              }

              const zoom = w.options.zoom || 1;
              tableFilterWOExtent = f.finalFilterWOextent;

              const subFilter = tableFilterWOExtent;
              const subFilterStr = JSON.stringify(subFilter);
              if (
                tableHandler.subscribe &&
                w.options.refresh?.type === "Realtime" &&
                !this.layerSubs.find(
                  (s) => s.filter === subFilterStr && s.tableName === tableName,
                )
              ) {
                try {
                  const sub = await tableHandler.subscribe(
                    subFilter,
                    {
                      limit: 2,
                      throttle: (w.options.refresh.throttleSeconds || 0) * 1000,
                    },
                    () => {
                      void this.setLayerData(Date.now());
                    },
                  );
                  if (!this.mounted) {
                    await sub.unsubscribe();
                    return;
                  }
                  this.layerSubs.push({
                    tableName,
                    filter: subFilterStr,
                    sub,
                  });
                } catch (e: any) {
                  console.error({ tableName, tableFilterWOExtent }, e);
                }
              }

              /** Get client download speed */
              const downloadStart = Date.now();

              const select = getMapSelect(q, table);
              const selectGeoJson = { select: pickKeys(select, ["l"]) };
              const oneRow = await tableHandler.findOne(
                f.finalFilter,
                selectGeoJson,
              );
              const seconds = (Date.now() - downloadStart) / 1000;
              bytesPerSec = (JSON.stringify(oneRow || {}).length * 4) / seconds;
              opts = { select, limit: AGG_LIMIT };

              if (!oneRow || !this.ref) {
                layers.push({
                  dataSignature,
                  id: q._id,
                  features: [],
                  pickable: true,
                  stroked: true,
                  filled: true,
                  ...DEFAULT_GET_COLOR,
                  display: undefined,
                });
                return;
              }

              /* Simplify lines and polygons below zoom 9. */
              const geometryType = oneRow.l?.type;
              if (geometryType !== "Point" && geometryType !== "MultiPoint") {
                const size = scaleLinear()
                  .domain([1, 7, 9])
                  .range([0.05, 0.005, 0])
                  .clamp(true)(zoom);
                if (size > 0) {
                  opts = {
                    select: {
                      ...select,
                      [MAP_SELECT_COLUMNS.geoJson]: {
                        $ST_Simplify: [geomColumn, size],
                      },
                    },
                    limit: AGG_LIMIT,
                  };
                }
              }

              const { signature, cachedLayer } = this.getDataSignature(
                { filter: f.finalFilter, ...opts },
                dataAge,
                q,
                w.options.aggregationMode,
              );
              dataSignature = signature;
              if (cachedLayer) {
                layers.push(cachedLayer);
                return;
              }

              if (geometryType === "Point") {
                const { aggregationMode } = w.options;
                if (aggregationMode?.type === "limit") {
                  /* Stop at the first row past the limit. */
                  const limit = Math.floor(aggregationMode.limit || 1000);
                  const extraRow = await tableHandler.findOne(f.finalFilter, {
                    select: "",
                    offset: Math.max(0, limit),
                  });
                  willAggregate = !!extraRow;
                } else {
                  const size = await tableHandler.size(
                    f.finalFilter,
                    selectGeoJson,
                  );
                  const actualWait = +size / 1000 / bytesPerSec;
                  willAggregate = actualWait > (aggregationMode?.wait ?? 2);
                }
              }

              const radius = pointRadiusPixels(zoom);
              if (willAggregate) {
                const width = Math.abs(ext4326[0] - ext4326[2]);
                const height = Math.abs(ext4326[1] - ext4326[3]);
                /* Initial data bounds can be a line or a single location. */
                const span = Math.min(width, height) || Math.max(width, height);
                aggregationGridSize = span / AGGREGATION_CELLS_PER_SHORT_SIDE;

                const opts = {
                  select: {
                    c: { $countAll: [] },
                    [MAP_SELECT_COLUMNS.geoJson]:
                      aggregationGridSize ?
                        { $ST_SnapToGrid: [geomColumn, aggregationGridSize] }
                      : select[MAP_SELECT_COLUMNS.geoJson],
                  },
                  limit: AGG_LIMIT,
                } as const satisfies SelectParams;

                const aggRows = (await tableHandler.find(
                  f.finalFilter,
                  opts,
                )) as Record<keyof (typeof opts)["select"], any>[];
                const [minCount = 0, maxCount = 0] = extent(
                  aggRows,
                  ({ c }) => +c,
                );
                const radiusScale = scaleLinear()
                  .range([1 / 3, 1])
                  .domain([minCount, maxCount]);

                rows = aggRows.map((a) => ({
                  ...a,
                  type: "aggregate",
                  layer: q,
                  radius: aggregationGridSize ? radiusScale(+a.c) : radius,
                }));
              } else {
                const tableRows = await tableHandler.find(f.finalFilter, opts);

                rows = tableRows.map(({ i, l, geometryHash, ...display }) => ({
                  ...display,
                  l,
                  i:
                    geometryHash && Object.values(i).includes(null) ?
                      geometryHash
                    : i,
                  type: "table",
                  layer: q,
                  radius,
                }));
              }
            } else {
              if (!sqlHandler) {
                console.error("Not enough privileges to run query");
                alert(
                  "Could not show data: sql privilege not allowed for current user",
                );
                return;
              }
              const { sql } = q;
              const lsig = this.getDataSignature({ sql }, dataAge, q, []);

              dataSignature = lsig.signature;
              if (lsig.cachedLayer) {
                layers.push(lsig.cachedLayer);
                return;
              }

              const sqlRows = await getSQLMapData(
                q,
                sqlHandler,
                tables,
                AGG_LIMIT,
              );
              rows = sqlRows.map((row) => ({ ...row, layer: q }));
            }

            const { lineColor } = q;
            const layerColor = lineColor;

            layers.push({
              id: q._id,
              dataSignature,
              features: rows.flatMap(
                ({ l: geometry, ...properties }): GeoJSONFeature[] => {
                  if (!geometry) return [];
                  if (
                    properties.type !== "sql" &&
                    !("coordinates" in geometry && geometry.coordinates.length)
                  )
                    return [];
                  return [
                    {
                      type: "Feature",
                      geometry,
                      properties: {
                        ...properties,
                        radius: properties.radius ?? 1,
                      },
                    },
                  ];
                },
              ),
              pickable: true,
              aggregationGridSize,
              stroked: !willAggregate,
              filled: true,
              elevation: q.elevation,
              ...getMapFeatureStyle(
                q,
                this.state.clickedItem,
                this.props.myLinks,
                willAggregate,
              ),
              getLineWidth: (f) => 1211,
              layerColor,
              lineWidth: 1222,
            });
          }),
      );

      result = { layers };
    } catch (err) {
      error = err;
    }
  }

  if (!result.layers) {
    delete result.layers;
  }

  /* eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- Requests can complete after unmount. */
  if (!this.mounted) return;
  if (this.loadAgain) {
    this.loadAgain = false;
    setTimeout(() => this.setLayerData(this.state.dataAge), 0);
  }

  this.setState({
    ...result,
    loadingLayers: false,
    error,
    bytesPerSec,
    dataAge,
  });
};
