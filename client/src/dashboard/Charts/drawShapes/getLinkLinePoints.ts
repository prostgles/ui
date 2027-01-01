import type { LinkLine, Rectangle } from "../CanvasChart";
import type { ShapeV2 } from "./drawShapes";

const controlPointFactor = 0.4;
const maxBranchWidth = 32;

type HorizontalSide = "left" | "right";

export const getLinkLines = (
  shapes: (ShapeV2 | LinkLine)[],
  linkLine: LinkLine,
) => {
  const { sourceId, targetId, yOffsets, junction } = linkLine;
  const r1 = shapes.find(
    (r): r is Rectangle => r.type === "rectangle" && r.id === sourceId,
  );
  const r2 = shapes.find(
    (r): r is Rectangle => r.type === "rectangle" && r.id === targetId,
  );
  if (!r1 || !r2) {
    return;
  }
  const [x1, y1] = r1.coords;
  const [x2, y2] = r2.coords;

  const sourceSideXs = {
    left: x1,
    right: x1 + r1.w,
  } satisfies Record<HorizontalSide, number>;
  const targetSideXs = {
    left: x2,
    right: x2 + r2.w,
  } satisfies Record<HorizontalSide, number>;

  const sidePairs = (
    [
      ["left", "left"],
      ["left", "right"],
      ["right", "left"],
      ["right", "right"],
    ] as const
  ).map(([sourceSide, targetSide]) => ({
    sourceSide,
    targetSide,
    distance: Math.abs(sourceSideXs[sourceSide] - targetSideXs[targetSide]),
  }));

  const { sourceSide, targetSide, distance } = sidePairs.reduce(
    (best, current) => (current.distance < best.distance ? current : best),
  );

  /* Stacked tables can fan out past their edges even when the edges align. */
  const limitToGap =
    sourceSide !== targetSide && y1 < y2 + r2.h && y2 < y1 + r1.h;
  const width =
    limitToGap ? Math.min(maxBranchWidth, distance / 4) : maxBranchWidth;
  const manyOffsets = linkLine.cardinality === "one-to-many" ? [0, 3, -3] : [0];

  const groups =
    junction ?
      [{ pairs: yOffsets, center: junction }]
    : yOffsets.map((pair) => ({ pairs: [pair], center: pair }));
  return groups.flatMap(({ pairs, center }) => {
    /* Separate the ends of a loop returning to the same row. */
    const loopInset =
      sourceId === targetId && center.source === center.target ?
        linkLine.lineWidth * 2
      : 0;
    const sourceRows = pairs.map(({ source }) => y1 + source - loopInset);
    const targetRows = pairs.map(({ target }) => y2 + target + loopInset);
    const sourceY = y1 + center.source - loopInset;
    const targetY = y2 + center.target + loopInset;
    const dy = targetY - sourceY;
    const slope = dy / (2 * Math.max(distance, Math.abs(dy), 1));
    const source = getLinkEnd({
      x: sourceSideXs[sourceSide],
      y: sourceY,
      rows: sourceRows,
      side: sourceSide,
      width,
      slope,
      offsets: [0],
    });
    const target = getLinkEnd({
      x: targetSideXs[targetSide],
      y: targetY,
      rows: targetRows,
      side: targetSide,
      width,
      slope: -slope,
      offsets: manyOffsets.map((offset) => offset / 2),
    });

    const dx = Math.abs(target.point.x - source.point.x);
    const horizontalOffset = Math.min(
      140,
      limitToGap && source.branches.length ? dx / 2 : Infinity,
      Math.max(24, dx * controlPointFactor, Math.abs(dy) * 0.12),
    );

    /* Only the last segment widens at the many end of the relationship. */
    const offsets = target.branches.length ? [0] : manyOffsets;
    const curves = offsets.map((offset) => ({
      startPoint: source.point,
      endPoint: { x: target.point.x, y: target.point.y + offset },
      controlPoint1: {
        x: source.point.x + horizontalOffset * source.direction,
        y: source.point.y + horizontalOffset * source.slope,
      },
      controlPoint2: {
        x: target.point.x + horizontalOffset * target.direction,
        y: target.point.y + horizontalOffset * target.slope + offset,
      },
    }));
    return [...source.branches, ...curves, ...target.branches];
  });
};

const getLinkEnd = ({
  x,
  y,
  rows,
  side,
  width,
  slope,
  offsets,
}: {
  x: number;
  y: number;
  rows: number[];
  side: HorizontalSide;
  width: number;
  slope: number;
  offsets: number[];
}) => {
  const direction = side === "right" ? 1 : -1;
  if (rows.length === 1) {
    return { point: { x, y }, direction, slope: 0, branches: [] };
  }

  /* All the branches meet the shared curve with the same tangent. */
  const dx = width * direction;
  const dy = width * slope;
  const point = { x: x + dx, y: y + dy };
  const controlPoint2 = { x: x + dx / 2, y: y + dy / 2 };
  const branches = rows.flatMap((rowY) =>
    offsets.map((offset) => ({
      startPoint: { x, y: rowY + offset },
      controlPoint1: {
        x: x + dx * controlPointFactor,
        y: rowY + offset + dy * controlPointFactor + (y - rowY) * 0.1,
      },
      controlPoint2,
      endPoint: point,
    })),
  );
  return { point, direction, slope, branches };
};
