import type { MapWindowInsertModel } from "../DashboardTypes";

export const OSM_TILE_URLS = {
  raster: [
    /* "http://{s}.tile.stamen.com/watercolor/{z}/{x}/{y}.jpg", */
    /* "http://stamen-tiles-c.a.ssl.fastly.net/watercolor/{z}/{x}/{y}.jpg", */
    "https://a.tile.openstreetmap.org/{z}/{x}/{y}.png",
    "https://b.tile.openstreetmap.org/{z}/{x}/{y}.png",
    "https://c.tile.openstreetmap.org/{z}/{x}/{y}.png",
    /* "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", */
  ],
  vector: ["https://vector.openstreetmap.org/shortbread_v1/{z}/{x}/{y}.mvt"],
} satisfies Record<NonNullable<MapWindowInsertModel["basemap"]>, string[]>;

export const MapExtentBehaviorOptions = [
  {
    key: "autoZoomToData",
    label: "Follow data",
    subLabel: "Will zoom to data extent on data change",
  },
  {
    key: "filterToMapBounds",
    label: "Follow map",
    subLabel: "Filters data to map bounds",
  },
  {
    key: "freeRoam",
    label: "Free roam",
    subLabel: "Map bounds filter not applied",
  },
] as const;

export type MapExtentBehaviorOptions =
  (typeof MapExtentBehaviorOptions)[number]["key"];

export type Extent = [number, number, number, number];
