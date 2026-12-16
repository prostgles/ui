import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { lazyComponent } from "@components/lazyComponent";
import type { PdfViewerProps } from "./PdfViewer";
import Popup from "@components/Popup/Popup";
import { Select } from "@components/Select/Select";
import { mdiComment, mdiInformationOutline, mdiSearchWeb } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { useFetch, type TableHandlerClient } from "prostgles-client";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import type { DBSchemaTableWJoins } from "src/dashboard/Dashboard/dashboardUtils";
import { SmartForm } from "src/dashboard/SmartForm/SmartForm";
import {
  getFileHeader,
  type DBManagedTableSchema,
} from "../MediaViewer/managedTableUtils";
import type { MediaViewerProps } from "../MediaViewer/MediaViewer";
import type { CreatedHighlight } from "./PdfViewerHighlights/PdfViewerHighlights";
import { getFilePreview, type FilePreview } from "./getFilePreview";
import { PdfViewerAnnotations } from "./PdfViewerAnnotations";
import { DEFAULT_ANNOTATION_COLOR } from "@common/managedTableSchema";
import type { SmartCardListProps } from "src/dashboard/SmartCardList/SmartCardList";

const PdfViewer = lazyComponent(
  async () => (await import("./PdfViewer")).PdfViewer,
);

type P = Omit<
  PdfViewerProps,
  "highlights" | "onCreateHighlight" | "topLeftControls" | "sidePanel"
> & {
  context: MediaViewerProps["context"];
  fileId: string | undefined;
};

type AnnotationsContext = {
  fileId: string;
  fileVersion: number | null;
  annotationId: number | undefined;
  annotationPage: number | undefined;
  annotationsTable: DBSchemaTableWJoins;
  annotationsTableHandler: TableHandlerClient<
    DBManagedTableSchema,
    "file_annotations"
  >;
};

const PdfViewerWithAnnotations = ({
  fileId,
  fileVersion,
  annotationsTableHandler,
  annotationsTable,
  annotationId,
  annotationPage,
  ...pdfProps
}: Omit<P, "context" | "topLeftControls"> & AnnotationsContext) => {
  const prgl = usePrgl();
  const { data: annotations } = annotationsTableHandler.useSubscribe({
    file_id: fileId,
    file_version: fileVersion,
  });

  const [activeAnnotationId, setActiveAnnotationId] = useState<number>();
  const [selectedAnnotationId, setSelectedAnnotationId] =
    useState(annotationId);
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<number>();
  const [scrollToAnnotation, setScrollToAnnotation] =
    useState<SmartCardListProps["scrollToRow"]>();
  const revealAnnotation = useCallback(
    (annotationIdToReveal: number) => {
      const annotationIndex = annotations
        ?.toSorted(
          (first, second) => first.page - second.page || first.id - second.id,
        )
        .findIndex(({ id }) => id === annotationIdToReveal);
      if (annotationIndex === undefined || annotationIndex < 0) return;
      setScrollToAnnotation({
        key: String(annotationIdToReveal),
        index: annotationIndex,
      });
    },
    [annotations],
  );
  useEffect(() => {
    if (annotationId === undefined || scrollToAnnotation) return;
    revealAnnotation(annotationId);
  }, [annotationId, scrollToAnnotation, revealAnnotation]);
  const handleHoverHighlight = useCallback(
    (highlightId: PdfViewerProps["hoveredHighlightId"]) => {
      setHoveredAnnotationId(
        typeof highlightId === "number" ? highlightId : undefined,
      );
    },
    [],
  );
  const activeAnnotation = annotations?.find(
    (a) => a.id === activeAnnotationId,
  );
  const highlightedAnnotationId = activeAnnotationId ?? selectedAnnotationId;

  const [newAnnotation, setNewAnnotation] = useState<CreatedHighlight>();

  return (
    <>
      {activeAnnotation !== undefined && (
        <SmartForm
          asPopup={true}
          {...prgl}
          tableName={annotationsTable.name}
          rowFilter={[{ fieldName: "id", value: activeAnnotationId }]}
          onClose={() => setActiveAnnotationId(undefined)}
        />
      )}
      <PdfViewer
        {...pdfProps}
        defaultPage={annotationPage ?? pdfProps.defaultPage}
        activeHighlightId={highlightedAnnotationId}
        hoveredHighlightId={hoveredAnnotationId}
        onHoverHighlight={handleHoverHighlight}
        onSelectHighlight={(highlightId) => {
          if (typeof highlightId === "number") {
            setSelectedAnnotationId(highlightId);
            revealAnnotation(highlightId);
          }
        }}
        onClearHighlight={() => setSelectedAnnotationId(undefined)}
        sidePanel={(onSelectHighlight) => (
          <PdfViewerAnnotations
            tableName={annotationsTable.name}
            fileId={fileId}
            fileVersion={fileVersion}
            selectedAnnotationId={highlightedAnnotationId}
            scrollToAnnotation={scrollToAnnotation}
            hoveredAnnotationId={hoveredAnnotationId}
            onHoverAnnotation={setHoveredAnnotationId}
            selectedAnnotationColor={
              annotations?.find(({ id }) => id === highlightedAnnotationId)
                ?.color
            }
            hoveredAnnotationColor={
              annotations?.find(({ id }) => id === hoveredAnnotationId)?.color
            }
            onSelectAnnotation={(annotationIdToShow) => {
              if (annotationIdToShow === highlightedAnnotationId) {
                setSelectedAnnotationId(undefined);
                return;
              }
              setSelectedAnnotationId(annotationIdToShow);
              onSelectHighlight(annotationIdToShow);
            }}
          />
        )}
        topLeftControls={
          <Select
            emptyLabel={`Annotations (${annotations?.length ?? 0})`}
            btnProps={{
              iconPath: mdiSearchWeb,
              color: "action",
            }}
            fullOptions={
              annotations
                ?.toSorted((a, b) => a.page - b.page)
                .map(({ id, name, page, end_page, text }) => ({
                  key: id,
                  label: name || text,
                  subLabel: `Page ${page}${end_page && end_page !== page ? `–${end_page}` : ""}: ${text}`,
                })) ?? []
            }
            onChange={(annotationId) => {
              setActiveAnnotationId(annotationId);
            }}
          />
        }
        highlights={
          annotations?.map(
            ({ id, name, text, page, text_selections, color }) => ({
              id,
              page,
              text_selections,
              color: color || DEFAULT_ANNOTATION_COLOR,
              tooltip: name || text,
              leftHandle: (
                <Btn
                  title="Show highlight details"
                  iconPath={mdiComment}
                  className="jc-center round"
                  aria-label={`Show details`}
                  color="action"
                  style={{
                    padding: 0,
                  }}
                  variant="faded"
                  onClick={() => setActiveAnnotationId(id)}
                />
              ),
            }),
          ) ?? []
        }
        onCreateHighlight={setNewAnnotation}
      />
      {newAnnotation && (
        <Popup
          title="Add annotation"
          onClose={() => setNewAnnotation(undefined)}
          contentClassName="pt-2 min-w-600"
          positioning="right-panel"
        >
          <SmartForm
            {...prgl}
            label=""
            tableName={annotationsTable.name}
            fixedData={{
              page: newAnnotation.page,
              text_selections: newAnnotation.text_selections,
              file_id: fileId,
              file_version: fileVersion,
            }}
            defaultData={{
              name: null,
              text: newAnnotation.text,
            }}
            onClose={() => setNewAnnotation(undefined)}
            onInserted={() => setNewAnnotation(undefined)}
          />
        </Popup>
      )}
    </>
  );
};

export const PdfViewerWithFileTableContext = ({
  context,
  fileId,
  fallbackTitle,
  loadedPreview,
  contentType,
  onClose,
  ...pdfProps
}: Omit<P, "headerControlsTarget" | "source"> & {
  loadedPreview?: FilePreview;
  contentType?: string;
  fallbackTitle: string | undefined;
  onClose: VoidFunction;
}) => {
  const prgl = usePrgl();
  const { db, tables } = prgl;
  const [showFileForm, setShowFileForm] = useState(false);
  const [headerControlsTarget, setHeaderControlsTarget] =
    useState<HTMLDivElement | null>(null);
  const fileTable = tables.find((table) => table.managedTableType === "files");
  const fileTableHandler = fileTable && db[fileTable.name];
  const revisionUrl = new URL(pdfProps.url, window.location.href);
  const annotation =
    context?.table.managedTableType === "file-annotations" ?
      context.row
    : undefined;
  const annotationVersion =
    annotation ?
      typeof annotation.file_version === "number" ?
        annotation.file_version
      : null
    : undefined;
  const loadFile = useCallback(async () => {
    const preview =
      loadedPreview ??
      (await getFilePreview(
        { db, tables },
        fileId,
        pdfProps.url,
        contentType,
        annotationVersion,
      ));
    if (preview.source.type !== "pdf" && !preview.source.pages.size) {
      throw new Error(
        "No extracted pages are available for this file revision.",
      );
    }
    return preview;
  }, [
    loadedPreview,
    db,
    tables,
    fileId,
    pdfProps.url,
    contentType,
    annotationVersion,
  ]);
  const { data, error, isLoading } = useFetch(loadFile);
  const preview = isLoading || error ? undefined : data;
  const { title, subTitle } = getFileHeader(preview?.file);
  const fileVersion = preview?.fileVersion;
  const annotationsContext = useMemo<AnnotationsContext | undefined>(() => {
    if (!fileId || fileVersion === undefined) {
      return;
    }
    const annotationsTable = tables.find(
      (t) => t.managedTableType === "file-annotations",
    );
    const annotationsTableHandler =
      annotationsTable && db[annotationsTable.name];
    if (
      !fileTable ||
      !annotationsTable ||
      !fileTableHandler?.find ||
      !annotationsTableHandler?.find
    ) {
      return;
    }
    return {
      fileId,
      fileVersion,
      annotationId:
        typeof annotation?.id === "number" ? annotation.id : undefined,
      annotationPage:
        typeof annotation?.page === "number" ? annotation.page : undefined,
      annotationsTable,
      annotationsTableHandler: annotationsTableHandler as TableHandlerClient,
    };
  }, [
    annotation,
    fileId,
    fileVersion,
    fileTable,
    fileTableHandler,
    db,
    tables,
  ]);

  if (fileVersion && (annotationsContext || annotation)) {
    revisionUrl.searchParams.set("version", String(fileVersion));
  }
  const viewerProps =
    preview &&
    ({
      ...pdfProps,
      url: revisionUrl.href,
      source: preview.source,
      headerControlsTarget,
      topRightControls: (
        <>
          {pdfProps.topRightControls}
          {fileId && fileTable && (
            <Btn
              title="Show file details"
              iconPath={mdiInformationOutline}
              variant={showFileForm ? "filled" : "faded"}
              color="action"
              aria-pressed={showFileForm}
              onClick={() => setShowFileForm((show) => !show)}
            />
          )}
        </>
      ),
    } satisfies PdfViewerProps);
  return (
    <>
      <Popup
        title={title ?? fallbackTitle}
        subTitle={subTitle}
        headerRightContent={<div ref={setHeaderControlsTarget} />}
        positioning="fullscreen"
        contentClassName="p-0"
        onClose={onClose}
      >
        <ErrorComponent error={error} />
        {!viewerProps ?
          null
        : !annotationsContext ?
          <PdfViewer {...viewerProps} />
        : <PdfViewerWithAnnotations
            key={`${fileId}:${fileVersion}`}
            {...viewerProps}
            {...annotationsContext}
          />
        }
      </Popup>
      {showFileForm && fileId && fileTable && (
        <SmartForm
          {...prgl}
          asPopup={true}
          tableName={fileTable.name}
          rowFilter={[{ fieldName: "id", value: fileId }]}
          onClose={() => setShowFileForm(false)}
        />
      )}
    </>
  );
};
