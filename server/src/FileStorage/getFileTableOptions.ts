import {
  type annotationsTableColumns,
  getFilePagesTableName,
  type TableOptions,
} from "@common/managedTableSchema";
import type { FileTableConfig } from "prostgles-server/dist/ProstglesTypes";
import { getFileVersionTableName } from "prostgles-server/dist/StorageClient/fileVersionUtils";

export const getFileTableOptions = (
  fileTable: FileTableConfig,
  annotationsTable: string | undefined,
): Record<string, Partial<TableOptions>> => ({
  [fileTable.tableName]: fileTableOptions,
  [getFilePagesTableName(fileTable.tableName)]: {
    managedTableType: "file-pages",
    label: "File pages",
    columns: { segments: { show: false }, search_vector: { show: false } },
  },
  ...(fileTable.versioning && {
    [getFileVersionTableName(fileTable)]: {
      ...fileTableOptions,
      managedTableType: "file-versions",
      label: "File versions",
    },
  }),
  ...(annotationsTable && { [annotationsTable]: annotationsTableOptions }),
});

const fileTableOptions: TableOptions = {
  referenceDisplay: undefined,
  managedTableType: "files",
  sort: undefined,
  card: {
    headerColumn: "original_name",
    subHeaderColumns: ["original_last_modified", "content_length"],
    summaryFields: ["description", "url"],
    layoutSections: [
      {
        items: [
          "id",
          "extension",
          "content_type",
          "added",
          "updated",
          "version",
        ],
      },
    ],
  },
  icon: "File",
  label: "Files",
  rowIconColumn: "url",
  columns: {
    original_last_modified: { label: "Last modified" },
    content_length: {
      label: "Size",
      renderAs: { type: "Unit", params: { sourceUnit: "B" } },
    },
    url: {
      renderAs: {
        type: "Media",
        params: {
          contentType: { mode: "From URL Extension" },
          titleColumn: "original_name",
        },
      },
    },
    storage_key: { show: false },
    etag: { show: false },
    cloud_url: { show: false, renderAs: { type: "URL" } },
    local_file_path: { show: false },
    signed_url: { show: false, renderAs: { type: "URL" } },
    signed_url_expires: { show: false },
    deleted: { show: false },
    deleted_from_storage: { show: false },
    data: { show: false },
    docling_metadata: {
      show: false,
      renderAs: {
        type: "DoclingDocument",
      },
    },
    text_extraction_job_id: { show: false },
  },
};

const annotationsTableOptions: TableOptions = {
  referenceDisplay: undefined,
  managedTableType: "file-annotations",
  sort: undefined,
  columns: {
    color: { renderAs: { type: "Color" } },
    end_page: { show: false },
    start_text: { show: false },
    end_text: { show: false },
    text_selections: { show: false },
  } satisfies Partial<
    Pick<
      NonNullable<TableOptions["columns"]>,
      keyof typeof annotationsTableColumns
    >
  >,
  card: {
    headerColumn: "name",
    subHeaderColumn: "text",
    summaryFields: ["id", "file_id", "file_version", "page"],
    layoutSections: [],
  },
  icon: "Link",
  label: "File annotations",
  rowIconColumn: undefined,
};
