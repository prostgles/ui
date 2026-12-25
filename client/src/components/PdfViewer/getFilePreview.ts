import type { Prgl } from "src/App";
import type {
  DBManagedTableSchema,
  FileHeaderRow,
  FilesTableRow,
} from "../MediaViewer/managedTableUtils";

type PageRow = DBManagedTableSchema["file_pages"]["columns"];
const pageFields = [
  "page_number",
  "page_text",
  "segments",
] satisfies (keyof PageRow)[];
type PageText = Pick<PageRow, (typeof pageFields)[number]>;

export type ExtractedPage = PageText & {
  size:
    | NonNullable<FilesTableRow["docling_metadata"]>["pages"][string]["size"]
    | undefined;
};

export type DocumentSource = {
  type: "pdf" | "image" | "text";
  pages: Map<number, ExtractedPage>;
};

export type FilePreview = {
  file: FileHeaderRow | undefined;
  /* Null is an unversioned file. Undefined allows only the current file preview. */
  fileVersion: number | null | undefined;
  source: DocumentSource;
};

export const getFilePreview = async (
  { db, tables }: Pick<Prgl, "db" | "tables">,
  fileId: string | undefined,
  url: string,
  contentType: string | undefined,
  annotationVersion?: number | null,
): Promise<FilePreview> => {
  const fileTable = tables.find((table) => table.managedTableType === "files");
  const files = fileTable && db[fileTable.name];
  const pages: DocumentSource["pages"] = new Map();
  if (!fileId || !fileTable || !files?.findOne) {
    return {
      file: undefined,
      fileVersion: null,
      source: { type: "pdf", pages },
    };
  }

  const columns = [
    "original_name",
    "title",
    "version",
    "content_type",
  ] satisfies (keyof FileHeaderRow)[];
  const select = columns.filter((key) =>
    fileTable.columns.some(({ name, select }) => name === key && select),
  );
  const file: FileHeaderRow | undefined =
    select.length ? await files.findOne({ id: fileId }, { select }) : undefined;
  const urlVersion = new URL(url, window.location.href).searchParams.get(
    "version",
  );
  const fileVersion =
    annotationVersion === undefined ?
      urlVersion ? Number(urlVersion)
      : (file?.version ?? null)
    : annotationVersion;
  const versions = tables.find(
    (table) => table.managedTableType === "file-versions",
  );
  const sourceTable = fileVersion ? versions : fileTable;
  const handler = sourceTable && db[sourceTable.name];
  const filter =
    fileVersion ? { file_id: fileId, version: fileVersion } : { id: fileId };
  const revision: FileHeaderRow | undefined =
    fileVersion && fileVersion !== file?.version && handler?.findOne ?
      await handler.findOne(filter, {
        select: { original_name: 1, content_type: 1 },
      })
    : file;
  const missingVersion =
    (fileVersion !== null ||
      fileTable.columns.some(({ name }) => name === "version")) &&
    (!fileVersion || !handler?.findOne || !revision);
  if (missingVersion && (annotationVersion !== undefined || urlVersion)) {
    throw new Error(
      "The annotation's file revision is missing or unavailable.",
    );
  }

  const mime = revision?.content_type ?? contentType;
  const type =
    (
      mime === "application/pdf" ||
      revision?.original_name?.toLowerCase().endsWith(".pdf")
    ) ?
      "pdf"
    : mime?.startsWith("image/") ? "image"
    : "text";
  const pagesTable = tables.find(
    (table) => table.managedTableType === "file-pages",
  );
  const pagesHandler = pagesTable && db[pagesTable.name];
  if (
    !missingVersion &&
    pagesHandler?.find &&
    pageFields.every((field) =>
      pagesTable?.columns.some(({ name, select }) => name === field && select),
    )
  ) {
    const rows: PageText[] = await pagesHandler.find(
      { file_id: fileId, file_version: fileVersion ?? 1 },
      {
        select: pageFields,
        orderBy: { page_number: 1 },
        limit: null,
      },
    );
    /* PDF.js already supplies the page scale. Only standalone layouts need Docling's dimensions. */
    const layout: Pick<FilesTableRow, "docling_metadata"> | undefined =
      (
        type !== "pdf" &&
        rows.some(({ segments }) => segments?.length) &&
        sourceTable?.columns.some(
          ({ name, select }) =>
            name === ("docling_metadata" satisfies keyof FilesTableRow) &&
            select,
        )
      ) ?
        await handler?.findOne?.(filter, { select: { docling_metadata: 1 } })
      : undefined;
    for (const row of rows) {
      pages.set(row.page_number, {
        ...row,
        size: layout?.docling_metadata?.pages[row.page_number]?.size,
      });
    }
  }
  return {
    file: revision,
    fileVersion: missingVersion ? undefined : fileVersion,
    source: { type, pages },
  };
};

export const getExtractedPage = (
  source: DocumentSource,
  page: number,
  nativeText: string,
  showDoclingOverlay: boolean,
) => {
  const extracted = source.pages.get(page);
  if (source.type !== "pdf") {
    return extracted;
  }
  if (
    extracted?.segments?.length &&
    (showDoclingOverlay || !nativeText.trim())
  ) {
    return extracted;
  }
};
