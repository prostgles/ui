import type {
  annotationsTableColumns,
  filePageColumns,
  fileTableExtractionColumns,
} from "@common/managedTableSchema";
import type { FileTableRow, TableRowFromTableConfig } from "prostgles-types";
import type { DoclingDocument } from "src/dashboard/AskLLM/Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesMCPTools/DoclingConvertedDocument/DoclingDocument";

export type AnnotationsTableRow = TableRowFromTableConfig<{
  columns: typeof annotationsTableColumns;
}>;

export type FileTableRowExtraction = TableRowFromTableConfig<
  typeof fileTableExtractionColumns
>;

export type FilesTableRow = Pick<
  FileTableRow,
  "data" | "original_name" | "content_type" | "version"
> &
  Partial<Pick<FileTableRow, "url" | "id" | "original_last_modified">> & {
    docling_metadata: null | DoclingDocument;
  } & FileTableRowExtraction;

/* Projects can add a title column to the managed file table. */
export type FileHeaderRow = Partial<
  Pick<FilesTableRow, "original_name" | "version" | "content_type">
> & { title?: unknown };

export const getFileHeader = (file: FileHeaderRow | undefined) => {
  const title = typeof file?.title === "string" ? file.title.trim() : undefined;
  const originalName = file?.original_name;
  return {
    title: title || originalName,
    subTitle: title && title !== originalName ? originalName : undefined,
  };
};

export const FILE_TABLE_SELECT = {
  id: 1,
  original_last_modified: 1,
  original_name: 1,
  content_type: 1,
} satisfies Partial<Record<keyof FilesTableRow, 1>>;

export type DBManagedTableSchema = {
  file_pages: {
    columns: TableRowFromTableConfig<{ columns: typeof filePageColumns }>;
  };
  files: {
    columns: FilesTableRow;
  };
  file_annotations: {
    columns: AnnotationsTableRow;
  };
  files_versions: {
    columns: FilesTableRow & { file_id: string };
  };
};
