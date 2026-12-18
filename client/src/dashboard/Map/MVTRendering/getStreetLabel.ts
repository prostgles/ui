import type { Viewport } from "deck.gl";
import type { Feature, Position } from "geojson";

export type StreetAnchor = {
  street: Position[];
  path: Position[];
  sliding: boolean;
};
export type BasemapLabelFeature = Feature & { streetAnchor?: StreetAnchor };

export const getStreetLabels = (
  feature: Feature,
  project: (coordinates: number[]) => number[],
  viewport: Viewport,
  textWidth: number,
  textSize: number,
  streetGroups: Map<Position[], Position[]>,
): BasemapLabelFeature[] => {
  const { geometry } = feature;
  const paths =
    geometry.type === "LineString" ? [geometry.coordinates]
    : geometry.type === "MultiLineString" ? geometry.coordinates
    : [];
  type Placement = { feature: BasemapLabelFeature; length: number };
  let fixed: Placement | undefined;
  let visible: Placement | undefined;
  for (const path of paths) {
    const street = streetGroups.get(path);
    const points = path.map((position) => ({
      position,
      screen: project(position),
    }));
    let run: typeof points = [];
    const placeRun = () => {
      const first = run.at(0);
      const last = run.at(-1);
      if (!first || !last) return;
      const [startX = 0, startY = 0] = first.screen;
      const [endX = 0, endY = 0] = last.screen;
      const length = Math.hypot(endX - startX, endY - startY);
      if (length < textWidth + 8) return;
      const range = getVisibleLineRange(first.screen, last.screen, viewport);
      if (!range) return;
      const [start, end] = range;
      let angle = (Math.atan2(startY - endY, endX - startX) * 180) / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      const getLabel = (fraction: number, sliding: boolean) => {
        const coordinates = first.position.map(
          (value, index) =>
            value + ((last.position[index] ?? value) - value) * fraction,
        );
        const [x = 0, y = 0] = coordinates;
        if (x < 0 || x >= 1 || y < 0 || y >= 1) return;
        return {
          ...feature,
          geometry: { type: "Point", coordinates },
          properties: { ...feature.properties, labelAngle: angle },
          ...(street && { streetAnchor: { street, path, sliding } }),
        } satisfies BasemapLabelFeature;
      };
      const fixedLabel =
        street && start <= 0.5 && end >= 0.5 && length > (fixed?.length ?? 0) ?
          getLabel(0.5, false)
        : undefined;
      if (fixedLabel) fixed = { feature: fixedLabel, length };

      const visibleLength = length * (end - start);
      if (
        visibleLength < textWidth + 8 ||
        visibleLength <= (visible?.length ?? 0)
      )
        return;
      const middle = (start + end) / 2;
      const label =
        middle === 0.5 && fixedLabel ? fixedLabel : getLabel(middle, true);
      if (label) visible = { feature: label, length: visibleLength };
    };
    for (const point of points) {
      const first = run.at(0);
      const previous = run.at(-1);
      if (first && previous) {
        const [startX = 0, startY = 0] = first.screen;
        const [endX = 0, endY = 0] = point.screen;
        const deltaX = endX - startX;
        const deltaY = endY - startY;
        const length = Math.hypot(deltaX, deltaY);
        const bends =
          !length ||
          run.some(({ screen: [x = 0, y = 0] }) => {
            const along =
              ((x - startX) * deltaX + (y - startY) * deltaY) / length;
            const distance =
              Math.abs((x - startX) * deltaY - (y - startY) * deltaX) / length;
            return along < 0 || along > length || distance > textSize / 3;
          });
        if (bends) {
          placeRun();
          run = [previous];
        }
      }
      run.push(point);
    }
    placeRun();
  }
  const labels = fixed ? [fixed.feature] : [];
  if (visible && visible.feature !== fixed?.feature)
    labels.push(visible.feature);
  return labels;
};

export const getVisibleLineRange = (
  first: number[],
  last: number[],
  viewport: Pick<Viewport, "width" | "height">,
) => {
  let start = 0;
  let end = 1;
  for (const [axis, limit] of [viewport.width, viewport.height].entries()) {
    const origin = first[axis] ?? 0;
    const delta = (last[axis] ?? 0) - origin;
    if (!delta) {
      if (origin < 0 || origin > limit) return;
      continue;
    }
    const near = -origin / delta;
    const far = (limit - origin) / delta;
    start = Math.max(start, Math.min(near, far));
    end = Math.min(end, Math.max(near, far));
    if (start >= end) return;
  }
  return [start, end] as const;
};
