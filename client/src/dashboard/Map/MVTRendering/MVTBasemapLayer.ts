import { _memoize } from "@deck.gl/core";
import { MVTLayer } from "deck.gl";
import type { AccessorFunction, Layer, Viewport } from "deck.gl";
import type { Position } from "geojson";
import type { CollisionFilteredTextLayer } from "./CollisionFilteredTextLayer";
import { getText, getTextSize, MVT_LABEL_FONT } from "./MVTLayerProps";
import { getLabelBounds, type LabelBounds } from "./labelCollision";
import { getStreetLabels, type BasemapLabelFeature } from "./getStreetLabel";
import {
  getConnectedStreetLabels,
  type LabelTileLayer,
} from "./getConnectedStreetLabels";

export class MVTBasemapLayer extends MVTLayer {
  static layerName = "MVTBasemapLayer";

  private readonly getStreetGroups = _memoize(getConnectedStreetLabels);

  renderLayers() {
    super.renderLayers();
    const { viewport } = this.context;
    const { tileset } = this.state;
    const labelLayers: LabelTileLayer[] = [];
    const geometryLayers: Layer[] = [];
    for (const tile of tileset?.tiles ?? []) {
      for (const layer of tile.layers ?? []) {
        if (!layer.id.endsWith("-labels")) {
          geometryLayers.push(layer);
          continue;
        }
        if (tile.isVisible) labelLayers.push(layer as LabelTileLayer);
      }
    }

    const streetGroups =
      viewport.zoom >= 12 ?
        this.getStreetGroups({ layers: labelLayers })
      : undefined;
    /* Labels from every tile must be drawn above all basemap geometry. */
    return [
      geometryLayers,
      labelLayers.map((layer) =>
        renderTileLabels(layer, viewport, streetGroups),
      ),
    ];
  }
}

const renderTileLabels = (
  layer: LabelTileLayer,
  viewport: Viewport,
  streetGroups: Map<Position[], Position[]> | undefined,
) => {
  const project = (coordinates: number[]) =>
    projectTilePoint(coordinates, layer.props.tile.index, viewport);
  const candidates: LabelCandidate[] = [];
  for (const sourceFeature of layer.props.data) {
    const text = getText(sourceFeature);
    if (!text) continue;
    const size = getTextSize(sourceFeature);
    const width = getLabelWidth(text) * size;
    const labels =
      sourceFeature.geometry.type === "Point" ? [sourceFeature]
      : streetGroups ?
        getStreetLabels(
          sourceFeature,
          project,
          viewport,
          width,
          size,
          streetGroups,
        )
      : [];
    for (const feature of labels) {
      if (feature.geometry.type !== "Point") continue;
      const bounds = getLabelBounds(
        project(feature.geometry.coordinates),
        width,
        size * 1.2,
        viewport,
        Number(feature.properties?.labelAngle ?? 0),
      );
      if (bounds) candidates.push({ feature, bounds, size, text });
    }
  }

  candidates.sort(
    (first, second) =>
      second.size - first.size ||
      Number(second.feature.properties?.population ?? 0) -
        Number(first.feature.properties?.population ?? 0) ||
      first.text.localeCompare(second.text) ||
      first.bounds.left - second.bounds.left ||
      first.bounds.top - second.bounds.top,
  );
  const features = candidates.map(({ feature }) => feature);
  const getCollisionPriority: AccessorFunction<unknown, number> = (
    _label,
    { index },
  ) => Number(features[index]?.properties?.population ?? 0);
  return layer.clone({
    data: features,
    _subLayerProps: {
      ...layer.props._subLayerProps,
      "points-text": {
        ...layer.props._subLayerProps?.["points-text"],
        getCollisionPriority,
        getStreetAnchor: (index: number) => features[index]?.streetAnchor,
      } satisfies Partial<CollisionFilteredTextLayer["props"]>,
    },
  });
};

type LabelCandidate = {
  feature: BasemapLabelFeature;
  bounds: LabelBounds;
  size: number;
  text: string;
};

const labelContext = document.createElement("canvas").getContext("2d")!;
labelContext.font = `${MVT_LABEL_FONT.weight} 64px ${MVT_LABEL_FONT.family}`;
const characterWidths = new Map<string, number>();
const getLabelWidth = (text: string) =>
  Array.from(text).reduce((total, character) => {
    let width = characterWidths.get(character);
    if (width === undefined) {
      /* Match deck.gl's per-character advances, without canvas kerning. */
      width = labelContext.measureText(character).width / 64;
      characterWidths.set(character, width);
    }
    return total + width;
  }, 0);

const projectTilePoint = (
  coordinates: number[],
  tile: { x: number; y: number; z: number },
  viewport: Viewport,
) => {
  const [tileX = 0, tileY = 0] = coordinates;
  const longitude = ((tile.x + tileX) / 2 ** tile.z) * 360 - 180;
  const latitude =
    (Math.atan(
      Math.sinh(Math.PI * (1 - (2 * (tile.y + tileY)) / 2 ** tile.z)),
    ) *
      180) /
    Math.PI;
  return viewport.project([longitude, latitude]);
};