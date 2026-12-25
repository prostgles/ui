import { WebMercatorViewport } from "deck.gl";

export { load } from "@loaders.gl/core";
export {
  BitmapLayer,
  Deck,
  FlyToInterpolator,
  GeoJsonLayer,
  LinearInterpolator,
  MapView,
  OrthographicView,
  PathLayer,
  TileLayer,
  _Tileset2D,
} from "deck.gl";
export { WebMercatorViewport };
export { MVTBasemapLayer } from "./MVTRendering/MVTBasemapLayer";
export {
  CollisionFilteredTextLayer,
  updateLabelCollisions,
} from "./MVTRendering/CollisionFilteredTextLayer";

const mercator = new WebMercatorViewport();
export const mercatorUnitsPerDegree =
  mercator.projectFlat([1, 0])[0] - mercator.projectFlat([0, 0])[0];
