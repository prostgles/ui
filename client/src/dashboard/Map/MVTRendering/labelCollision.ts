import type { Viewport } from "deck.gl";
import type { StreetAnchor } from "./getStreetLabel";

export enum LabelPlacement {
  Fixed,
  Sliding,
  Clipped,
}

export type CollisionCandidate = {
  bounds: LabelBounds;
  streetAnchor: StreetAnchor | undefined;
  placement: LabelPlacement;
};

export const filterLabelCollisions = <Candidate extends CollisionCandidate>(
  candidates: Candidate[],
): Candidate[] => {
  const acceptedBounds: LabelBounds[] = [];
  const labeledPaths = new Set<StreetAnchor["path"]>();
  const readableStreets = new Set<StreetAnchor["street"]>();
  return candidates.filter(({ bounds, streetAnchor, placement }) => {
    if (
      streetAnchor &&
      (labeledPaths.has(streetAnchor.path) ||
        (streetAnchor.sliding && readableStreets.has(streetAnchor.street)))
    )
      return false;
    if (
      acceptedBounds.some(
        (other) =>
          bounds.left < other.right &&
          bounds.right > other.left &&
          bounds.top < other.bottom &&
          bounds.bottom > other.top,
      )
    )
      return false;
    acceptedBounds.push(bounds);
    if (streetAnchor) {
      labeledPaths.add(streetAnchor.path);
      if (placement !== LabelPlacement.Clipped)
        readableStreets.add(streetAnchor.street);
    }
    return true;
  });
};

export const getLabelBounds = (
  [x = 0, y = 0]: number[],
  width: number,
  height: number,
  viewport: Viewport,
  angle = 0,
): LabelBounds | undefined => {
  const radians = (angle * Math.PI) / 180;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));
  const halfWidth = (width * cosine + height * sine) / 2 + 4;
  const halfHeight = (width * sine + height * cosine) / 2 + 4;
  if (
    x + halfWidth < 0 ||
    x - halfWidth > viewport.width ||
    y + halfHeight < 0 ||
    y - halfHeight > viewport.height
  )
    return;
  return {
    left: x - halfWidth,
    right: x + halfWidth,
    top: y - halfHeight,
    bottom: y + halfHeight,
  };
};

export type LabelBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};
