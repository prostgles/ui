import type { DetailedFilter } from "@common/filterUtils";
import { isJoinedFilter } from "@common/filterUtils";
import ErrorComponent from "@components/ErrorComponent";
import { useMemoDeep } from "prostgles-client";
import type { AnyObject } from "prostgles-types";
import React from "react";
import { SmartSearch } from "../SmartFilter/SmartSearch/SmartSearch";
import type { SmartFilterBarProps } from "./SmartFilterBar";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";

type P = Pick<
  SmartFilterBarProps,
  "db" | "tables" | "style" | "focusSearchOnOpen"
> & {
  tableName: string;
  placeholder?: string;
  columns?: ColumnConfig[];
  inHeader?: boolean;
  filter: DetailedFilter[];
  extraFilters: AnyObject[] | undefined;
  onFilterChange: (newFilter: DetailedFilter[]) => void;
};

export const SmartFilterBarSearch = ({
  tables,
  db,
  tableName,
  placeholder,
  filter,
  extraFilters,
  onFilterChange,
  style,
  columns,
  inHeader,
  focusSearchOnOpen,
}: P) => {
  const autoFocus = focusSearchOnOpen?.current;
  React.useEffect(() => {
    if (focusSearchOnOpen) focusSearchOnOpen.current = false;
  }, [focusSearchOnOpen]);
  const table = useMemoDeep(
    () => tables.find((t) => t.name === tableName),
    [tables, tableName],
  );
  if (!table) {
    return <ErrorComponent error="Table not found" />;
  }
  return (
    <SmartSearch
      autoFocus={autoFocus}
      placeholder={placeholder}
      variant={inHeader ? "search-no-shadow" : undefined}
      inputStyle={inHeader ? { minWidth: 0 } : undefined}
      tables={tables}
      db={db}
      style={{
        alignSelf: "center",
        ...(inHeader ?
          { width: "240px", minWidth: 0, maxWidth: "40vw", margin: "unset" }
        : { width: "500px", maxWidth: "80vw" }),
        ...style,
      }}
      className="m-auto"
      tableName={tableName}
      columnConfigs={columns}
      detailedFilter={filter}
      extraFilters={extraFilters}
      onPressEnter={(term, existingFilters, options) => {
        onFilterChange([
          ...existingFilters,
          {
            fieldName: "*",
            type: "$term_highlight",
            value: term,
            minimised: true,
            ...options,
          },
        ]);
      }}
      onChange={(val) => onFilterChange(val?.filter ?? [...filter])}
    />
  );
};

export const toggleAllFilters = (
  filters: DetailedFilter[],
  minimised?: boolean,
) => {
  const someFiltersExpanded = minimised ?? filters.some((f) => !f.minimised);

  return filters.map((f) => {
    if (isJoinedFilter(f) && "fieldName" in f.filter) {
      f.filter.minimised = someFiltersExpanded;
    }
    return {
      ...f,
      minimised: someFiltersExpanded,
    };
  });
};
