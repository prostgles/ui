import { getFunctionInputVariants } from "prostgles-types";
import Btn from "@components/Btn";
import { getSearchRanking } from "@components/SearchList/searchMatchUtils/getSearchRanking";
import { SvgIcon } from "@components/SvgIcon";
import type {
  SearchListItem,
  SearchListProps,
  SvgIconName,
} from "@components/SearchList/SearchList";
import React, { useMemo } from "react";
import type { SearchAllProps } from "../SearchAll";
import type { SearchAllResult } from "../SearchAllResultPopup";
import type { SearchAllState } from "./useSearchAllState";
import type { useSearchTables } from "./useSearchTables";
import type { ChartOptions } from "@common/ColumnConfig/WindowData";
import { mdiCubeOutline } from "@mdi/js";

export const useSearchAllListProps = ({
  mode,
  searchRows,
  typesToSearch,
  methods,
  tablesAndViews,
  queries,
  agenticWorkflows,
  tables,
  db,
  onOpen,
  onClose,
  onOpenAgenticWorkflow,
  onOpenDBObject,
  onOpenResult,
  matchedRows,
  searchTerm,
  matchCase,
}: SearchAllState &
  SearchAllProps &
  ReturnType<typeof useSearchTables> & {
    onOpenResult: (result: SearchAllResult) => void;
  }) => {
  const placeholder = "Search...";

  let items: SearchListProps["items"],
    onSearch: SearchListProps["onSearch"] = undefined;

  const tableHash = useMemo(
    () => new Map(tables.map((t) => [t.name, t])),
    [tables],
  );

  if (mode === "views and queries") {
    /** Prioritise public schema */
    items = (typesToSearch.includes("tables") ? tablesAndViews : [])
      .map((suggestion): SearchListItem => {
        const { name, label, type, subLabel, icon } = suggestion;
        return {
          key: name,
          label,
          subLabel,
          ranking: (term) =>
            getSearchRanking(term, [label, name, subLabel ?? ""], matchCase),
          iconLeft: {
            type: "SvgIcon",
            pathName:
              (icon as SvgIconName | undefined) ??
              (type === "table" ? "Table"
              : type === "function" ? "Function"
              : "ChatQuestion"),
          },
          onPress: (e, term) => {
            onClose();
            onOpenDBObject(suggestion);
          },
        };
      })
      .concat(
        (typesToSearch.includes("queries") ? (queries ?? []) : []).map((q) => ({
          key: q.id,
          label: q.name,
          subLabel: q.sql || "", // sliceText(q.sql || "", 200) ,
          iconLeft: {
            type: "SvgIcon",
            pathName: "ScriptTextPlay",
          },
          onPress: (e, term) => {
            onClose();
            let extra = {};
            if (
              q.sql &&
              term &&
              q.sql.toLowerCase().includes(term.toLowerCase())
            ) {
              const lines = q.sql.split("\n").map((l) => l.toLowerCase());
              const lineNumber = lines.findIndex((s) =>
                s.includes(term.toLowerCase()),
              );
              const cursorPosition: ChartOptions<"sql">["cursorPosition"] = {
                column: lines[lineNumber]!.indexOf(term.toLowerCase()) + 1,
                lineNumber: lineNumber + 1,
              };

              extra = { options: { ...q.options, cursorPosition } };
            }
            q.$update({ closed: false, ...extra }, { deepMerge: true });
          },
        })),
      )
      .concat(
        !typesToSearch.includes("actions") ?
          []
        : Object.entries(methods).map(([methodKey, method]) => ({
            key: methodKey,
            label: methodKey,
            subLabel: [
              ...new Set(
                getFunctionInputVariants(method.input ?? {}).flatMap(
                  Object.keys,
                ),
              ),
            ].join(", "),
            iconLeft: {
              type: "SvgIcon",
              pathName: "Function",
            },
            onPress: (e, term) => {
              onClose();
              onOpenDBObject(undefined, methodKey);
            },
          })),
      )
      .concat(
        !typesToSearch.includes("workflows") ?
          []
        : (agenticWorkflows ?? []).map((workflow) => ({
            key: `workflow-${workflow.id}`,
            label: workflow.name,
            subLabel: workflow.definition_summary,
            iconLeft: { type: "Icon", path: mdiCubeOutline },
            ranking: (term) =>
              getSearchRanking(
                term,
                [workflow.name, workflow.definition_summary],
                matchCase,
              ),
            onPress: () => {
              onClose();
              onOpenAgenticWorkflow(workflow);
            },
          })),
      );
  } else {
    onSearch = searchRows;
    items = matchedRows?.map((m, i): SearchListItem => {
      const { file } = m;
      const table = tableHash.get(m.table);
      const defaultIcon: SvgIconName =
        db[m.table]?.insert ? "TableEdit" : "Table";
      const matchedText = m.match.flat().join("");
      return {
        ...m,
        key: `${m.$rowhash + i}`,
        label: matchedText,
        subLabel:
          file ?
            [
              m.rowTitle,
              file.version && `Revision ${file.version}`,
              `Page ${file.page}`,
            ]
              .filter(Boolean)
              .join(" · ")
          : m.rowTitle !== matchedText ? m.rowTitle
          : undefined,
        parentLabels: [table?.label || m.table],
        groupIcon: <SvgIcon icon={table?.icon || defaultIcon} size={20} />,
        rowClassname: "trigger-hover",
        styles: {
          rowInner: {
            alignItems: "flex-start",
          },
          labelWrapper: { minWidth: 0 },
        },
        title: "Open record details",
        contentRight: (
          <div
            className="flex-col ai-end gap-p25 f-0 min-w-0"
            style={{ maxWidth: "50%" }}
            onKeyDown={(event) => event.stopPropagation()}
            onKeyUp={(event) => event.stopPropagation()}
          >
            <span
              className="text-2 font-12 text-ellipsis max-w-full"
              title={m.colName}
            >
              {m.colName}
            </span>
            <div className="show-on-trigger-hover flex-row-wrap jc-end gap-p25">
              <Btn
                size="small"
                variant="outline"
                data-command="SearchAll.OpenTable"
                data-key={m.table}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpen({
                    table: m.table,
                    filter: [
                      {
                        fieldName: m.colName,
                        type: "$term_highlight",
                        value: searchTerm,
                      },
                    ],
                  });
                  onClose();
                }}
              >
                Open table
              </Btn>
              {file && (
                <Btn
                  size="small"
                  onClick={(event) => {
                    event.stopPropagation();
                    onOpenResult({
                      type: "file",
                      ...file,
                      searchTerm,
                      name: m.rowTitle,
                    });
                  }}
                >
                  Open file
                </Btn>
              )}
            </div>
          </div>
        ),
        onPress:
          !table ? undefined : (
            (event) =>
              onOpenResult({
                type: "row",
                table,
                rowFilter: m.rowFilter,
                anchorRect: event.currentTarget.getBoundingClientRect(),
              })
          ),
      };
    });
  }

  return { items, onSearch, placeholder };
};
