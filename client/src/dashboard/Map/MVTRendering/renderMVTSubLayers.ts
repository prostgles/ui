import type { MVTLayerProps } from "deck.gl";
import type { Feature } from "geojson";
import type { DeckGlLibs } from "../DeckGLWrapped";
import {
  getText,
  MVT_BUILDING_OUTLINE,
  MVT_LABEL_FONT,
  STREET_LABEL_LAYER,
} from "./MVTLayerProps";

type TileRenderProps = Parameters<
  NonNullable<MVTLayerProps["renderSubLayers"]>
>[0];

export const renderMVTSubLayers = (
  props: TileRenderProps,
  { lib, extensions }: DeckGlLibs,
) => {
  const { data, ...layerProps } = props;
  const tileZoom = props.tile.index.z;
  const tileFeatures = data as Feature[];
  const features =
    tileZoom < DETAIL_ZOOM ?
      tileFeatures.filter((feature) => isOverviewFeature(feature, tileZoom))
    : tileFeatures;

  return MVT_RENDER_GROUPS.flatMap(({ id, layerNames }) => {
    const groupFeatures = features.filter((feature) =>
      layerNames.some(
        (layerName) => layerName === feature.properties?.layerName,
      ),
    );
    if (!groupFeatures.length) return [];

    return new lib.GeoJsonLayer(layerProps, {
      id: `${props.id}-${id}`,
      data: id === "labels" ? getLabelFeatures(groupFeatures) : groupFeatures,
      ...(id === "buildings" && {
        stroked: true,
        /* Color and width accessors let building outlines reuse the street vertex layout. */
        getLineColor: () => MVT_BUILDING_OUTLINE,
      }),
      ...(id === "labels" && {
        textCharacterSet: "auto",
        textFontFamily: MVT_LABEL_FONT.family,
        textFontWeight: MVT_LABEL_FONT.weight,
        textFontSettings: { sdf: true },
        textOutlineColor: [255, 255, 255],
        textOutlineWidth: 3,
        getTextAngle: (feature: Feature) =>
          Number(feature.properties?.labelAngle ?? 0),
      }),
      _subLayerProps: {
        ...(id === "labels" && {
          "points-text": {
            type: lib.CollisionFilteredTextLayer,
            background: true,
            collisionPriority: 0,
          },
        }),
        "polygons-stroke": {
          widthUnits: "pixels",
          widthMinPixels: 0,
          getWidth: () => 0.8,
        },
        ...(id === "ferries" && {
          linestrings: {
            extensions: [
              ...(props.extensions ?? []),
              new extensions.PathStyleExtension({ dash: true }),
            ],
            widthUnits: "pixels",
            getWidth: 1,
            getDashArray: [8, 6],
          },
        }),
      },
    });
  });
};

const DETAIL_ZOOM = 10;

/* Draw water routes below bridge decks, and station roofs above their tracks. */
const MVT_RENDER_GROUPS = [
  { id: "land", layerNames: ["land", "sites"] },
  { id: "water-lines", layerNames: ["water_lines"] },
  { id: "water", layerNames: ["ocean", "water_polygons"] },
  { id: "ferries", layerNames: ["ferries"] },
  {
    id: "structures",
    layerNames: [
      "pier_lines",
      "pier_polygons",
      "dam_lines",
      "dam_polygons",
      "street_polygons",
      "bridges",
    ],
  },
  { id: "streets", layerNames: ["streets", "boundaries", "aerialways"] },
  { id: "buildings", layerNames: ["buildings"] },
  {
    id: "labels",
    layerNames: [
      "place_labels",
      "water_polygons_labels",
      "boundary_labels",
      "street_labels_points",
      STREET_LABEL_LAYER,
      "streets_polygons_labels",
      "public_transport",
    ],
  },
] as const;

const ALL_LAYERS = MVT_RENDER_GROUPS.flatMap(({ layerNames }) => layerNames);

type MVTLayerName = (typeof ALL_LAYERS)[number];
const OVERVIEW_LAYERS = [
  "ocean",
  "water_polygons",
  "water_polygons_labels",
  "boundaries",
  "boundary_labels",
  "place_labels",
] satisfies MVTLayerName[];
const OVERVIEW_WITH_ROADS = [
  ...OVERVIEW_LAYERS,
  "streets",
] satisfies MVTLayerName[];

/* Skip whole source layers in the worker before it decodes their coordinates. */
export const getMVTLayerNames = (tileZoom: number) => {
  if (tileZoom >= DETAIL_ZOOM) return ALL_LAYERS;
  return tileZoom >= 8 ? OVERVIEW_WITH_ROADS : OVERVIEW_LAYERS;
};

const isOverviewFeature = ({ properties }: Feature, tileZoom: number) => {
  switch (properties?.layerName) {
    case "streets":
      return properties.kind === "motorway";
    case "boundaries":
    case "boundary_labels":
      return properties.admin_level === 2;
    case "water_polygons":
    case "water_polygons_labels":
      /* One square kilometre at z8, scaled by the area covered by each tile. */
      return (
        properties.way_area == null ||
        properties.way_area >= 1_000_000 * 4 ** (8 - tileZoom)
      );
    default:
      return true;
  }
};

const getLabelFeatures = (features: Feature[]) => {
  const placeLabelKeys = new Set<string>();
  const labelFeatures = features.flatMap((feature) =>
    (
      feature.properties?.layerName === STREET_LABEL_LAYER &&
      feature.geometry.type === "MultiLineString"
    ) ?
      feature.geometry.coordinates.map((coordinates): Feature => ({
        ...feature,
        geometry: { type: "LineString", coordinates },
      }))
    : feature,
  );
  return labelFeatures.filter((feature) => {
    const label = getText(feature);
    if (!label) return false;
    if (feature.geometry.type === "Point") {
      const [x = 0, y = 0] = feature.geometry.coordinates;
      if (x < 0 || x >= 1 || y < 0 || y >= 1) return false;
    }
    const { layerName, kind, name, population } = feature.properties ?? {};
    if (layerName !== "place_labels" || !population) return true;

    /* The tiles can contain both a settlement node and its boundary label. */
    const placeLabelKey = JSON.stringify([kind, name || label, population]);
    if (placeLabelKeys.has(placeLabelKey)) return false;
    placeLabelKeys.add(placeLabelKey);
    return true;
  });
};
