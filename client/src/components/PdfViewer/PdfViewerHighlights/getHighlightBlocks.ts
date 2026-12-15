import type { AnnotationRect } from "@common/annotationText";

type Line = { left: number; top: number; right: number; bottom: number };

export type HighlightBlock = AnnotationRect & { lines: Line[] };

const padding = 2;

export const getHighlightBlocks = (
  rects: AnnotationRect[],
): HighlightBlock[] => {
  const blocks: HighlightBlock[] = [];
  for (const line of getTextLines(rects)) {
    const block = blocks.at(-1);
    const previous = block?.lines.at(-1);
    const { left, top, right, bottom } = line;
    if (
      !block ||
      !previous ||
      left >= previous.right ||
      right <= previous.left ||
      top - previous.bottom > (bottom - top) / 2
    ) {
      blocks.push({
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
        lines: [line],
      });
      continue;
    }

    /* Meet halfway between lines so the outline and hit areas share an edge. */
    previous.bottom = line.top = (previous.bottom + top) / 2;
    block.lines.push(line);
    const blockRight = Math.max(block.x + block.width, right);
    block.x = Math.min(block.x, left);
    block.width = blockRight - block.x;
    block.height = bottom - block.y;
  }
  return blocks;
};

const getTextLines = (rects: AnnotationRect[]) => {
  const lines: Line[] = [];
  for (const { x, y, width, height } of rects.toSorted((a, b) => a.y - b.y)) {
    const previous = lines.at(-1);
    const right = x + width;
    const bottom = y + height;
    /* PDF.js can split a line into several text runs with different fonts. */
    if (
      previous &&
      previous.bottom - y >=
        Math.min(height, previous.bottom - previous.top) / 2
    ) {
      previous.left = Math.min(previous.left, x);
      previous.right = Math.max(previous.right, right);
      previous.bottom = Math.max(previous.bottom, bottom);
    } else {
      lines.push({ left: x, top: y, right, bottom });
    }
  }
  return lines.map(({ left, top, right, bottom }) => ({
    left: left - padding,
    top: top - padding,
    right: right + padding,
    bottom: bottom + padding,
  }));
};
