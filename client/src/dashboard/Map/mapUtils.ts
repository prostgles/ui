import type { DeckGlLibs } from "./DeckGLWrapped";
import type { MVTLoaderOptions } from "@loaders.gl/mvt";
import type { TileLayer, TileLayerProps } from "deck.gl";
import {
  getLineColor,
  getFillColor,
  getLineWidth,
  getText,
  getTextColor,
  getTextSize,
} from "./MVTRendering/MVTLayerProps";
import type { Extent } from "@common/ColumnConfig/mapConstants";
import {
  getMVTLayerNames,
  renderMVTSubLayers,
} from "./MVTRendering/renderMVTSubLayers";

export const DEFAULT_PNG_TILE_URLS = [
  // 'http://{s}.tile.stamen.com/watercolor/{z}/{x}/{y}.jpg'
  // http://stamen-tiles-c.a.ssl.fastly.net/watercolor/{z}/{x}/{y}.jpg

  "https://a.tile.openstreetmap.org/{z}/{x}/{y}.png",
  "https://b.tile.openstreetmap.org/{z}/{x}/{y}.png",
  "https://c.tile.openstreetmap.org/{z}/{x}/{y}.png",

  // "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
];

export const DEFAULT_VECTOR_TILE_URLS = [
  "https://vector.openstreetmap.org/shortbread_v1/{z}/{x}/{y}.mvt",
];

export function makeTileLayer(
  {
    opacity = 1,
    desaturate = 22,
    tileURLs = DEFAULT_PNG_TILE_URLS,
    onTilesLoad = undefined,
    showBorder = false,
    tileSize = 256, // 256 / devicePixelRatio; // or 512
    zoomOffset = 0,
  } = {},
  deckGlLibs: DeckGlLibs,
): TileLayer {
  if (
    !Array.isArray(tileURLs) ||
    !tileURLs.find((url) => typeof url === "string")
  ) {
    tileURLs = DEFAULT_PNG_TILE_URLS;
  }
  tileURLs = tileURLs.map((url) => url.trim());

  if (tileURLs.some(isVectorTileURL)) {
    return new deckGlLibs.lib.MVTBasemapLayer({
      id: "basemap-vector",
      data: tileURLs,
      loaders: deckGlLibs.mvtLoaders,
      binary: false,
      fetch: (url, { loadOptions, signal }) => {
        const { mvt, core } = loadOptions as MVTLoaderOptions;
        return deckGlLibs.lib.load(url, deckGlLibs.mvtLoaders, {
          core: { ...core, fetch: { signal } },
          mvt: {
            ...mvt,
            workerUrl: "/mvt-worker.js",
            layers: getMVTLayerNames(mvt?.tileIndex?.z ?? 0),
          },
        });
      },
      minZoom: 0,
      maxZoom: 14,
      opacity,
      pointType: "text",
      getLineColor,
      getFillColor,
      getLineWidth,
      lineWidthUnits: "meters",
      lineWidthMinPixels: 0.6,
      lineWidthMaxPixels: 12,
      lineJointRounded: true,
      renderSubLayers: (props) => renderMVTSubLayers(props, deckGlLibs),
      getText,
      getTextColor,
      getTextSize,
      stroked: false,
      // picking: true
    });
  }

  return new deckGlLibs.lib.TileLayer({
    id: "basemap",
    TilesetClass: deckGlLibs.lib._Tileset2D,
    opacity,
    desaturate,
    transparentColor: [255, 255, 255, 255],

    /**
     * https://www.trailnotes.org/FetchMap/TileServeSource.html
     * 
        https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{Y}/{X}.jpg
     */

    // https://wiki.openstreetmap.org/wiki/Slippy_map_tilenames#Tile_servers
    data: tileURLs,

    // Since these OSM tiles support HTTP/2, we can make many concurrent requests
    // and we aren't limited by the browser to a certain number per domain.
    maxRequests: 20,

    pickable: true,
    onViewportLoad: onTilesLoad,
    autoHighlight: showBorder,
    highlightColor: [60, 60, 60, 40],
    // https://wiki.openstreetmap.org/wiki/Zoom_levels
    minZoom: 0,
    maxZoom: 19,
    tileSize,
    zoomOffset,
    renderSubLayers: (props) => {
      const {
        bbox: { west, south, east, north },
      } = props.tile as { bbox: any };

      return [
        new deckGlLibs.lib.BitmapLayer(props as any, {
          data: undefined, // null
          image: props.data as any,
          bounds: [west, south, east, north],
        }),
        showBorder &&
          new deckGlLibs.lib.PathLayer({
            id: `${props.id}-border`,
            visible: props.visible,
            data: [
              [
                [west, north],
                [west, south],
                [east, south],
                [east, north],
                [west, north],
              ],
            ],
            getPath: (d) => d,
            getColor: [255, 0, 0],
            widthMinPixels: 4,
          }),
      ];
    },
  } as TileLayerProps);
}

type MakeImageLayerArgs = {
  url: string;
  bounds: Extent;
  opacity?: number;
  desaturate?: number;
  sharpImage?: boolean;
  deckGlLibs: DeckGlLibs;
};
export function makeImageLayer({
  bounds,
  url,
  opacity = 1,
  desaturate = 0,
  sharpImage = false,
  deckGlLibs,
}: MakeImageLayerArgs) {
  return new deckGlLibs.lib.BitmapLayer({
    opacity,
    transparentColor: [255, 255, 255, 255],
    desaturate,
    id: "bitmap-layer",
    bounds,
    image: url,

    /** To remove smoothing and achieve a pixelated appearance: */
    textureParameters:
      !sharpImage ? undefined : (
        {
          minFilter: "nearest",
          magFilter: "nearest",
        }
      ),

    coordinateSystem: "cartesian",
  });
}

export const isVectorTileURL = (url: string) => {
  const trimmedURL = url.trim();
  return trimmedURL.endsWith(".pbf") || trimmedURL.endsWith(".mvt");
};
