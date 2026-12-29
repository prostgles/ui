import { clamp } from "../../../utils/utils";
import type { Rectangle } from "../../Charts/CanvasChart";
import { moveToEnd } from "./usePanShapes";
import type { SchemaShape } from "./useSchemaShapes";

const minHeaderPixels = 16;
export const headerFontSize = 22;
export const getOverviewFont = (size: number) => `bold ${size}px sans-serif`;

export const getShapesWithZoomedHeaders = (
  shapes: SchemaShape[],
  view: {
    scale: number;
    translate: { x: number; y: number };
    width: number;
    height: number;
    hoveredRectangle: Rectangle | undefined;
  },
) => {
  const { scale, translate, width, height, hoveredRectangle } = view;
  const targetSize = minHeaderPixels / scale;
  if (targetSize <= headerFontSize) {
    return shapes;
  }
  const padding = 5 / scale;
  const availableWidth = width / scale - 2 * padding;
  let expandedIndex = -1;
  const zoomed = shapes.map((shape, index): SchemaShape => {
    if (shape.type !== "rectangle" || !shape.children) {
      return shape;
    }
    const headerIndex = shape.children.findIndex(
      (child) => child.data?.overview,
    );
    const header = shape.children[headerIndex];
    if (header?.type !== "text" || !header.data?.overview) {
      return shape;
    }
    const { maxFontSize, fillStyle, widthPerEm } = header.data.overview;
    const hovered = shape.id === hoveredRectangle?.id;
    const size = Math.min(
      targetSize,
      hovered ? availableWidth / widthPerEm : maxFontSize,
    );
    const title = {
      ...header,
      fillStyle,
      font: getOverviewFont(size),
      data: { ...header.data, width: size * widthPerEm },
    };
    const children = shape.children.slice();
    children[headerIndex] = title;
    if (hovered) {
      const left = padding - translate.x / scale - shape.coords[0];
      const top = padding - translate.y / scale - shape.coords[1];
      const right = left + availableWidth;
      const bottom = top + height / scale - 2 * padding;
      const [x, y] = header.coords;
      title.coords = [
        clamp(x, left, right - title.data.width),
        clamp(y, top + size, bottom),
      ];
      /* Only a moved or enlarged title needs an opaque background above other shapes. */
      if (
        targetSize > maxFontSize ||
        title.coords[0] !== x ||
        title.coords[1] !== y
      ) {
        expandedIndex = index;
        moveToEnd(children, headerIndex);
        title.background = {
          fillStyle: shape.fillStyle,
          padding,
          borderRadius: padding,
        };
      }
    }
    return { ...shape, children };
  });
  moveToEnd(zoomed, expandedIndex);
  return zoomed;
};
