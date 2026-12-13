import React, { useCallback, useState } from "react";
import type { SearchAllProps } from "../SearchAll";
import type { SearchAllResult } from "../SearchAllResultPopup";
import { type SearchMatch } from "../SearchMatchRow";
import type { SearchAllState } from "./useSearchAllState";
import { getBestTextColumns } from "../../SmartForm/SmartFormField/fetchForeignKeyOptions";
import type { DetailedFilterBase } from "@common/filterUtils";
import { getReferenceJoinPath } from "../../W_Table/tableUtils/getReferenceJoinPath";
import { getTableRowIdentityColumns } from "../../W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import type { DBManagedTableSchema } from "@components/MediaViewer/managedTableUtils";
import type {
  DetailedJoinSelect,
  FileTableRow,
  FileVersionTableRow,
} from "prostgles-types";

type FilePageRow = DBManagedTableSchema["file_pages"]["columns"];
type FileSourceRow = FileTableRow | FileVersionTableRow;
const fileSourceColumns = [
  "original_name",
  "content_type",
] satisfies (keyof FileSourceRow)[];
type SelectedFileSource = Partial<
  Pick<FileSourceRow, (typeof fileSourceColumns)[number]>
>;

export const useSearchTables = (props: SearchAllProps & SearchAllState) => {
  const { db, mode, tables, tablesToSearch, matchCase } = props;

  const [matchedRows, setMatchedRows] = useState<
    (SearchMatch & {
      $rowhash: any;
      colName: string;
      rowTitle: string | undefined;
      rowFilter: DetailedFilterBase[];
      file:
        | Omit<
            Extract<SearchAllResult, { type: "file" }>,
            "type" | "searchTerm" | "name"
          >
        | undefined;
    })[]
  >();

  const [searchTerm, setSearchTerm] = useState("");
  const [searchProgress, setSearchProgress] = useState<string>();
  const cancelSearch = React.useRef<VoidFunction>();
  React.useEffect(() => () => cancelSearch.current?.(), []);
  const searchRows = useCallback(
    (term = "") => {
      cancelSearch.current?.();
      setSearchTerm(term);
      setMatchedRows(undefined);
      setSearchProgress(term ? "Searching..." : undefined);
      if (!term) {
        return;
      }
      const abortController = new AbortController();
      const timeout = setTimeout(async () => {
        if (mode === "rows") {
          try {
            const pageSource = getFilePageSearchSource(tables);
            for (const [index, k] of tablesToSearch.entries()) {
              /** Exclude numeric and timestamp columns when term contains characters  */
              let colsToSearch: "*" | string[] = "*";
              const table = tables.find((t) => t.name === k);
              const cols = table?.columns;
              const isFilePages = table?.managedTableType === "file-pages";
              const isFileSource =
                table?.isFileTable || k === pageSource?.versionsTable;
              const identityColumns =
                table ? getTableRowIdentityColumns(table) : [];
              const titleColumn =
                table &&
                (cols?.find(
                  (column) =>
                    column.select && column.name === table.card?.headerColumn,
                ) ??
                  getBestTextColumns(table, []).find(
                    (column) => column.select,
                  ));
              if (cols) {
                colsToSearch = cols
                  .filter(
                    (c) =>
                      c.select &&
                      c.filter &&
                      (!isFilePages ||
                        c.name === ("page_text" satisfies keyof FilePageRow)) &&
                      (!isFileSource ||
                        c.name !==
                          ("docling_metadata" satisfies keyof DBManagedTableSchema["files"]["columns"])) &&
                      c.udt_name !== "geography" &&
                      c.udt_name !== "geometry" &&
                      (!/[a-z]/i.test(term) || c.tsDataType !== "number"),
                  )
                  .map((c) => c.name);
              }

              const tableHandler = db[k];
              if (tableHandler?.find && colsToSearch.length) {
                setSearchProgress(
                  `Searching ${k} (${index + 1}/${tablesToSearch.length})`,
                );
                const s = {
                    $term_highlight: [
                      colsToSearch,
                      term,
                      { edgeTruncate: 30, matchCase, returnType: "object" },
                    ],
                  },
                  filter = {
                    $term_highlight: [
                      colsToSearch,
                      term,
                      { matchCase, returnType: "boolean" },
                    ],
                  },
                  res = await tableHandler.find(filter, {
                    select: {
                      $rowhash: 1,
                      s,
                      ...(isFilePages &&
                        pageSource && { sourceFile: pageSource.select }),
                      ...(!isFilePages &&
                        titleColumn && {
                          rowTitle: { $column: [titleColumn.name] },
                        }),
                      ...(identityColumns.length && {
                        rowIdentity: {
                          $jsonb_build_object: identityColumns.map(
                            ({ name }) => name,
                          ),
                        },
                      }),
                    },
                    limit: 3,
                  }); /** Search top 3 records per table */

                if (abortController.signal.aborted) {
                  break;
                }

                const _matches = res
                  .filter((r) => r.s)
                  .map((r) => {
                    const colName = Object.keys(r.s)[0]!;
                    const sourceFiles: SelectedFileSource[] | undefined =
                      r.sourceFile;
                    const firstSourceFile = sourceFiles?.[0];
                    const rowIdentity: Record<string, unknown> | undefined =
                      r.rowIdentity;
                    const filePageIdentity:
                      Partial<Record<keyof FilePageRow, unknown>> | undefined =
                      isFilePages ? rowIdentity : undefined;
                    return {
                      $rowhash: r.$rowhash,
                      table: k,
                      colName,
                      rowTitle:
                        isFilePages ? firstSourceFile?.original_name
                        : r.rowTitle == null ? undefined
                        : String(r.rowTitle),
                      match: r.s[colName],
                      rowFilter:
                        (
                          rowIdentity &&
                          Object.values(rowIdentity).every(
                            (value) => value != null,
                          )
                        ) ?
                          Object.entries(rowIdentity).map(
                            ([fieldName, value]) => ({ fieldName, value }),
                          )
                        : [{ fieldName: "$rowhash", value: r.$rowhash }],
                      file:
                        (
                          isFilePages &&
                          firstSourceFile &&
                          typeof filePageIdentity?.file_id === "string" &&
                          typeof filePageIdentity.page_number === "number"
                        ) ?
                          {
                            fileId: filePageIdentity.file_id,
                            contentType: firstSourceFile.content_type,
                            page: filePageIdentity.page_number,
                            version:
                              (
                                pageSource?.versionsTable &&
                                typeof filePageIdentity.file_version ===
                                  "number"
                              ) ?
                                filePageIdentity.file_version
                              : undefined,
                          }
                        : undefined,
                    };
                  });

                if (_matches.length) {
                  setMatchedRows((prev) => [...(prev || []), ..._matches]);
                }
              }
            }
          } catch (error) {
            if (error instanceof Error && error.name !== "AbortError") {
              throw error;
            }
          } finally {
            if (!abortController.signal.aborted) {
              setSearchProgress(undefined);
            }
          }
        }
      }, 600);
      cancelSearch.current = () => {
        clearTimeout(timeout);
        abortController.abort();
      };
    },
    [mode, db, tablesToSearch, tables, matchCase],
  );

  return { searchRows, matchedRows, searchTerm, searchProgress };
};

const getFilePageSearchSource = (tables: SearchAllProps["tables"]) => {
  const pagesTable = tables.find(
    (table) => table.managedTableType === "file-pages",
  );
  if (!pagesTable) return;
  const getPageReference = (columnName: keyof FilePageRow) =>
    pagesTable.columns.find((column) => column.name === columnName)
      ?.references?.[0];
  const revision = getPageReference("file_version");
  const reference = revision ?? getPageReference("file_id");
  if (!reference) return;
  const source = tables.find((table) => table.name === reference.ftable);
  const select = fileSourceColumns.filter((name) =>
    source?.columns.some((column) => column.select && column.name === name),
  );
  if (!select.length) return;
  return {
    versionsTable: revision?.ftable,
    select: {
      $leftJoin: [getReferenceJoinPath(reference)],
      select,
    } satisfies DetailedJoinSelect,
  };
};
