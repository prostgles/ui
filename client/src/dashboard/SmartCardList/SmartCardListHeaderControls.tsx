import type { DetailedFilter } from "@common/filterUtils";
import Btn from "@components/Btn";
import { FlexRow, FlexRowWrap } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import { mdiCircle, mdiMagnify } from "@mdi/js";
import { isObject, type ValidatedColumnInfo } from "prostgles-types";
import React, { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../i18n/i18nUtils";
import { RenderFilter, type RenderFilterProps } from "../RenderFilter";
import { SortByControl } from "../SmartFilter/SortByControl";
import { SmartFilterBarSearch } from "../SmartFilterBar/SmartFilterBarSearch";
import { InsertButton } from "../SmartForm/InsertButton";
import type { SmartCardListProps } from "./SmartCardList";
import {
  formatRecordCount,
  SmartCardListHeading,
} from "./SmartCardListHeading";
import type { SmartCardListState } from "./useSmartCardListState";
import {
  getTableHeaderMethods,
  TableHeaderActions,
} from "../ActionPopup/TableHeaderActions";

export const SmartCardListHeaderControls = (
  props: SmartCardListProps & {
    totalRows: number | undefined;
    itemsLength: number | undefined;
    columns: ValidatedColumnInfo[];
    tableControls: NonNullable<SmartCardListState["tableControls"]>;
  },
) => {
  const {
    title,
    totalRows,
    db,
    tables,
    methods,
    tableControls,
    showTopBar = true,
    headerTargets,
    sql,
    fieldConfigs,
    hideColumns,
  } = props;

  const searchColumns = useMemo(
    () =>
      fieldConfigs?.map((field) => {
        const name = typeof field === "string" ? field : field.name;
        return {
          ...(typeof field === "string" ? {} : field.columnConfig),
          name,
          show:
            !hideColumns?.includes(name) &&
            (typeof field === "string" || !field.hide),
        };
      }),
    [fieldConfigs, hideColumns],
  );

  const headerActions = props.headerActions?.({ count: totalRows ?? -1 });
  const [showFilters, setShowFilters] = useState(false);
  const focusSearchOnOpen = useRef(false);
  const hasFilters = !!tableControls.localFilter?.length;
  const canSearch =
    showTopBar &&
    Boolean(
      props.itemsLength ||
      totalRows ||
      hasFilters ||
      tableControls.willShowSort,
    );

  const filterProps = useMemo(() => {
    if (!showFilters || !tableControls.localFilter?.length) {
      return;
    }
    return {
      tableName: tableControls.tableName,
      filter: { $and: tableControls.localFilter },
      onChange: (newFilter) => {
        tableControls.setLocalFilter(
          "$and" in newFilter ? newFilter.$and : [newFilter],
        );
      },
    } satisfies Pick<RenderFilterProps, "filter" | "onChange" | "tableName">;
  }, [showFilters, tableControls]);

  const hasTableActions =
    showTopBar &&
    getTableHeaderMethods(methods, tableControls.tableName).length > 0;
  const hasControls =
    headerActions ||
    hasTableActions ||
    tableControls.willShowInsert ||
    canSearch;
  const controls = hasControls && (
    <FlexRowWrap
      className="gap-p5 min-w-0 jc-end ml-auto"
      style={{ flexGrow: title ? 0 : 1 }}
    >
      {headerActions}
      {tableControls.willShowInsert && (
        <InsertButton
          buttonProps={{
            children: "Add",
          }}
          {...(isObject(showTopBar) && isObject(showTopBar.insert) ?
            showTopBar.insert
          : {})}
          db={db}
          sql={sql}
          tables={tables}
          methods={methods}
          tableName={tableControls.tableName}
        />
      )}
      {hasTableActions && (
        <TableHeaderActions
          className={canSearch ? undefined : "ml-auto"}
          methods={methods}
          tableName={tableControls.tableName}
        />
      )}
      {canSearch && (
        <FlexRow className="gap-p5 min-w-0 max-w-full ml-auto">
          {showFilters && tableControls.willShowSort && (
            <SortByControl
              value={tableControls.localOrderBy}
              columns={props.columns}
              onChange={tableControls.setLocalOrderBy}
            />
          )}
          {showFilters && (
            <SmartFilterBarSearch
              inHeader
              focusSearchOnOpen={focusSearchOnOpen}
              db={db}
              tableName={tableControls.tableName}
              tables={tables}
              columns={searchColumns}
              onFilterChange={(filters) =>
                tableControls.setLocalFilter([
                  ...filters,
                  ...(tableControls.localFilter ?? []).filter(
                    (f) => "$and" in f || "$or" in f,
                  ),
                ])
              }
              filter={(tableControls.localFilter ?? []).filter(
                (f): f is DetailedFilter => !("$and" in f || "$or" in f),
              )}
              extraFilters={
                tableControls.filter ? [tableControls.filter] : undefined
              }
            />
          )}
          <Btn
            data-command="SmartCardList.toggleFilterBar"
            title={t.W_QuickMenu["Show/Hide filtering"]}
            aria-expanded={showFilters}
            aria-description={hasFilters ? "Filters applied" : undefined}
            variant="icon"
            className="relative f-0"
            iconNode={
              <>
                <Icon path={mdiMagnify} sizeName="small" />
                {hasFilters && (
                  <Icon
                    path={mdiCircle}
                    sizePx={9}
                    className="absolute round bg-color-0 text-action"
                    style={{ top: 4, right: 4 }}
                  />
                )}
              </>
            }
            onClick={() => {
              focusSearchOnOpen.current = !showFilters;
              setShowFilters(!showFilters);
            }}
          />
        </FlexRow>
      )}
    </FlexRowWrap>
  );
  const inlineControls = !headerTargets && controls;

  /* Keep the popup controls mounted when the first or last filter changes. */
  return (
    <>
      {headerTargets?.count &&
        createPortal(formatRecordCount(totalRows), headerTargets.count)}
      {headerTargets?.controls &&
        controls &&
        createPortal(controls, headerTargets.controls)}
      {(title || inlineControls || filterProps) && (
        <FlexRowWrap
          className={`SmartCardListControls gap-p5 f-0 ${headerTargets || props.fixedControls ? "px-1 py-p5" : "py-p25"}`}
        >
          {title && (
            <SmartCardListHeading
              table={tableControls.table}
              title={title}
              totalRows={totalRows}
            />
          )}
          {inlineControls}
          {filterProps && (
            <div className="min-w-0 w-full">
              <RenderFilter
                contextData={undefined}
                selectedColumns={undefined}
                itemName={"filter"}
                hideOperand={true}
                {...filterProps}
              />
            </div>
          )}
        </FlexRowWrap>
      )}
    </>
  );
};
