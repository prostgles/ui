import { getFilePagesTableName } from "@common/managedTableSchema";
import type { ProstglesContext } from "@src/schemaConfig";
import type { TableHooks } from "prostgles-server";
import { replaceFilePages } from "./replaceFilePages";
import { getFilePages, type AnnotationDocument } from "./getFilePages";

export const getFilesTableTextExtractionHook = (
  fileTable: string,
  extractText: boolean,
): TableHooks<void, ProstglesContext> => ({
  [fileTable]: {
    beforeEach: [
      {
        commands: { insert: 1, update: 1 },
        validate: ({ data, hookContext }) => {
          if (!hookContext?.data) return;
          return {
            row: {
              ...data,
              docling_metadata:
                extractText ? null : (data.docling_metadata ?? null),
              ...(extractText && { text_extraction_job_id: null }),
            },
          };
        },
      },
    ],
    afterEach: [
      {
        commands: { insert: 1, update: 1 },
        changedFields: ["storage_key", "docling_metadata"],
        validate: async ({ row, dbx }) => {
          const pagesTable = dbx[getFilePagesTableName(fileTable)]!;
          const revision = { file_id: row.id, file_version: row.version ?? 1 };
          await replaceFilePages(
            pagesTable,
            revision,
            getFilePages(row.docling_metadata as AnnotationDocument | null),
          );
        },
      },
    ],
  },
});
