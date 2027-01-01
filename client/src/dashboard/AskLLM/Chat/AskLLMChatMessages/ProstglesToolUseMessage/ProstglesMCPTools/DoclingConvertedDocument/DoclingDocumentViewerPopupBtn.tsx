import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol } from "@components/Flex";
import { MarkdownWithPlugins } from "@components/MarkdownWithPlugins/MarkdownWithPlugins";
import type {
  DBManagedTableSchema,
  FilesTableRow,
} from "@components/MediaViewer/managedTableUtils";
import PopupMenu from "@components/PopupMenu";
import { mdiEye } from "@mdi/js";
import type { TableHandlerClient } from "prostgles-client";
import { isEmpty } from "prostgles-types";
import React from "react";
import type { Prgl } from "src/App";
import type { DoclingDocument } from "./DoclingDocument";
import { DoclingDocumentViewer } from "./DoclingDocumentViewer";

type FilePagesTable = TableHandlerClient<DBManagedTableSchema, "file_pages">;

type PopupProps =
  | { document: DoclingDocument | null | undefined }
  | (Pick<Prgl, "db" | "tables"> & { fileRow: Partial<FilesTableRow> });

export const DoclingDocumentViewerPopupBtn = (props: PopupProps) => {
  const document =
    "fileRow" in props ? props.fileRow.docling_metadata : props.document;
  let viewer: React.ReactElement;
  if (document && !isEmpty(document.pages)) {
    viewer = (
      <DoclingDocumentViewer
        document={document}
        markdownContent=""
        data={undefined}
      />
    );
  } else {
    if (!("fileRow" in props)) return null;
    const { fileRow, db, tables } = props;
    if (!fileRow.id || !(document || fileRow.text_extraction_job_id))
      return null;

    const pagesTable = tables.find(
      (table) => table.managedTableType === "file-pages",
    );
    const pagesHandler = pagesTable && db[pagesTable.name];
    if (!pagesHandler?.find) return null;
    viewer = (
      <FilePagesViewer
        pagesTable={pagesHandler as FilePagesTable}
        fileId={fileRow.id}
        version={fileRow.version ?? 1}
      />
    );
  }

  return (
    <PopupMenu
      title="Parsed document"
      positioning="fullscreen"
      onClickClose={false}
      className="max-w-full"
      button={
        <Btn
          className="max-w-full"
          iconPath={mdiEye}
          color="action"
          variant="faded"
        >
          {"fileRow" in props ? "Show parsed text" : "Show parsed document"}
        </Btn>
      }
    >
      {viewer}
    </PopupMenu>
  );
};

const FilePagesViewer = ({
  pagesTable,
  fileId,
  version,
}: {
  pagesTable: FilePagesTable;
  fileId: string;
  version: number;
}) => {
  const { data, error } = pagesTable.useFind(
    { file_id: fileId, file_version: version },
    {
      select: { page_number: 1, page_text: 1, text_format: 1 },
      orderBy: { page_number: 1 },
      limit: null,
    },
  );
  if (error) return <ErrorComponent error={error} />;
  if (!data) return null;
  if (!data.length) return <p>No extracted pages.</p>;
  return (
    <FlexCol className="gap-2 o-auto p-1">
      {data.map(({ page_number, page_text, text_format }) => (
        <section key={page_number}>
          <h3>Page {page_number}</h3>
          {text_format === "markdown" ?
            <MarkdownWithPlugins content={page_text} />
          : <div style={{ whiteSpace: "pre-wrap" }}>{page_text}</div>}
        </section>
      ))}
    </FlexCol>
  );
};
