import {
  getSmartGroupFilter,
  type DetailedFilter,
  type DetailedFilterBase,
} from "@common/filterUtils";
import type {
  OnPartialResult,
  SearchListItem,
  SearchListProps,
  SearchListSearchOptions,
} from "@components/SearchList/SearchList";
import { getValueAsText } from "@components/SearchList/SearchListContent";
import { getSearchRanking } from "@components/SearchList/searchMatchUtils/getSearchRanking";
import React from "react";
import { SearchMatchRow } from "src/dashboard/SearchAll/SearchMatchRow";
import { isDefined } from "../../../utils/utils";
import type { SmartSearch } from "./SmartSearch";
import {
  getSmartSearchRows,
  type SmartSearchResultRows,
} from "./getSmartSearchRows";
import type { ColumnValue } from "@common/ColumnConfig/columnStyleTypes";
import { reverseParsedPath } from "prostgles-types";
import type { SmartSearchColumn } from "./getSmartSearchColumns";

export async function onSearchItems(
  this: SmartSearch,
  term: string,
  opts?: SearchListSearchOptions,
  onPartialResult?: OnPartialResult,
): Promise<void> {
  if (typeof term !== "string") {
    return;
  }
  if (!term.length && !this.props.searchEmpty) {
    this.props.onChange?.();
    return;
  }
  const matchCase = opts?.matchCase ?? false;
  const { db, tableName, onType } = this.props;
  const searchAll = opts?.searchAll ?? false;
  const detailedFilter = this.getSearchFilters(searchAll);
  const columns = this.searchColumns;

  if (!columns.length) {
    throw "no cols ";
  }
  onType?.(term);

  const rows: {
    row: SmartSearchResultRows[number];
    searchColumn: SmartSearchColumn;
  }[] = [];
  const fetchColumnResults = async (searchColumn: SmartSearchColumn) => {
    const { path } = searchColumn;
    /* First we try to match the start. If not enough matches then match any part of text */
    try {
      const result = await getSmartSearchRows({
        db,
        tableName: searchColumn.tableName,
        columns: [searchColumn.info],
        tables: this.props.tables,
        column: this.props.column ?? searchColumn.name,
        expression: searchColumn.expression,
        detailedFilter: path ? (searchColumn.filter ?? []) : detailedFilter,
        extraFilters:
          path ?
            [
              {
                $existsJoined: {
                  path: reverseParsedPath(path.slice(), tableName),
                  filter: getSmartGroupFilter(detailedFilter, {
                    filters: this.props.extraFilters,
                  }),
                },
              },
            ]
          : this.props.extraFilters,
        term,
        selectedColumns: this.props.selectedColumns,
        matchCase,
        currentlySearchedColumn: searchColumn.name,
      });
      return result.map((row) => ({ row, searchColumn }));
    } catch (e) {
      console.error(e);
    }

    return [];
  };
  const asSearchItems = (fetchedRows: typeof rows) => {
    const searchItems: SearchListProps["items"] = fetchedRows
      .map(({ row: r, searchColumn }, i) => {
        if (!r.prgl_term_highlight) return undefined;
        const matchEntry = Object.entries(r.prgl_term_highlight)[0];
        if (!matchEntry) return undefined;
        const [colName, highlight] = matchEntry;
        let node: React.ReactNode = null;
        let columnValue: ColumnValue, columnTermValue;
        if (colName) {
          /** If date then put the returned content as value */
          columnTermValue = highlight.flat().join("");
          columnValue = r[colName];

          node = (
            <div className="flex-col ws-pre f-1">
              {(!this.props.column || columns.length !== 1) &&
                this.props.searchOptions?.includeColumnNames !== false && (
                  <div
                    className="f-0 color-action font-14"
                    style={{
                      fontWeight: 400,
                    }}
                  >
                    {searchColumn.label}:
                  </div>
                )}
              <div className="f-1 " style={{ marginTop: "4px" }}>
                <SearchMatchRow key={i} matchRow={highlight} />
              </div>
            </div>
          );
        }

        const stringColumnValue = getValueAsText(columnValue) ?? "";

        return {
          key: i,
          content: node,
          label: stringColumnValue,
          ranking: getSearchRanking(
            term,
            [stringColumnValue, columnTermValue ?? ""],
            matchCase,
          ),
          title: stringColumnValue,
          data: columnValue,
          onPress: () => {
            const columnFilter: DetailedFilterBase = {
              fieldName: colName,
              type: searchColumn.expression ? "=" : "$in",
              value:
                searchColumn.expression ?
                  (getValueAsText(columnValue) ?? null)
                : [columnValue],
              complexFilter: searchColumn.expression && {
                type: "$filter",
                leftExpression: searchColumn.expression,
              },
              minimised: true,
            };
            const newFilter: DetailedFilter =
              searchColumn.path ?
                {
                  type: "$existsJoined",
                  path: searchColumn.path,
                  filter: {
                    $and: [...(searchColumn.filter ?? []), columnFilter],
                  },
                  minimised: true,
                }
              : columnFilter;
            const result: DetailedFilter[] = [
              ...this.getSearchFilters(searchAll),
              newFilter,
            ];
            const val = {
              filter: result,
              columnValue,
              columnTermValue,
              term,
              colName,
            };
            this.props.onChange?.(val);
          },
        } satisfies SearchListItem;
      })
      .filter(isDefined)
      .sort((firstMatch, secondMatch) =>
        !term ? 0 : (
          firstMatch.ranking - secondMatch.ranking ||
          firstMatch.label.length - secondMatch.label.length
        ),
      );
    return searchItems;
  };
  const hasChars = Boolean(term && /[a-z]/i.test(term));
  for (const column of columns) {
    if (!hasChars || column.info.tsDataType !== "number") {
      const columnRows = await fetchColumnResults(column);
      if (opts?.signal.aborted) return;
      rows.push(...columnRows);
    }
    onPartialResult?.(asSearchItems(rows));
  }
}
