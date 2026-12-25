import type { FilePage } from "./getFilePages";

type FilePageRevision = { file_id: string; file_version: number };

export const replaceFilePages = async (
  pagesTable: {
    delete: (filter: FilePageRevision) => Promise<unknown>;
    insertMany: (rows: (FilePage & FilePageRevision)[]) => Promise<unknown>;
  },
  revision: FilePageRevision,
  pages: FilePage[],
) => {
  await pagesTable.delete(revision);
  if (pages.length) {
    await pagesTable.insertMany(
      pages.map((page) => ({ ...page, ...revision })),
    );
  }
};
