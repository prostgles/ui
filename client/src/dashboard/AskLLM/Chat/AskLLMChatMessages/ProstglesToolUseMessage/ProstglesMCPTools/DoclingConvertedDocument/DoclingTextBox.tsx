import React, { useLayoutEffect, useRef } from "react";
import type { DoclingBBox, DoclingDocument } from "./DoclingDocument";

type PageSize = DoclingDocument["pages"][string]["size"];
const lineHeight = 1.1;

export const DoclingTextBox = ({
  bbox,
  pageSize,
  showOnHover,
  text,
}: {
  bbox: DoclingBBox;
  pageSize: PageSize;
  showOnHover: boolean;
  text: string;
}) => {
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || !text) {
      return;
    }
    const observer = (textBoxObserver ??= new ResizeObserver(fitText));
    observer.observe(box);
    return () => observer.unobserve(box);
  }, [text]);

  return (
    <div
      ref={boxRef}
      title={text}
      className={`ta-start bg-color-2${showOnHover ? " show-on-hover" : ""}`}
      style={{
        ...getDoclingBoxStyle(bbox, pageSize),
        ...doclingTextStyle,
      }}
    >
      {text}
    </div>
  );
};

export const getDoclingBoxStyle = (
  { l, t, r, b, coord_origin }: DoclingBBox,
  { width, height }: PageSize,
): React.CSSProperties => ({
  position: "absolute",
  left: `${(l * 100) / width}%`,
  top: `${((coord_origin === "BOTTOMLEFT" ? height - t : t) * 100) / height}%`,
  width: `${((r - l) * 100) / width}%`,
  height: `${(Math.abs(b - t) * 100) / height}%`,
});

export const doclingTextStyle = {
  overflow: "hidden",
  whiteSpace: "pre-wrap",
  overflowWrap: "anywhere",
  lineHeight,
} satisfies React.CSSProperties;

let textBoxObserver: ResizeObserver | undefined;

const fitText = (entries: ResizeObserverEntry[]) => {
  fitDoclingText(entries.map(({ target }) => target));
};

/* Search for the largest font that fits after wrapping. Batch writes before
 * reading overflow so the browser lays out all resized boxes together. */
export const fitDoclingText = (elements: Element[]) => {
  const boxes = elements.flatMap((element) => {
    if (
      !(element instanceof HTMLElement) ||
      !element.clientWidth ||
      !element.clientHeight
    ) {
      return [];
    }
    const max = element.clientHeight / lineHeight;
    return [{ element, min: 0, max, fontSize: max }];
  });

  let pending = boxes;
  while (pending.length) {
    for (const { element, fontSize } of pending) {
      element.style.fontSize = `${fontSize}px`;
    }
    pending = pending.filter((box) => {
      const { element } = box;
      if (
        element.scrollWidth > element.clientWidth ||
        element.scrollHeight > element.clientHeight
      ) {
        box.max = box.fontSize;
      } else {
        box.min = box.fontSize;
      }
      box.fontSize = (box.min + box.max) / 2;
      return box.max - box.min > 0.1;
    });
  }
  for (const { element, min } of boxes) {
    element.style.fontSize = `${min}px`;
  }
};
