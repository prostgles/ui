import { isObject } from "@common/publishUtils";
import Popup from "@components/Popup/Popup";
import type { SingleSyncHandles } from "prostgles-client/dist/SyncedTable/SyncedTable";
import type { AnyObject, ParsedJoinPath } from "prostgles-types";
import {
  getKeys,
  isDefined,
  isEmpty,
  reverseParsedPath,
} from "prostgles-types";
import React from "react";
import type { CommonWindowProps } from "../Dashboard/Dashboard";
import type {
  MapLinkOptions,
  WindowSyncItem,
} from "../Dashboard/dashboardUtils";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import type {
  DeckGlColor,
  GeoJSONFeature,
  GeoJsonLayerProps,
  HoverCoords,
  MapHandler,
  MapState,
} from "../Map/DeckGLMap";
import { DeckGLMap } from "../Map/DeckGLMap";
import type { DeltaOfData } from "../RTComp";
import RTComp from "../RTComp";
import { SmartForm } from "../SmartForm/SmartForm";
import type { OnRowSelect } from "../W_Table/W_Table";
import { getTableDataRequestSignature } from "../W_Table/tableUtils/getTableDataRequestSignature";
import Window from "../Window/Window";
import { DataLayerManager } from "../WindowControls/DataLayerManager/DataLayerManager";
import { W_MapMenu } from "./W_MapMenu";
import { MapInfoSection } from "./controls/MapInfoSection";
import { fetchMapLayerData } from "./fetchData/fetchMapLayerData";
import { getMapFilter } from "./fetchData/getMapData";
import { getMapDataExtent } from "./fetchData/getMapDataExtent";
import { MapHoverCard, SelectedMapFeatureCard } from "./MapHoverCard";
import type { MapHoverData } from "./onMapHover";
import { onMapHover } from "./onMapHover";

export type LayerBase = {
  /**
   * Link id + layer col index
   * */
  _id: string;

  /**
   * Link id
   * */
  linkId: string;

  color: string;

  /** If missing then it's a local layer */
  wid?: string;
  fillColor: DeckGlColor;
  lineColor: DeckGlColor;
  getLineColor?: () => DeckGlColor;
  elevation?: number;
  geomColumn: string;

  /**
   * Columns to show on hover. Will be selected
   * Defaults to all columns
   */
  tooltipColumns?: string[];
  tooltipRender?: (row: AnyObject) => React.ReactNode;

  disabled: boolean;
} & Pick<MapLinkOptions, "mapColorMode" | "mapShowText">;

export type LayerOSM = LayerBase & {
  type: "osm";
  query: string;
};

export type LayerSQL = LayerBase & {
  type: "sql";
  sql: string;
  withStatement: string;
  parameters?: any;
};

export type LayerTable = LayerBase & {
  type: "table";
  tableName: string;
  externalFilters: AnyObject[];
  tableFilter?: AnyObject;
  joinFilter?: AnyObject;
} & (
    | {
        joinStartTable: string;
        path: ParsedJoinPath[];
      }
    | {
        joinStartTable: undefined;
        path: undefined;
      }
  );

export type LayerQuery = LayerTable | LayerSQL | LayerOSM;

export type W_MapProps = CommonWindowProps<"map"> & {
  layerQueries?: LayerQuery[];
  onClickRow: OnRowSelect;
};

export type MapLayerExtras = Record<
  string,
  { colorStr: string; color: [number, number, number] }
>;

export type W_MapState = {
  loading: boolean;
  loadingLayers: boolean;
  rowWithoutLocation: W_MapProps["active_row"];
  wSync: SingleSyncHandles<Required<WindowData<"map">>, true> | null;
  minimised: boolean;
  layers?: GeoJsonLayerProps[];
  lqs: LayerQuery[];
  error: unknown;
  hover?: { coords: HoverCoords; data: MapHoverData };

  bytesPerSec: number;
  dataAge: number;

  drawingShape?: GeoJSONFeature;

  isDrawing?: boolean;

  clickedItem?: GeoJSONFeature;
  editClickedRecord?: boolean;
};

type D = {
  w: WindowSyncItem<"map">;
};

export default class W_Map extends RTComp<W_MapProps, W_MapState, D> {
  refHeader?: HTMLDivElement;
  refResize?: HTMLElement;
  ref?: HTMLElement;

  state: W_MapState = {
    loadingLayers: false,
    rowWithoutLocation: undefined,
    loading: false,
    wSync: null,
    minimised: false,
    // layers: [],
    lqs: [],
    error: null,
    bytesPerSec: 0,
    dataAge: 0,
  };

  getDataSignature(
    args: Parameters<typeof getTableDataRequestSignature>[0],
    dataAge: number,
    layer: LayerQuery,
    other: any,
  ): { signature: string; cachedLayer?: GeoJsonLayerProps } {
    const signature = getTableDataRequestSignature(args, dataAge, [
      layer,
      other,
    ]);
    const cachedLayer = this.state.layers?.find(
      (l) => l.dataSignature === signature,
    );

    return { signature, cachedLayer };
  }

  onMount() {
    const { w } = this.props;
    if (!this.state.wSync) {
      const wSync = w.$cloneSync((w, delta) => {
        this.setData({ w }, { w: delta });
      });
      this.setState({ wSync });
    }
  }
  onUnmount() {
    clearTimeout(this.hoverTimeout);
    this.hoverTimeout = undefined;
    clearInterval(this.autoRefreshInterval);
    this.state.wSync?.$unsync();
    this.layerSubs.map((s) => {
      s.sub.unsubscribe();
    });
  }

  goToDataExtent = async () => {
    let extent;
    try {
      extent = await this.getDataExtent();
      if (extent && this.d.w) {
        this.d.w.$update(
          { options: { extent: extent.flat() } },
          { deepMerge: true },
        );
        this.map?.fitBounds(extent);
      } else {
        // return
      }
    } catch (error: any) {
      if (this.state.error?.toString() !== error.toString()) {
        this.setState({ error });
      }
      console.error(error);
      return;
    }
  };

  autoRefreshInterval: NodeJS.Timeout | undefined;
  gettingExtent = false;
  onDelta = (
    dp: Partial<W_MapProps>,
    ds: Partial<W_MapState>,
    dd: DeltaOfData<D>,
  ) => {
    const delta = { ...dp, ...ds, ...dd };

    const ns: any = {};

    if (this.d.w) {
      if (
        !this.gettingExtent &&
        !this.d.w.options.extent &&
        this.props.layerQueries?.length
      ) {
        this.gettingExtent = true;
        // this.setState({ loadingExtent: true })
        setTimeout(() => {
          if (this.mounted) {
            this.goToDataExtent();
            this.gettingExtent = false;
            // this.setState({ loadingExtent: false })
          }
        }, 600);
      }
      const deltaOpts = delta.w?.options ?? {};
      const changedOpts = getKeys(deltaOpts);
      const changedWkeys = getKeys(delta.w || {});

      if (
        delta.dataAge ||
        delta.layerQueries ||
        changedOpts.length ||
        changedOpts.includes("refresh") ||
        changedOpts.includes("aggregationMode")
      ) {
        void this.setLayerData(this.state.dataAge);

        if (changedOpts.includes("refresh")) {
          const { refresh } = this.d.w.options;

          if (this.autoRefreshInterval) {
            clearInterval(this.autoRefreshInterval);
            this.autoRefreshInterval = undefined;
          }
          if (refresh?.type === "Interval" && refresh.intervalSeconds) {
            this.autoRefreshInterval = setInterval(() => {
              this.setLayerData(Date.now());
            }, 1000 * refresh.intervalSeconds);
          }
        }
      }

      if (
        (this.d.w.options.extentBehavior === "filterToMapBounds" &&
          changedOpts.includes("extent")) ||
        changedOpts.includes("extentBehavior")
      ) {
        this.props.onForceUpdate();
      }
    }

    if (!isEmpty(ns)) {
      this.setState(ns);
    }
  };

  layerSubs: {
    filter: string;
    tableName: string;
    sub: any;
  }[] = [];

  /**
   * Deck GL values seems to go over limits
   */
  static extentToFilter = (
    [x1, y1, x2, y2]: [number, number, number, number],
    geomColumn: string,
  ): AnyObject => {
    const xMin = -180;
    const yMin = -90;
    const xMax = 180;
    const yMax = 90;
    const bboxCoords = [
      Math.min(xMax, Math.max(xMin, x1)),
      Math.min(yMax, Math.max(yMin, y1)),
      Math.max(xMin, Math.min(xMax, x2)),
      Math.max(yMin, Math.min(yMax, y2)),
    ];
    return {
      [`${geomColumn}.&&.st_makeenvelope`]: bboxCoords,
    };
  };

  getFilter = (
    lTable: LayerTable,
    ext4326: [number, number, number, number],
  ): {
    finalFilter: AnyObject;
    finalFilterWOextent: AnyObject;
    isJoin: boolean;
  } => {
    const { geomColumn, externalFilters, path } = lTable;

    const isJoin = !!path?.length;

    /** Extent filter must be outside exists */
    // const finalFilterWOextent = wrapFilterIfJoined({ $and: [tableFilter, ...externalFilters].filter(isDefined) }, path, lTable.tableName)!;
    const finalFilterWOextent = {
      $and: [...externalFilters].filter(isDefined),
    };

    /* We use a current extent filter UNLESS a joinFilter (activeRow) filter is applied because the items might be outside of our extent */
    const currentExtentFilter = W_Map.extentToFilter(ext4326, geomColumn);
    // const finalFilter = { $and: [finalFilterWOextent, wrapFilterIfJoined(joinFilter, path, lTable.tableName) || currentExtentFilter].filter(isDefined) };
    const finalFilter = {
      $and: [...externalFilters, currentExtentFilter].filter(isDefined),
    };

    return {
      finalFilter,
      finalFilterWOextent,
      isJoin,
    };
  };

  getSQL = (
    { sql, withStatement, parameters, geomColumn }: LayerSQL,
    select: string,
    limit = 1000,
  ): { sql: string; args: AnyObject } => {
    if (!sql) throw "No SQL";

    const finalSql = `
      ${withStatement}
      SELECT ${select} 
      FROM ( 
        ${sql}
      ) prostgles_chart_data
      LIMIT ${limit}`;
    const args = { ...parameters, geomColumn };

    return { sql: finalSql, args };
  };

  locationCheckId = 0;
  getDataExtent = getMapDataExtent.bind(this);

  dataSignature = "";

  lastDataRequest = Date.now();
  loadAgain = false;

  /**
   * Used to fetch and draw layer data
   */
  setLayerData = fetchMapLayerData.bind(this);

  hoverTimeout?: NodeJS.Timeout;
  onHover = onMapHover.bind(this);

  getMenu = (w: D["w"]) => {
    const { bytesPerSec } = this.state;
    return <W_MapMenu {...this.props} w={w} bytesPerSec={bytesPerSec} />;
  };

  map?: MapHandler;
  render() {
    const {
      minimised = false,
      layers: fetchedLayers = [],
      loadingLayers,
      clickedItem,
      hover,
      drawingShape,
      isDrawing,
      error,
    } = this.state;
    const { w } = this.d;
    const { layerQueries, onClickRow, prgl, active_row } = this.props;

    if (!w) return null;

    const layers: typeof fetchedLayers = [
      ...fetchedLayers,
      ...(drawingShape ?
        [
          {
            dataSignature: "drawingSHAPE",
            features: [drawingShape],
            filled: true,
            id: "drawingSHAPE",
            getFillColor: (f) => [131, 56, 236, 255] satisfies DeckGlColor,
            getLineWidth: (f) => 1211,
            layerColor: [131, 56, 236, 255] satisfies DeckGlColor,
            getLineColor: (f) => [131, 56, 236, 255] satisfies DeckGlColor,
            lineWidth: 1222,
            pickable: true,
            stroked: true,
            display: undefined,
          },
        ]
      : []),
    ];

    let tooltipPopup: React.ReactNode = null;
    if (hover && this.ref) {
      const { x: hoverX, y: hoverY } = hover.coords;
      const mapRect = this.ref.getBoundingClientRect();
      const x = mapRect.x + hoverX;
      const y = mapRect.y + hoverY;
      tooltipPopup = (
        <Popup
          clickCatchStyle={{ display: "none" }}
          anchorXY={{ x, y }}
          positioning="tooltip"
          contentClassName="p-0 ta-left"
          rootStyle={{ maxWidth: "min(26rem, 90vw)" }}
          focusTrap={false}
        >
          <MapHoverCard prgl={prgl} data={hover.data} />
        </Popup>
      );
    }

    const geoJsonLayers = layers;

    const dataFilterSignature = JSON.stringify([layerQueries]);
    const picked = clickedItem?.properties;
    /* A geometry can belong to several records. Only a database key is safe for edits. */
    const selectedRecord =
      picked?.type === "table" && isObject(picked.i) ?
        { layer: picked.layer, key: picked.i }
      : undefined;
    const closeRecord = () =>
      this.setState({ clickedItem: undefined, editClickedRecord: false });
    const form =
      w.options.showCardOnClick && picked?.type === "table" && !selectedRecord ?
        <Popup title={picked.layer.tableName} onClose={closeRecord}>
          <SelectedMapFeatureCard map={this} properties={picked} />
        </Popup>
      : (w.options.showCardOnClick || this.state.editClickedRecord) &&
        selectedRecord && (
          <SmartForm
            asPopup={true}
            confirmUpdates={true}
            db={prgl.db}
            sql={prgl.sql}
            methods={prgl.methods}
            tables={prgl.tables}
            tableName={selectedRecord.layer.tableName}
            rowFilter={Object.entries(selectedRecord.key).map(
              ([fieldName, value]) => ({ fieldName, value }),
            )}
            onSuccess={() => this.setState({ dataAge: Date.now() })}
            onClose={closeRecord}
          />
        );

    const dpr =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const dprRounded = dpr >= 1.5 ? 2 : 1;
    const retinaToken = dprRounded > 1 ? "@2x" : "";
    const scaleToken = dprRounded > 1 ? "2x" : "1x";
    const content = (
      <>
        {form}
        {tooltipPopup}
        {minimised ? null : (
          <div
            className="relative f-1 flex-col o-hidden"
            ref={(r) => {
              if (r) this.ref = r;
            }}
            onPointerLeave={() => {
              // this.ref!.style.cursor = "default";
              this.onHover();
            }}
            style={isDrawing ? { cursor: "crosshair" } : {}}
          >
            <MapInfoSection
              showMissingLocation={
                !!active_row &&
                active_row === this.state.rowWithoutLocation &&
                fetchedLayers.every((layer) => !layer.features.length)
              }
              error={error}
              loadingLayers={loadingLayers}
              w={w}
            />
            <DeckGLMap
              onLoad={(map) => {
                void this.setLayerData(this.state.dataAge);
                this.map = map;
              }}
              dataFilterSignature={dataFilterSignature}
              topLeftContent={
                !w.options.hideLayersBtn && (
                  <DataLayerManager
                    {...this.props}
                    w={w}
                    type="map"
                    asMenuBtn={{
                      color: "action",
                      variant: "filled",
                      size: "small",
                      className: "shadow",
                    }}
                  />
                )
              }
              basemapImage={w.options.basemapImage}
              projection={w.options.projection}
              enableCollisionFilter={w.options.enableCollisionFilter}
              onClick={(e) => {
                const feature = e.object as GeoJSONFeature | undefined;
                const properties = feature?.properties;
                if (properties?.type === "table") {
                  const { geomColumn, tableName } = properties.layer;
                  onClickRow({
                    type: w.type,
                    window_id: w.id,
                    table_name: tableName,
                    row_filter: getMapFilter(geomColumn, properties.i),
                  });
                } else {
                  onClickRow(undefined);
                }
                if (this.state.clickedItem !== feature)
                  this.setState({
                    clickedItem: feature,
                    editClickedRecord: false,
                  });
              }}
              tileURLs={(w.options.tileURLs ?? []).map((v) =>
                v
                  .replaceAll("{Z}", "{z}")
                  .replaceAll("{X}", "{x}")
                  .replaceAll("{Y}", "{y}")
                  .replaceAll("{r}", retinaToken)
                  .replaceAll("{dpr}", String(dprRounded))
                  .replaceAll("{ratio}", String(dprRounded))
                  .replaceAll("{scale}", scaleToken),
              )}
              basemapZoomOffset={w.options.basemapZoomOffset ?? 0}
              tileSize={w.options.tileSize || 256}
              tileAttribution={w.options.tileAttribution}
              basemapOpacity={w.options.basemapOpacity ?? 0.2}
              basemapDesaturate={w.options.basemapDesaturate ?? 0}
              dataOpacity={w.options.dataOpacity ?? 0.5}
              initialState={w.options as MapState}
              geoJsonLayers={geoJsonLayers}
              options={{
                extentBehavior: w.options.extentBehavior ?? "autoZoomToData",
              }}
              onOptionsChange={(newOpts) => {
                w.$update({ options: newOpts }, { deepMerge: true });
              }}
              onMapStateChange={({
                extent,
                latitude,
                longitude,
                zoom,
                pitch,
                bearing,
                target,
              }) => {
                /* Ignore missing-location results still in flight when the view moved. */
                this.locationCheckId++;
                if (this.state.rowWithoutLocation) {
                  this.setState({ rowWithoutLocation: undefined });
                }
                /**
                 * IS THIS STILL NEEDED?
                 * Ensure the first extent is from data */
                // if(w.options.extent){
                // }
                w.$update(
                  {
                    options: {
                      target,
                      extent,
                      latitude,
                      longitude,
                      zoom,
                      pitch,
                      bearing,
                    },
                  },
                  { deepMerge: true },
                );
              }}
              onHover={this.onHover}
              onGetFullExtent={this.getDataExtent}
              edit={
                !w.options.showAddShapeBtn ?
                  undefined
                : {
                    onEditSelected:
                      (
                        selectedRecord &&
                        prgl.db[selectedRecord.layer.tableName]?.update
                      ) ?
                        () => {
                          this.onHover();
                          this.setState({ editClickedRecord: true });
                        }
                      : undefined,
                    db: this.props.prgl.db,
                    sql: this.props.prgl.sql,
                    tables: this.props.prgl.tables,
                    methods: this.props.prgl.methods,
                    layerQueries,
                    onInsert: () => {
                      this.setState({
                        dataAge: Date.now(),
                        clickedItem: undefined,
                      });
                    },
                  }
              }
            />
          </div>
        )}
      </>
    );

    return (
      <Window
        w={w}
        childWindow={undefined}
        tables={this.props.prgl.tables}
        getMenu={this.getMenu}
        layoutMode={this.props.workspace.layout_mode ?? "editable"}
      >
        {content}
      </Window>
    );
  }
}

export const wrapFilterIfJoined = <F extends AnyObject | undefined>(
  filter: F,
  path: ParsedJoinPath[] | undefined,
  rootTable: string,
): F extends AnyObject ? AnyObject : undefined => {
  const joinPath =
    path?.length ? reverseParsedPath(path, rootTable) : undefined;
  if (filter === undefined) return filter as any;

  if (joinPath) {
    return {
      $existsJoined: {
        filter,
        path: joinPath,
      },
    } as any;
  }

  return filter as any;
};
