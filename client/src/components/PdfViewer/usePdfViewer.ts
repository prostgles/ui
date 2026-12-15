import * as pdfjsLib from "pdfjs-dist";
import { useEffect, useMemo, useRef, useState } from "react";

import "pdfjs-dist/web/pdf_viewer.css";
import type { PdfViewerProps } from "./PdfViewer";
import "./PdfViewer.css";
import { usePdfViewerHighlights } from "./PdfViewerHighlights/usePdfViewerHighlights";
import type { CreatedHighlight } from "./PdfViewerHighlights/PdfViewerHighlights";
import { getTextHighlightRects } from "./PdfViewerHighlights/getTextHighlightRects";
import { usePdfContinuousScroll } from "./usePdfContinuousScroll";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export const usePdfViewer = ({
  url,
  zoom,
  highlights = [],
  activeHighlightId,
  onHoverHighlight,
  onSelectHighlight,
  onClearHighlight,
  withCredentials = false,
  defaultPage,
  continuousScroll,
}: PdfViewerProps & {
  continuousScroll: boolean;
  zoom: number;
}) => {
  const [pdfDocument, setPdfDocument] =
    useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState(defaultPage ?? 1);
  const defaultPageRef = useRef(defaultPage);
  useEffect(() => {
    defaultPageRef.current = defaultPage;
    if (defaultPage) {
      setCurrentPage(defaultPage);
    }
  }, [defaultPage]);
  const activeHighlight = highlights.find((h) => h.id === activeHighlightId);
  const previousActiveHighlightIdRef =
    useRef<PdfViewerProps["activeHighlightId"]>();
  useEffect(() => {
    if (previousActiveHighlightIdRef.current === activeHighlight?.id) return;
    previousActiveHighlightIdRef.current = activeHighlight?.id;
    if (!activeHighlight) return;
    const [firstSelection] = activeHighlight.text_selections;
    if (!firstSelection) return;
    setCurrentPage((page) =>
      (
        activeHighlight.text_selections.some(
          (selection) => selection.page === page,
        )
      ) ?
        page
      : firstSelection.page,
    );
  }, [activeHighlight]);
  const [error, setError] = useState<unknown>();
  const { pages, setPageHost } = usePdfContinuousScroll({
    continuousScroll,
    pdfDocument,
    currentPage,
    zoom,
    onPageChange: setCurrentPage,
    onError: setError,
  });

  const numPages = pdfDocument?.numPages ?? 0;
  const renderedPages = useMemo(() => {
    return pages.map((page) => ({
      ...page,
      highlights: highlights
        .filter((highlight) =>
          highlight.text_selections.some(
            (selection) => selection.page === page.page,
          ),
        )
        .map((highlight) => ({
          ...highlight,
          rects: getTextHighlightRects(
            highlight,
            page.page,
            page.element,
            page.viewport,
          ),
        })),
    }));
  }, [pages, highlights]);
  const activeRenderedPage = renderedPages.find(
    ({ page }) => page === currentPage,
  );
  const viewport = activeRenderedPage?.viewport ?? null;
  const pageElement = activeRenderedPage?.element ?? null;
  const pageHighlights = activeRenderedPage?.highlights ?? [];

  const [potentialHighlight, setPotentialHighlight] =
    useState<CreatedHighlight | null>(null);
  const {
    activeTooltip,
    handleClick,
    handlePointerMove,
    handlePointerUp,
    clearHover,
  } = usePdfViewerHighlights({
    renderedPages,
    setPotentialHighlight,
    onHoverHighlight,
    onSelectHighlight,
    onClearHighlight,
  });

  useEffect(() => {
    let disposed = false;

    setPdfDocument(null);
    setCurrentPage(defaultPageRef.current ?? 1);
    setError(undefined);

    const loadingTask = pdfjsLib.getDocument({
      url,
      withCredentials,
      cMapUrl: "/cmaps/",
      cMapPacked: true,
    });

    void loadingTask.promise
      .then((document) => {
        if (!disposed) {
          setPdfDocument(document);
        }
      })
      .catch((loadError: unknown) => {
        if (!disposed) {
          setError(loadError);
        }
      });

    return () => {
      disposed = true;
      void loadingTask.destroy();
    };
  }, [url, withCredentials]);

  useEffect(() => {
    clearHover();
    setPotentialHighlight(null);
  }, [continuousScroll, currentPage, clearHover]);

  return {
    isRendering: !pageElement && !!pdfDocument,
    currentPage,
    numPages,
    setCurrentPage,
    setPageHost,
    pageElement,
    viewport,
    activeTooltip,
    handleClick,
    handlePointerMove,
    handlePointerUp,
    error,
    clearHover,
    pageHighlights,
    renderedPages,
    pdfDocument,
    potentialHighlight,
    setPotentialHighlight,
  };
};
