import type { _Tile2DHeader } from "@deck.gl/geo-layers";
import type { GeoJsonLayer } from "deck.gl";
import type { Feature, GeoJsonProperties, Position } from "geojson";
import { getVisibleLineRange } from "./getStreetLabel";
import { getText, STREET_LABEL_LAYER } from "./MVTLayerProps";

export type LabelTileLayer = GeoJsonLayer<
  GeoJsonProperties,
  { tile: _Tile2DHeader; data: Feature[] }
>;

export const getConnectedStreetLabels = ({
  layers,
}: {
  layers: LabelTileLayer[];
}) => {
  const segmentsByName = new Map<string, StreetSegment[]>();
  const streetGroups = new Map<Position[], Position[]>();
  for (const { props } of layers) {
    for (const feature of props.data) {
      if (
        feature.properties?.layerName !== STREET_LABEL_LAYER ||
        feature.geometry.type !== "LineString"
      )
        continue;
      const path = feature.geometry.coordinates;
      const name = getText(feature);
      const segments = segmentsByName.get(name) ?? [];
      segments.push({ path, tile: props.tile.index });
      segmentsByName.set(name, segments);
      streetGroups.set(path, path);
    }
  }
  for (const segments of segmentsByName.values()) {
    if (segments.length > 1) connectStreetSegments(segments, streetGroups);
  }
  return streetGroups;
};

type StreetSegment = { path: Position[]; tile: _Tile2DHeader["index"] };
const connectStreetSegments = (
  segments: StreetSegment[],
  parents: Map<Position[], Position[]>,
) => {
  const getStreet = (path: Position[]): Position[] => {
    let root = path;
    let parent = parents.get(root);
    while (parent && root !== parent) {
      root = parent;
      parent = parents.get(root);
    }
    if (path !== root) parents.set(path, root);
    return root;
  };
  const connect = (a: Position[], b: Position[]) => {
    const first = getStreet(a);
    const second = getStreet(b);
    if (first !== second) parents.set(second, first);
  };

  type Crossing = {
    path: Position[];
    offset: number;
    precision: number;
    near: boolean;
  };
  const ends = new Map<string, Position[]>();
  const edges = new Map<string, Crossing[]>();
  for (const { path, tile } of segments) {
    const scale = 2 ** tile.z;
    for (const [x, y] of getTileEndpoints(path)) {
      const worldX = (tile.x + x) / scale;
      const worldY = (tile.y + y) / scale;
      const key = `${worldX},${worldY}`;
      const other = ends.get(key);
      if (other === path) continue;
      if (other) connect(path, other);
      else ends.set(key, path);

      const vertical = x === 0 || x === 1;
      if (!vertical && y !== 0 && y !== 1) continue;
      const edge = vertical ? `x${worldX}` : `y${worldY}`;
      const crossings = edges.get(edge) ?? [];
      crossings.push({
        path,
        offset: vertical ? worldY : worldX,
        precision: 1 / (SHORTBREAD_TILE_EXTENT * scale),
        near: (vertical ? x : y) === 0,
      });
      edges.set(edge, crossings);
    }
  }
  /* Buffered tiles may round a crossing one tile unit apart. Only join an unambiguous pair. */
  const withinRounding = (a: Crossing, b: Crossing | undefined) =>
    b && Math.abs(a.offset - b.offset) <= Math.max(a.precision, b.precision);
  for (const crossings of edges.values()) {
    crossings.sort((a, b) => a.offset - b.offset);
    for (const [index, first] of crossings.entries()) {
      const second = crossings[index + 1];
      if (
        second &&
        first.near !== second.near &&
        withinRounding(first, second) &&
        !withinRounding(first, crossings[index - 1]) &&
        !withinRounding(second, crossings[index + 2])
      ) {
        connect(first.path, second.path);
      }
    }
  }
  for (const { path } of segments) parents.set(path, getStreet(path));
};

const SHORTBREAD_TILE_EXTENT = 4096;
const endpointsByPath = new WeakMap<Position[], [number, number][]>();
const getTileEndpoints = (path: Position[]) => {
  const cached = endpointsByPath.get(path);
  if (cached) return cached;
  const endpoints: [number, number][] = [];
  const onEdge = (x: number, y: number) =>
    x === 0 || x === 1 || y === 0 || y === 1;
  for (const [index, end] of path.entries()) {
    const start = path[index - 1];
    if (!start) continue;
    const range = getVisibleLineRange(start, end, { width: 1, height: 1 });
    if (!range) continue;
    const [x1 = 0, y1 = 0] = start;
    const [x2 = 0, y2 = 0] = end;
    const add = (fraction: number) =>
      endpoints.push([x1 + (x2 - x1) * fraction, y1 + (y2 - y1) * fraction]);
    if (index === 1 || range[0] > 0 || onEdge(x1, y1)) add(range[0]);
    if (index === path.length - 1 || range[1] < 1 || onEdge(x2, y2))
      add(range[1]);
  }
  endpointsByPath.set(path, endpoints);
  return endpoints;
};
