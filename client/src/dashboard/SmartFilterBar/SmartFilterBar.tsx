import type { DetailedFilter } from "@common/filterUtils";
import { isJoinedFilter } from "@common/filterUtils";
import Btn, { type BtnProps } from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow, FlexRowWrap, classOverride } from "@components/Flex";
import {
  mdiTableColumn,
  mdiTableRow,
  mdiUnfoldLessHorizontal,
  mdiUnfoldMoreHorizontal,
} from "@mdi/js";
import type { AnyObject } from "prostgles-types";
import React from "react";
import type { PrglCore } from "../../App";
import type { WindowSyncItem } from "../Dashboard/dashboardUtils";
import { SmartAddFilter } from "../SmartFilter/SmartAddFilter";
import type {
  ColumnConfig,
  ColumnSort,
} from "@common/ColumnConfig/ColumnConfig";
import { SmartFilterBarFilters } from "./SmartFilterBarFilters";
import { SmartFilterBarRightActions } from "./SmartFilterBarRightActions";
import { SmartFilterBarSearch } from "./SmartFilterBarSearch";
import { useSmartFilterBarState } from "./useSmartFilterBarState";
import { getColumnsWithInfo } from "../W_Table/tableUtils/getColumnsWithInfo";

export type SmartFilterBarProps = PrglCore & {
  className?: string;
  innerClassname?: string;
  style?: React.CSSProperties;

  filterFields?: string[];
  leftContent?: React.ReactNode;
  rightContent?: React.ReactNode;
  showInsertUpdateDelete?: {
    onSuccess?: VoidFunction;
    showInsert?: boolean | Pick<BtnProps, "children">;
    showupdate?: boolean;
    showdelete?: boolean;
  };
  rowCount: number | undefined;
  hideSort?: boolean;
  filtersOnly?: boolean;
  focusSearchOnOpen?: React.MutableRefObject<boolean>;
  extraFilters?: AnyObject[];
  fixedData?: AnyObject;
} & (
    | {
        w: WindowSyncItem<"table"> | WindowSyncItem<"card">;
      }
    | {
        filter?: DetailedFilter[];
        having?: DetailedFilter[];
        table_name: string;
        onChange: (newFilter: DetailedFilter[], isAggregate?: boolean) => any;
        onHavingChange?: (newFilter: DetailedFilter[]) => any;

        onSortChange: undefined | ((newSort: ColumnSort | undefined) => void);
        sort?: ColumnSort;
        columns?: ColumnConfig[];
      }
  );

export const SmartFilterBar = (props: SmartFilterBarProps) => {
  const {
    db,
    tables,
    leftContent,
    filterFields,
    style,
    className,
    innerClassname,
  } = props;

  const state = useSmartFilterBarState(props);

  if (state.type === "error") {
    return <ErrorComponent error={state.error} />;
  }

  const {
    table,
    filter,
    selectedColumns,
    onFilterChange,
    someFiltersExpanded,
    colFilterLayout,
    setColFilterLayout,
  } = state;

  const filters = (
    <SmartFilterBarFilters
      state={state}
      db={db}
      tables={tables}
      extraFilters={props.extraFilters}
      filtersOnly={props.filtersOnly}
    />
  );
  if (props.filtersOnly) {
    if (!state.hasFilters && !state.hasHavingFilters) return null;
    return (
      <FlexCol className={className} style={style}>
        {filters}
      </FlexCol>
    );
  }

  return (
    <FlexCol
      className={classOverride(
        "SmartFilterBar min-h-0 min-w-0 relative gap-0",
        className,
      )}
      style={style}
      data-command="SmartFilterBar"
    >
      {leftContent}

      <FlexRowWrap
        className={classOverride(
          "TopRow min-h-0 f-0 relative ai-center gap-p5",
          innerClassname,
        )}
      >
        <SmartAddFilter
          selectedColumns={selectedColumns ?? []}
          tableName={table.name}
          filterFields={filterFields}
          db={db}
          tables={tables}
          detailedFilter={filter}
          onChange={onFilterChange}
        />
        {Boolean(filter.length) && (
          <>
            <Btn
              title="Expand/Collapse filters"
              iconPath={
                window.isMobileDevice ?
                  !someFiltersExpanded ?
                    mdiUnfoldMoreHorizontal
                  : mdiUnfoldLessHorizontal
                : undefined
              }
              onClick={() => {
                const newFilters = toggleAllFilters(filter);

                onFilterChange(newFilters);
              }}
            >
              {window.isMobileDevice ? null : (
                `${!someFiltersExpanded ? "Expand" : "Collapse"} filters`
              )}
            </Btn>
            <Btn
              title="Filter layout"
              iconPath={colFilterLayout ? mdiTableColumn : mdiTableRow}
              onClick={() => {
                setColFilterLayout(!colFilterLayout);
              }}
            />
          </>
        )}
        <FlexRow className={"gap-0 f-1 mx-p5 jc-center mr-p5 ai-center"}>
          <SmartFilterBarSearch
            focusSearchOnOpen={props.focusSearchOnOpen}
            db={db}
            tableName={table.name}
            columns={getColumnsWithInfo(table.name, tables, selectedColumns)}
            tables={tables}
            onFilterChange={onFilterChange}
            filter={filter}
            extraFilters={props.extraFilters}
          />
          <SmartFilterBarRightActions {...props} />
        </FlexRow>
      </FlexRowWrap>
      {filters}
    </FlexCol>
  );
};

const toggleAllFilters = (filters: DetailedFilter[], minimised?: boolean) => {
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
