import * as pdfjsLib from "pdfjs-dist";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import "pdfjs-dist/web/pdf_viewer.css";
import type { PdfViewerProps } from "./PdfViewer";
import "./PdfViewer.css";
import { usePdfViewerHighlights } from "./PdfViewerHighlights/usePdfViewerHighlights";
import type { CreatedHighlight } from "./PdfViewerHighlights/PdfViewerHighlights";
import { getTextHighlightRects } from "./PdfViewerHighlights/getTextHighlightRects";
import {
  usePdfContinuousScroll,
  type RenderedPage,
} from "./usePdfContinuousScroll";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url,
).toString();

export const usePdfViewer = ({
  url,
  source,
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
  const isPdf = source.type === "pdf";
  const initialPage =
    isPdf ? (defaultPage ?? 1)
    : defaultPage && source.pages.has(defaultPage) ? defaultPage
    : (source.pages.keys().next().value ?? 1);
  const [currentPage, setCurrentPage] = useState(initialPage);
  useEffect(() => {
    setCurrentPage(initialPage);
  }, [initialPage, url]);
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
  const {
    pages: pdfPages,
    setPageHost,
    pageWidth,
  } = usePdfContinuousScroll({
    continuousScroll,
    pdfDocument,
    currentPage,
    zoom,
    onPageChange: setCurrentPage,
    onError: setError,
  });

  const numPages = isPdf ? (pdfDocument?.numPages ?? 0) : source.pages.size;
  const [extractedPages, setExtractedPages] = useState<RenderedPage[]>([]);
  const registerPage = useCallback((page: RenderedPage) => {
    setExtractedPages((pages) => [...pages, page]);
    return () =>
      setExtractedPages((pages) => pages.filter((item) => item !== page));
  }, []);
  const pages = useMemo(() => {
    if (!isPdf) {
      return extractedPages;
    }
    return pdfPages.map(
      (native) =>
        extractedPages.find(
          ({ overlayElement }) => overlayElement === native.overlayElement,
        ) ?? native,
    );
  }, [extractedPages, isPdf, pdfPages]);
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
          rects: getTextHighlightRects(highlight, page),
        })),
    }));
  }, [pages, highlights]);
  const activeRenderedPage = renderedPages.find(
    ({ page }) => page === currentPage,
  );
  const pageElement = activeRenderedPage?.element ?? null;
  const pageHighlights = activeRenderedPage?.highlights ?? [];

  /* PDF.js handles navigation for native pages. Keep the same controls for extracted pages. */
  const scrolledPage = useRef<number>();
  useLayoutEffect(() => {
    if (!isPdf && pageElement && scrolledPage.current !== currentPage) {
      pageElement.scrollIntoView({ block: "start" });
    }
    scrolledPage.current = undefined;
  }, [continuousScroll, currentPage, isPdf, pageElement]);
  const onScroll = (container: HTMLDivElement) => {
    if (isPdf || !continuousScroll) {
      return;
    }
    const viewport = container.getBoundingClientRect();
    const active = pageElement?.getBoundingClientRect();
    if (
      active &&
      active.top >= viewport.top &&
      active.bottom <= viewport.bottom
    ) {
      return;
    }
    /* Centering an annotation can leave the preceding page partly visible. */
    const center = (viewport.top + viewport.bottom) / 2;
    const visible = extractedPages.find(({ element }) => {
      const { top, bottom } = element.getBoundingClientRect();
      return top <= center && bottom >= center;
    });
    if (visible && visible.page !== currentPage) {
      scrolledPage.current = visible.page;
      setCurrentPage(visible.page);
    }
  };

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
    setError(undefined);

    if (!isPdf) {
      return;
    }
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
  }, [isPdf, url, withCredentials]);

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
    registerPage,
    onScroll,
    pageWidth,
    pdfPages,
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
