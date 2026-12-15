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
  type FileHeaderRow,
} from "../MediaViewer/managedTableUtils";
import type { MediaViewerProps } from "../MediaViewer/MediaViewer";
import type { CreatedHighlight } from "./PdfViewerHighlights/PdfViewerHighlights";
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
  annotationId: number | undefined;
  annotationPage: number | undefined;
  annotationsTable: DBSchemaTableWJoins;
  fileTableHandler: TableHandlerClient<DBManagedTableSchema, "files">;
  fileVersionsTableHandler:
    TableHandlerClient<DBManagedTableSchema, "files_versions"> | undefined;
  requestedFileVersion: number | null | undefined;
  annotationsTableHandler: TableHandlerClient<
    DBManagedTableSchema,
    "file_annotations"
  >;
};

const PdfViewerWithAnnotations = ({
  fileId,
  fileTableHandler,
  fileVersionsTableHandler,
  fileVersion,
  annotationsTableHandler,
  annotationsTable,
  url,
  annotationId,
  annotationPage,
  ...pdfProps
}: Omit<P, "context" | "topLeftControls"> &
  AnnotationsContext & {
    fileVersion: number | null;
  }) => {
  const prgl = usePrgl();
  const sourceTableHandler = fileVersionsTableHandler ?? fileTableHandler;
  const { data: fileRow } = sourceTableHandler.useFindOne(
    fileVersion ? { file_id: fileId, version: fileVersion } : { id: fileId },
    {
      select: {
        id: 1,
        original_name: 1,
        original_last_modified: 1,
        docling_metadata: 1,
      },
    },
  );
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
  const revisionUrl = new URL(url, window.location.href);
  if (fileVersion) {
    revisionUrl.searchParams.set("version", String(fileVersion));
  }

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
        url={revisionUrl.href}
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
        doclingDocument={fileRow?.docling_metadata ?? undefined}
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
        onCreateHighlight={fileRow ? setNewAnnotation : undefined}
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
  onClose,
  ...pdfProps
}: Omit<P, "headerControlsTarget"> & {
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
  const loadFile = useCallback(async (): Promise<FileHeaderRow | undefined> => {
    if (!fileId || !fileTable || !fileTableHandler?.findOne) {
      return;
    }
    const columns = [
      "original_name",
      "title",
      "version",
    ] satisfies (keyof FileHeaderRow)[];
    const select = columns.filter((key) =>
      fileTable.columns.some(({ name, select }) => name === key && select),
    );
    if (select.length) {
      return fileTableHandler.findOne({ id: fileId }, { select });
    }
  }, [fileId, fileTable, fileTableHandler]);
  const { data: currentFile, error, isLoading } = useFetch(loadFile);
  const { title, subTitle } = getFileHeader(currentFile);
  const annotationsContext = useMemo<AnnotationsContext | undefined>(() => {
    if (!fileId) return;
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
    const fileVersionsTable = annotationsTable.columns
      .find(({ name }) => name === "file_version")
      ?.references?.find(({ fcols }) => fcols.includes("version"))?.ftable;
    const urlVersion = new URL(
      pdfProps.url,
      window.location.href,
    ).searchParams.get("version");
    const requestedFileVersion =
      context?.table.managedTableType === "file-annotations" ?
        typeof context.row.file_version === "number" ?
          context.row.file_version
        : null
      : urlVersion ? Number(urlVersion)
      : undefined;
    return {
      fileId,
      requestedFileVersion,
      fileVersionsTableHandler:
        fileVersionsTable ?
          (db[fileVersionsTable] as TableHandlerClient<
            DBManagedTableSchema,
            "files_versions"
          >)
        : undefined,
      annotationId:
        (
          context?.table.managedTableType === "file-annotations" &&
          typeof context.row.id === "number"
        ) ?
          context.row.id
        : undefined,
      annotationPage:
        (
          context?.table.managedTableType === "file-annotations" &&
          typeof context.row.page === "number"
        ) ?
          context.row.page
        : undefined,
      annotationsTable,
      fileTableHandler: fileTableHandler as TableHandlerClient,
      annotationsTableHandler: annotationsTableHandler as TableHandlerClient,
    };
  }, [context, fileId, fileTable, fileTableHandler, db, tables, pdfProps.url]);

  const viewerProps = {
    ...pdfProps,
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
  } satisfies PdfViewerProps;
  const fileVersion =
    annotationsContext?.requestedFileVersion === undefined ?
      (currentFile?.version ?? null)
    : annotationsContext.requestedFileVersion;
  const missingVersion =
    annotationsContext &&
    fileTable?.columns.some(({ name }) => name === "version") &&
    (!fileVersion || !annotationsContext.fileVersionsTableHandler);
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
        {!annotationsContext ?
          <PdfViewer {...viewerProps} />
        : isLoading || error ?
          null
        : missingVersion ?
          <ErrorComponent error="The annotation's file revision is missing or unavailable." />
        : <PdfViewerWithAnnotations
            key={`${fileId}:${fileVersion}`}
            {...viewerProps}
            {...annotationsContext}
            fileVersion={fileVersion}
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
