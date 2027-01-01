import type { PDFDocumentProxy } from "pdfjs-dist";
import { AnnotationMode } from "pdfjs-dist";
import {
  EventBus,
  PDFLinkService,
  PDFSinglePageViewer,
  PDFViewer,
  type PDFPageView,
  type TextLayerBuilder,
} from "pdfjs-dist/web/pdf_viewer.mjs";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useResizeObserver } from "../ScrollFade/useResizeObserver";

export type RenderedPage = {
  element: HTMLDivElement;
  overlayElement: HTMLDivElement;
  page: number;
  textLayer: HTMLDivElement;
  scale: number;
  isReflowed: boolean;
};

export const usePdfContinuousScroll = ({
  continuousScroll,
  pdfDocument,
  currentPage,
  zoom,
  onPageChange,
  onError,
}: {
  continuousScroll: boolean;
  pdfDocument: PDFDocumentProxy | null;
  currentPage: number;
  zoom: number;
  onPageChange: (page: number) => void;
  onError: (error: unknown) => void;
}) => {
  const viewerRef = useRef<PDFViewer>();
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const [renderedPages, setRenderedPages] = useState<RenderedPage[]>([]);
  const [pageHost, setPageHost] = useState<HTMLDivElement | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  useResizeObserver({
    elem: pageHost,
    onResize: ({ width }) => setAvailableWidth(width ?? 0),
  });
  const pageWidth = availableWidth * zoom;
  const pageWidthRef = useRef(pageWidth);
  useLayoutEffect(() => {
    pageWidthRef.current = pageWidth;
    const viewer = viewerRef.current;
    if (viewer?.pagesCount && pageWidth) {
      resizePages(viewer, pageWidth);
    }
  }, [pageWidth]);

  useEffect(() => {
    const container = pageHost?.parentElement;
    if (!pdfDocument || !pageHost || !(container instanceof HTMLDivElement)) {
      return;
    }

    const abortController = new AbortController();
    const { signal } = abortController;
    const eventBus = new EventBus();
    const linkService = new PDFLinkService({
      eventBus,
      ignoreDestinationZoom: true,
    });
    const viewerOptions = {
      container,
      viewer: pageHost,
      eventBus,
      linkService,
      annotationMode: AnnotationMode.ENABLE,
      removePageBorders: true,
      abortSignal: signal,
    } satisfies ConstructorParameters<typeof PDFViewer>[0] & {
      abortSignal: AbortSignal;
    };
    const Viewer = continuousScroll ? PDFViewer : PDFSinglePageViewer;
    const viewer = new Viewer(viewerOptions);
    viewerRef.current = viewer;
    /* PDF.js keeps page views but discards their text layers on eviction. */
    const readyPages = new WeakMap<TextLayerBuilder, RenderedPage>();
    const updateRenderedPages = () => {
      const cachedPages = Array.from<PDFPageView>(viewer.getCachedPageViews());
      const pages = cachedPages.flatMap(({ textLayer }) => {
        const renderedPage = textLayer && readyPages.get(textLayer);
        return renderedPage?.overlayElement.isConnected ? [renderedPage] : [];
      });
      setRenderedPages((previous) =>
        (
          previous.length === pages.length &&
          previous.every((page, index) => page === pages[index])
        ) ?
          previous
        : pages,
      );
    };
    const fitPages = () => {
      if (pageWidthRef.current) {
        resizePages(viewer, pageWidthRef.current);
      }
    };
    const handlePagesInit = () => {
      fitPages();
      viewer.currentPageNumber = Math.min(
        currentPageRef.current,
        pdfDocument.numPages,
      );
    };
    const handlePageChange = ({ pageNumber }: { pageNumber: number }) => {
      onPageChange(pageNumber);
    };
    const handleTextLayerRendered = ({
      source,
      pageNumber,
    }: {
      source: PDFPageView;
      pageNumber: number;
    }) => {
      const { textLayer } = source;
      if (!textLayer) {
        return;
      }
      /* Keep React portals inside a separate node when PDF.js evicts a page. */
      readyPages.get(textLayer)?.overlayElement.remove();
      const overlayElement = document.createElement("div");
      source.div.append(overlayElement);
      readyPages.set(textLayer, {
        element: source.div,
        overlayElement,
        page: pageNumber,
        textLayer: textLayer.div,
        scale: source.viewport.scale,
        isReflowed: false,
      });
      updateRenderedPages();
    };
    const handlePageRendered = ({
      source,
      error,
      isDetailView,
    }: {
      source: PDFPageView;
      error?: unknown;
      isDetailView: boolean;
    }) => {
      if (error) {
        onError(error);
      } else if (
        !isDetailView &&
        pageWidthRef.current &&
        needsResize(source, pageWidthRef.current)
      ) {
        /* Large documents can load individual page sizes after pagesloaded. */
        fitPages();
      }
    };

    eventBus.on("pagesinit", handlePagesInit, { signal });
    eventBus.on("pagesloaded", fitPages, { signal });
    eventBus.on("pagechanging", handlePageChange, { signal });
    eventBus.on("textlayerrendered", handleTextLayerRendered, { signal });
    eventBus.on("pagerendered", handlePageRendered, { signal });
    eventBus.on("updateviewarea", updateRenderedPages, { signal });
    linkService.setViewer(viewer);
    linkService.setDocument(pdfDocument);
    viewer.setDocument(pdfDocument);
    void Promise.resolve(viewer.pagesPromise).catch((error: unknown) => {
      if (!signal.aborted) {
        onError(error);
      }
    });

    return () => {
      abortController.abort();
      /* PDF.js accepts null to release the document, but its declaration omits it. */
      viewer.setDocument(null);
      linkService.setDocument(null);
      viewerRef.current = undefined;
      setRenderedPages([]);
    };
  }, [continuousScroll, pdfDocument, pageHost, onPageChange, onError]);

  useLayoutEffect(() => {
    const viewer = viewerRef.current;
    if (viewer?.pagesCount && viewer.currentPageNumber !== currentPage) {
      viewer.currentPageNumber = Math.min(currentPage, viewer.pagesCount);
    }
  }, [currentPage]);

  return { pages: renderedPages, setPageHost, pageWidth };
};

const needsResize = (page: PDFPageView, width: number) =>
  Math.abs(page.width - width) > 0.01;

const resizePages = (viewer: PDFViewer, width: number) => {
  const { container, currentPageNumber, pagesCount } = viewer;
  const getPageView: (index: number) => PDFPageView =
    viewer.getPageView.bind(viewer);
  const current = getPageView(currentPageNumber - 1);
  const { div } = current;
  const { scrollTop, scrollLeft, clientHeight, clientWidth } = container;
  const top = div.offsetTop - scrollTop;
  const left = div.offsetLeft - scrollLeft;
  const centerX = clientWidth / 2;
  const centerY =
    (Math.max(0, top) + Math.min(clientHeight, top + div.clientHeight)) / 2;
  const ratio = width / current.width;

  /* PDF.js initially gives every page the first page's dimensions. */
  for (let index = 0; index < pagesCount; index++) {
    const page = getPageView(index);
    if (needsResize(page, width)) {
      page.update({ scale: (page.scale * width) / page.width });
      page.div.style.setProperty("--scale-factor", String(page.viewport.scale));
    }
  }

  /* Keep the center of the visible part of the current page in place. */
  container.scrollTop = div.offsetTop + (centerY - top) * ratio - centerY;
  container.scrollLeft = div.offsetLeft + (centerX - left) * ratio - centerX;
  viewer.update();
};
