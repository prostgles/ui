import {
  findAnnotationText,
  type AnnotationTextSelection,
} from "@common/annotationText";
import {
  getFilePagesTableName,
  type annotationsTableColumns,
} from "@common/managedTableSchema";
import type { ProstglesContext } from "@src/schemaConfig";
import type { TableHooks } from "prostgles-server";
import type { TableRowFromColumnDefinitions } from "prostgles-server/dist/TableConfig/TableRowFromColumnDefinitions";
import type { FileTableRowWithExtraction } from "./getFilesTableJobs";
import type { FilePage } from "./getFilePages";

export const getAnnotationsTableHook = (
  annotationsTable: string,
  fileTable: string,
  fileVersionsTable: string | undefined,
): TableHooks<AnnotationSchema, ProstglesContext> => ({
  [annotationsTable as "file_annotations"]: {
    beforeEach: [
      {
        commands: { insert: 1, update: 1 },
        validate: async ({ data, command, dbx, filter }) => {
          const anchorFields = [
            "file_id",
            "file_version",
            "page",
            "end_page",
            "start_text",
            "end_text",
            "text_selections",
          ];
          if (
            command === "update" &&
            !anchorFields.some((key) => key in data)
          ) {
            return;
          }
          const previous =
            command === "update" ?
              await dbx[annotationsTable as "file_annotations"].find(filter, {
                limit: 2,
              })
            : [];
          if (command === "update" && !previous.length) {
            return;
          }
          if (previous.length > 1) {
            throw new Error(
              "Update annotation anchors one annotation at a time",
            );
          }
          const row = { ...previous[0], ...data };
          if (typeof row.file_id !== "string") {
            throw new Error("Provide an annotation file_id");
          }
          const currentFile = await dbx[fileTable as "files"].findOne(
            { id: row.file_id },
            { select: fileVersionsTable ? { version: 1 } : { id: 1 } },
          );
          if (!currentFile) {
            throw new Error("Annotation file was not found");
          }
          const fileVersion =
            row.file_version ??
            (command === "insert" && fileVersionsTable ?
              currentFile.version
            : null);
          if (
            fileVersionsTable &&
            (!fileVersion || !Number.isInteger(fileVersion))
          ) {
            throw new Error("Provide an annotation file_version");
          }
          if (!fileVersionsTable && fileVersion !== null) {
            throw new Error("Annotation file_version requires file versioning");
          }
          if (
            fileVersionsTable &&
            !(await dbx[fileVersionsTable as "files_versions"].findOne(
              {
                file_id: row.file_id,
                version: fileVersion,
              },
              { select: { id: 1 } },
            ))
          ) {
            throw new Error("Annotation file version was not found");
          }
          const explicit =
            data.text_selections ??
            ((
              Object.keys(data).every(
                (key) =>
                  !["page", "end_page", "start_text", "end_text"].includes(key),
              )
            ) ?
              row.text_selections
            : undefined);
          const pagesTable =
            dbx[getFilePagesTableName(fileTable) as "file_pages"];
          const revision = {
            file_id: row.file_id,
            file_version: fileVersion ?? 1,
          };
          const requestedPages =
            explicit ?
              {
                page_number: {
                  $in: explicit
                    .filter((selection) => !selection.rects?.length)
                    .map((selection) => selection.page),
                },
              }
            : {
                "page_number.>=": row.page ?? 1,
                "page_number.<=": row.end_page ?? row.page ?? 1,
              };
          const pages = await pagesTable.find(
            { ...revision, ...requestedPages },
            {
              select: { page_number: 1, page_text: 1, segments: 1 },
              limit: null,
            },
          );
          const hasExtractedText =
            pages.length ||
            (await pagesTable.findOne(revision, {
              select: { page_number: 1 },
            }));
          const pagesByNumber = new Map(
            pages.map((page) => [page.page_number, page]),
          );
          const getPage = (pageNumber: number) => {
            const page = pagesByNumber.get(pageNumber);
            if (!page && hasExtractedText)
              throw new Error(
                `Page ${pageNumber} is missing from extracted text`,
              );
            return page;
          };
          const resolve = (
            page: number,
            startText: string,
            endText: string,
            selectionIndex: number | undefined,
          ): AnnotationTextSelection[] => {
            if (!startText.trim() || !endText.trim())
              throw new Error("Provide non-empty startText and endText");
            const source = getPage(page);
            if (!source) return [{ page, startText, endText }];
            try {
              const start = findAnnotationAnchor(
                source.page_text,
                startText,
                selectionIndex === undefined ? "start_text" : (
                  `text_selections[${selectionIndex}].startText`
                ),
              );
              const end = findAnnotationAnchor(
                source.page_text,
                endText,
                selectionIndex === undefined ? "end_text" : (
                  `text_selections[${selectionIndex}].endText`
                ),
              );
              if (end.start < start.start || end.end < start.end)
                throw new Error("endText must not precede startText");
              return getPageSelections(source, start.start, end.end);
            } catch (error) {
              throw new Error(
                `Annotation on page ${page}: ${(error as Error).message}`,
              );
            }
          };
          let selections: AnnotationTextSelection[];
          if (explicit) {
            if (!explicit.length)
              throw new Error("Provide at least one text selection");
            selections = explicit.flatMap((selection, selectionIndex) => {
              const { page, startText, endText, rects } = selection;
              if (
                !Number.isInteger(page) ||
                page < 1 ||
                !startText.trim() ||
                !endText.trim()
              )
                throw new Error(
                  "Provide a positive page and non-empty startText and endText",
                );
              if (!rects?.length)
                return resolve(page, startText, endText, selectionIndex);
              if (
                rects.some(
                  (r) =>
                    ![r.x, r.y, r.width, r.height].every(Number.isFinite) ||
                    r.x < 0 ||
                    r.y < 0 ||
                    r.width <= 0 ||
                    r.height <= 0,
                )
              )
                throw new Error("Invalid selection rectangles");
              return [selection];
            });
          } else {
            const { page, start_text, end_text } = row;
            const endPage = row.end_page ?? page;
            if (
              typeof page !== "number" ||
              typeof endPage !== "number" ||
              !Number.isInteger(page) ||
              !Number.isInteger(endPage) ||
              page < 1 ||
              endPage < page
            )
              throw new Error(
                "Annotation pages must be positive integers with end_page >= page",
              );
            if (
              typeof start_text !== "string" ||
              typeof end_text !== "string" ||
              !start_text.trim() ||
              !end_text.trim()
            )
              throw new Error("Provide non-empty start_text and end_text");
            selections = [];
            for (let p = page; p <= endPage; p++) {
              if (page === endPage) {
                selections.push(...resolve(p, start_text, end_text, undefined));
                continue;
              }
              const source = getPage(p);
              if (!source)
                throw new Error(
                  "Page-spanning anchors require extracted text; provide text_selections instead",
                );
              const start =
                p === page ?
                  findAnnotationAnchor(
                    source.page_text,
                    start_text,
                    `Annotation on page ${p}, start_text`,
                  ).start
                : 0;
              const end =
                p === endPage ?
                  findAnnotationAnchor(
                    source.page_text,
                    end_text,
                    `Annotation on page ${p}, end_text`,
                  ).end
                : source.page_text.length;
              const text = source.page_text.slice(start, end);
              if (text.trim())
                selections.push(...getPageSelections(source, start, end));
            }
          }
          if (!selections.length)
            throw new Error("Annotation contains no selected text");
          selections.sort((a, b) => a.page - b.page);
          return {
            row: {
              ...data,
              file_version: fileVersion,
              page: selections[0]!.page,
              end_page: selections.at(-1)!.page,
              text_selections: selections,
              text: selections
                .map((s) =>
                  s.startText === s.endText ?
                    s.startText
                  : `${s.startText}\n…\n${s.endText}`,
                )
                .join("\n"),
            },
          };
        },
      },
    ],
  },
});

const getPageSelections = (
  {
    page_number: page,
    page_text,
    segments,
  }: Pick<FilePage, "page_number" | "page_text" | "segments">,
  start: number,
  end: number,
): AnnotationTextSelection[] => {
  if (!segments) {
    const text = page_text.slice(start, end);
    return [{ page, startText: text, endText: text }];
  }
  return segments
    .filter((segment) => segment.start < end && segment.end > start)
    .map((segment) => {
      const text = page_text.slice(
        Math.max(start, segment.start),
        Math.min(end, segment.end),
      );
      return { page, startText: text, endText: text, bounds: [segment.bounds] };
    });
};

const findAnnotationAnchor = (text: string, quote: string, field: string) => {
  try {
    return findAnnotationText(text, quote);
  } catch (error) {
    throw new Error(
      `${field} ${JSON.stringify(quote)}: ${(error as Error).message}`,
    );
  }
};

/** Schema keys are aliases for the configured table names. */
type AnnotationSchema = {
  files: {
    columns: FileTableRowWithExtraction;
  };
  files_versions: {
    columns: AnnotationSchema["files"]["columns"] & { file_id: string };
  };
  file_pages: { columns: FilePage & { file_id: string; file_version: number } };
  file_annotations: {
    columns: TableRowFromColumnDefinitions<typeof annotationsTableColumns>;
  };
};
