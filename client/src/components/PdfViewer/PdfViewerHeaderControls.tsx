import React from "react";
import { createPortal } from "react-dom";

import { Pagination } from "@components/Table/Pagination";
import {
  PdfViewerSearch,
  type PdfViewerSearchProps,
} from "./PdfViewerSearch/PdfViewerSearch";
import { FlexRow } from "@components/Flex";
import type { PdfViewerProps } from "./PdfViewer";
import Btn from "@components/Btn";
import {
  mdiArrowExpandHorizontal,
  mdiMinus,
  mdiOcr,
  mdiPlus,
  mdiViewAgendaOutline,
} from "@mdi/js";

const zoomStep = 0.25;

type P = Omit<PdfViewerSearchProps, "currentPage"> &
  Pick<
    PdfViewerProps,
    "topLeftControls" | "topRightControls" | "headerControlsTarget"
  > & {
    onPageChange: (page: number) => void;
    page: number;
    numPages: number;
    isRendering: boolean;
    continuousScroll: boolean;
    setContinuousScroll: (enabled: boolean) => void;
    zoom: number;
    setZoom: (zoom: number) => void;
    setShowDoclingOverlay: (show: boolean) => void;
  };

export const PdfViewerHeaderControls = ({
  onPageChange,
  page,
  isRendering,
  continuousScroll,
  setContinuousScroll,
  zoom,
  setZoom,
  numPages,
  showDoclingOverlay,
  setShowDoclingOverlay,
  source,
  topLeftControls,
  topRightControls,
  headerControlsTarget,
  ...searchProps
}: P) => {
  /* Extraction can omit pages. Only pagination uses their zero-based positions. */
  const pageNumbers =
    source.type === "pdf" ? undefined : Array.from(source.pages.keys());
  const pageIndex = pageNumbers?.indexOf(page) ?? page - 1;
  const controls = (
    <nav
      data-command="PdfViewer.toolbar"
      className="f-0 flex-row-wrap ai-center jc-end"
      style={{ gap: "1em" }}
      aria-label="PDF document controls"
    >
      {topLeftControls}
      {numPages > 1 && (
        <Pagination
          className="mt-0 pt-0 pb-0"
          disabled={isRendering}
          page={pageIndex}
          pageCountInfo={
            <span aria-live="polite">
              Page {pageIndex + 1} of {numPages}
            </span>
          }
          pageSize={1}
          totalRows={numPages}
          onPageChange={(index) =>
            onPageChange(pageNumbers?.[index] ?? index + 1)
          }
        />
      )}
      <FlexRow className="gap-0">
        <Btn
          aria-label="Zoom out"
          title="Zoom out"
          iconPath={mdiMinus}
          disabledInfo={zoom <= 0.5 && "Minimum zoom"}
          onClick={() => setZoom(zoom - zoomStep)}
        />
        <Btn
          aria-label="Fit width"
          title="Fit width"
          iconPath={mdiArrowExpandHorizontal}
          onClick={() => setZoom(1)}
        >
          {Math.round(zoom * 100)}%
        </Btn>
        <Btn
          aria-label="Zoom in"
          title="Zoom in"
          iconPath={mdiPlus}
          disabledInfo={zoom >= 5 && "Maximum zoom"}
          onClick={() => setZoom(zoom + zoomStep)}
        />
      </FlexRow>
      <FlexRow className="gap-p5">
        <PdfViewerSearch
          onPageChange={onPageChange}
          currentPage={page}
          source={source}
          showDoclingOverlay={showDoclingOverlay}
          {...searchProps}
        />
        <Btn
          aria-label="Continuous scroll"
          aria-pressed={continuousScroll}
          title="Continuous scroll. Turn off if performance is slow."
          iconPath={mdiViewAgendaOutline}
          variant={continuousScroll ? "filled" : "faded"}
          color="action"
          onClick={() => setContinuousScroll(!continuousScroll)}
        />
      </FlexRow>
      {source.type !== "text" &&
        Array.from(source.pages.values()).some(
          ({ segments }) => segments?.length,
        ) && (
          <Btn
            title="Show docling overlay"
            aria-pressed={showDoclingOverlay}
            variant={showDoclingOverlay ? "filled" : "faded"}
            color={"action"}
            iconPath={mdiOcr}
            onClick={() => setShowDoclingOverlay(!showDoclingOverlay)}
          />
        )}
      {topRightControls}
    </nav>
  );

  return headerControlsTarget ?
      createPortal(controls, headerControlsTarget)
    : controls;
};
