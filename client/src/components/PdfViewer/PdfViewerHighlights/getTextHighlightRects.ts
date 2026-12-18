import {
  findAnnotationText,
  intersectAnnotationRects,
  type AnnotationTextSelection,
} from "@common/annotationText";
import type { RenderedPage } from "../usePdfContinuousScroll";
import { getHighlightBlocks, type HighlightBlock } from "./getHighlightBlocks";
import type { Highlight, HighlightRect } from "./PdfViewerHighlights";

export const getTextHighlightRects = (
  highlight: Highlight,
  page: RenderedPage,
): HighlightBlock[] =>
  highlight.text_selections
    .filter((selection) => selection.page === page.page)
    .flatMap((selection) =>
      getHighlightBlocks(getSelectionRects(selection, page)),
    );

const getSelectionRects = (
  selection: AnnotationTextSelection,
  { element, textLayer, scale, isReflowed }: RenderedPage,
): HighlightRect[] => {
  if (selection.rects?.length) {
    return selection.rects;
  }
  /* Docling bounds only apply to the original page layout. */
  const fallbackRects = isReflowed ? [] : (selection.bounds ?? []);
  if (!textLayer.textContent.trim()) {
    return fallbackRects;
  }
  const bounds = element.getBoundingClientRect();
  const toPageRect = (r: DOMRect): HighlightRect => ({
    x: (r.left - bounds.left) / scale,
    y: (r.top - bounds.top) / scale,
    width: r.width / scale,
    height: r.height / scale,
  });
  const clip = (rect: HighlightRect) =>
    fallbackRects.length ?
      fallbackRects.flatMap((box) => intersectAnnotationRects(rect, box))
    : [rect];
  try {
    const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT);
    const nodes: {
      node: Text;
      start: number;
      end: number;
      bounds: HighlightRect;
    }[] = [];
    let text = "";
    let node: Node | null;
    while ((node = walker.nextNode())) {
      if (!node.textContent) continue;
      const nodeBounds = toPageRect(
        node.parentElement!.getBoundingClientRect(),
      );
      if (!clip(nodeBounds).length) continue;
      if (text) text += "\n";
      nodes.push({
        node: node as Text,
        start: text.length,
        end: text.length + node.textContent.length,
        bounds: nodeBounds,
      });
      text += node.textContent;
    }
    const findQuote = (quote: string) => {
      try {
        return findAnnotationText(text, quote);
      } catch (error) {
        if (!fallbackRects.length) {
          throw error;
        }
        // Docling may remove real hyphens at line breaks. Retry only inside its bounds.
        return findAnnotationText(text, quote, { ignoreHyphens: true });
      }
    };
    const start = findQuote(selection.startText).start;
    const end = findQuote(selection.endText).end;
    if (end <= start) return fallbackRects;
    const rects = nodes.flatMap(
      ({ node, start: nodeStart, end: nodeEnd, bounds: nodeBounds }) => {
        if (nodeEnd <= start || nodeStart >= end) return [];
        const range = document.createRange();
        range.setStart(node, Math.max(0, start - nodeStart));
        range.setEnd(node, Math.min(node.length, end - nodeStart));
        return Array.from(range.getClientRects()).flatMap((r) =>
          intersectAnnotationRects(toPageRect(r), nodeBounds).flatMap(clip),
        );
      },
    );
    return rects.length ? rects : fallbackRects;
  } catch {
    // Extraction and PDF text can differ; retain the supplied element geometry.
    return fallbackRects;
  }
};
