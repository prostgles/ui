import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  doclingTextStyle,
  fitDoclingText,
} from "src/dashboard/AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/DoclingConvertedDocument/DoclingTextBox";
import type { ExtractedPage } from "./getFilePreview";
import type { RenderedPage } from "./usePdfContinuousScroll";

export const PdfViewerDoclingTextOverlay = ({
  extracted,
  pdfPage,
  imageUrl,
  pageWidth,
  showDoclingOverlay,
  registerPage,
}: {
  extracted: ExtractedPage;
  pdfPage?: RenderedPage;
  imageUrl?: string;
  pageWidth: number;
  showDoclingOverlay: boolean;
  registerPage: (page: RenderedPage) => VoidFunction;
}) => {
  const { page_number: page, page_text, segments, size } = extracted;
  const textRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const [imageStatus, setImageStatus] = useState<
    "loading" | "loaded" | "failed"
  >("loading");
  const positioned = !!segments?.length && !!(size || pdfPage);
  const showImage = imageUrl && imageStatus !== "failed";
  /* Text below an unsized image moves when the image finishes loading. */
  const waitingForImage = !positioned && showImage && imageStatus === "loading";
  const transparent =
    positioned && (pdfPage || showImage) && !showDoclingOverlay;
  /* Use a fixed line width so text-only selections survive zoom and resize. */
  const scale =
    pdfPage?.scale ?? pageWidth / (positioned && size ? size.width : 760);

  useLayoutEffect(() => {
    const textLayer = textRef.current;
    const element = pdfPage?.element ?? pageRef.current;
    if (!textLayer || !element || waitingForImage) {
      return;
    }
    if (positioned) {
      fitDoclingText(Array.from(textLayer.children));
    }
    return registerPage({
      page,
      scale,
      element,
      textLayer,
      isReflowed: !positioned,
      overlayElement: pdfPage?.overlayElement ?? element,
    });
  }, [
    extracted,
    page,
    pdfPage,
    positioned,
    registerPage,
    scale,
    waitingForImage,
  ]);

  const layer = (
    <div
      ref={textRef}
      className="pdf-viewer__extracted-text"
      style={{
        zoom: scale,
        ...(positioned ?
          { position: "absolute", inset: 0 }
        : { padding: 40, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }),
        color: transparent ? "transparent" : "#171717",
      }}
    >
      {positioned ?
        segments.map(({ start, end, bounds }) => (
          <div
            key={start}
            style={{
              ...doclingTextStyle,
              position: "absolute",
              left: bounds.x,
              top: bounds.y,
              width: bounds.width,
              height: bounds.height,
              background: transparent ? undefined : "white",
            }}
          >
            {page_text.slice(start, end)}
          </div>
        ))
      : page_text}
    </div>
  );

  if (pdfPage) {
    return createPortal(layer, pdfPage.overlayElement);
  }
  return (
    <div
      ref={pageRef}
      className="pdf-viewer__extracted-page"
      style={{
        width: pageWidth,
        height: positioned && size ? size.height * scale : undefined,
      }}
    >
      {showImage && (
        <img
          src={imageUrl}
          alt={`Page ${page}`}
          draggable={false}
          style={{
            display: "block",
            width: "100%",
            height: positioned ? "100%" : "auto",
          }}
          onLoad={() => setImageStatus("loaded")}
          onError={() => setImageStatus("failed")}
        />
      )}
      {imageStatus === "failed" && (
        <div role="status" className="p-p5 bg-color-1">
          Image preview unavailable. Showing extracted text.
        </div>
      )}
      {layer}
    </div>
  );
};
