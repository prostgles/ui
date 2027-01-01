import {
  getSmartGroupFilter,
  type DetailedFilter,
  type DetailedFilterBase,
} from "@common/filterUtils";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRowWrap } from "@components/Flex";
import Loading from "@components/Loader/Loading";
import Popup, { type PopupProps } from "@components/Popup/Popup";
import type { PaginationProps } from "@components/Table/Pagination";
import { Table } from "@components/Table/Table";
import type { TableHandlerClient } from "prostgles-client";
import {
  isEqual,
  type AnyObject,
  type SubscriptionHandler,
} from "prostgles-types";
import React from "react";
import type { PrglCore } from "../App";
import RTComp from "./RTComp";
import { SmartFilterBar } from "./SmartFilterBar/SmartFilterBar";
import { SmartFilterBarSearch } from "./SmartFilterBar/SmartFilterBarSearch";
import { SmartForm } from "./SmartForm/SmartForm";
import { isNumericColumn } from "./W_SQL/getSQLResultTableColumns";
import { getTableSelect } from "./W_Table/tableUtils/getTableSelect";
import { getColumnsWithInfo } from "./W_Table/tableUtils/getColumnsWithInfo";
import type { ColumnSort } from "@common/ColumnConfig/ColumnConfig";
import { onRenderColumn } from "./W_Table/RenderColumn/onRenderColumn";
import {
  getEditColumn,
  type OnClickEditRow,
} from "./W_Table/tableUtils/getEditColumn";
import type { ProstglesColumn } from "./W_Table/W_Table";
import { TableHeaderActions } from "./ActionPopup/TableHeaderActions";

type RowCounts = { totalRows: number; filteredRows: number };

type SmartTableProps = PrglCore &
  Pick<
    PopupProps,
    | "clickCatchStyle"
    | "positioning"
    | "headerIcon"
    | "headerLeftContent"
    | "subTitle"
    | "showFullscreenToggle"
  > & {
    filter?: DetailedFilter[];
    fixedFilter?: AnyObject;
    tableName: string;
    tableCols?: ProstglesColumn[];
    selectedColumns?: string[];
    columnOverrides?: Record<
      string,
      Partial<Pick<ProstglesColumn, "label" | "width" | "onRender">> & {
        filter?: false;
        sortable?: false;
      }
    >;
    onClosePopup?: () => void;
    onClickRow?: (row?: AnyObject) => void;
    titlePrefix?: string;
    showInsert?: boolean;
    allowEdit?: boolean;
    className?: string;
    noDataComponent?: React.ReactNode;
    onFilterChange?: (filter: DetailedFilter[]) => void;
    filterOperand?: "and" | "or";
    realtime?: { throttle?: number };
    filterMode?: "hidden" | "bar" | "header";
  } & (
    | { skipCount?: boolean; title?: React.ReactNode }
    | { skipCount?: false; title: (counts: RowCounts) => React.ReactNode }
  );

type S = {
  error?: unknown;
  rows: AnyObject[];
  sort: ColumnSort[];
  filter: DetailedFilter[];
  editRowFilter?: DetailedFilterBase[];
  loadedData: boolean;
  counts: RowCounts | undefined;
  hasNextPage: boolean | undefined;
  columns?: ProstglesColumn[];
} & Pick<Required<PaginationProps>, "page" | "pageSize">;

export default class SmartTable extends RTComp<SmartTableProps, S> {
  state: S = {
    rows: [],
    filter: this.props.filter ?? [],
    page: 0,
    pageSize: 25,
    counts: undefined,
    hasNextPage: undefined,
    sort:
      this.props.tables.find((table) => table.name === this.props.tableName)
        ?.sort ?? [],
    loadedData: false,
  };

  private subscription?: SubscriptionHandler;
  private subscriptionVersion = 0;
  private requestVersion = 0;

  get columnConfigs() {
    const { tableName, tables, selectedColumns, tableCols } = this.props;
    return getColumnsWithInfo(
      tableName,
      tables,
      (selectedColumns ?? tableCols?.map((column) => column.name))?.map(
        (name) => ({ name, show: true }),
      ),
    );
  }

  get columns(): ProstglesColumn[] {
    if (this.state.columns) return this.state.columns;

    const {
      tableName,
      db,
      tableCols,
      tables,
      allowEdit = true,
      selectedColumns,
    } = this.props;
    const tableHandler = db[tableName] as TableHandlerClient | undefined;
    const visibleColumns =
      selectedColumns ??
      (!tableCols ?
        tables.find((t) => t.name === tableName)?.defaultColumns
      : undefined);
    let _tableCols: (ProstglesColumn & { sourceColumn?: string })[] =
      tableCols ?? [];
    if (!tableCols) {
      const onClickEditRow: OnClickEditRow = (editRowFilter) => {
        this.setState({ editRowFilter });
      };
      const table = tables.find((t) => t.name === tableName);
      if (!table) return [];
      const cols = table.columns;
      const columnConfigs = this.columnConfigs;
      _tableCols = columnConfigs
        .filter((column) => column.show)
        .map((c) => {
          const isNumeric = isNumericColumn(c);
          return {
            key: c.name,
            sortable: !!c.info?.orderBy,
            filter: c.info?.filter ?? false,
            subLabel: c.info?.data_type,
            ...c,
            label: c.label ?? c.info?.label ?? c.name,
            sourceColumn: c.nested?.fallbackColumn,
            /* Align numbers to right for an easier read */
            headerClassname: isNumeric ? " jc-end  " : " ",
            className: isNumeric ? " ta-right " : " ",
            onRender: onRenderColumn({
              column: c,
              table,
              tables,
              barchartVals: undefined,
              getValues: () => {
                return this.state.rows.map((r) => r[c.name]);
              },
            }),
            ...this.props.columnOverrides?.[c.name],
          };
        });

      if (allowEdit && tableHandler) {
        _tableCols.unshift(
          getEditColumn({
            table,
            columnConfig: cols,
            tableHandler: tableHandler,
            onClickRow: onClickEditRow,
          }),
        );
      }
    }

    return _tableCols
      .filter(
        (c) =>
          !visibleColumns ||
          (!selectedColumns && c.computed && c.key === "edit_row") ||
          visibleColumns.includes(c.name) ||
          !!(c.sourceColumn && visibleColumns.includes(c.sourceColumn)),
      )
      .sort((a, b) =>
        visibleColumns ?
          visibleColumns.indexOf(a.sourceColumn ?? a.name) -
          visibleColumns.indexOf(b.sourceColumn ?? b.name)
        : 0,
      );
  }

  onMount() {
    void this.loadTable();
  }

  async onUnmount() {
    this.subscriptionVersion++;
    await this.subscription?.unsubscribe();
  }

  onUpdated(prevProps: SmartTableProps, prevState: S) {
    if (!this.mounted) {
      return;
    }
    const { db, tableName, realtime, filter, fixedFilter, filterOperand } =
      this.props;
    if (
      !isEqual(filter, prevProps.filter) &&
      !isEqual(filter ?? [], this.state.filter)
    ) {
      this.setState({ filter: filter ?? [], page: 0 });
      return;
    }
    const { page, pageSize, sort } = this.state;
    if (
      db !== prevProps.db ||
      tableName !== prevProps.tableName ||
      !isEqual(realtime, prevProps.realtime) ||
      !isEqual(fixedFilter, prevProps.fixedFilter) ||
      filterOperand !== prevProps.filterOperand ||
      (prevState.filter !== this.state.filter &&
        !isEqual(this.getQueryFilter(prevState.filter), this.getQueryFilter()))
    ) {
      void this.loadTable();
    } else if (
      page !== prevState.page ||
      pageSize !== prevState.pageSize ||
      sort !== prevState.sort
    ) {
      void this.getData();
    }
  }

  async loadTable() {
    const { tableName, db, realtime } = this.props;
    const subscribe = realtime && db[tableName]?.subscribe;
    const version = ++this.subscriptionVersion;
    this.requestVersion++;
    try {
      const previous = this.subscription;
      this.subscription = undefined;
      await previous?.unsubscribe();
      const select = subscribe && (await this.getDataSelect());
      if (version !== this.subscriptionVersion) {
        return;
      }
      if (!subscribe || !select) {
        void this.getData();
        return;
      }
      const subscription = await subscribe(
        this.getQueryFilter(),
        { select, limit: 0, throttle: realtime.throttle ?? 100 },
        (_, error) => {
          if (version !== this.subscriptionVersion) {
            return;
          }
          if (error) {
            this.setState({ error, loadedData: true });
            return;
          }
          void this.getData();
        },
      );
      /* A filter change or unmount can overtake subscription registration. */
      if (version !== this.subscriptionVersion) {
        await subscription.unsubscribe();
        return;
      }
      this.subscription = subscription;
    } catch (error) {
      if (version === this.subscriptionVersion) {
        this.setState({ error, loadedData: true });
      }
    }
  }

  onFilterChange = (filter: DetailedFilter[]) => {
    this.props.onFilterChange?.(filter);
    /* Expanding a filter only changes its presentation. */
    const keepPage =
      this.state.page &&
      isEqual(this.getQueryFilter(filter), this.getQueryFilter());
    this.setState({ filter, page: keepPage ? this.state.page : 0 });
  };

  getQueryFilter = (filter = this.state.filter): AnyObject => {
    const queryFilter = getSmartGroupFilter(
      filter,
      undefined,
      this.props.filterOperand,
    );
    return this.props.fixedFilter ?
        { $and: [this.props.fixedFilter, queryFilter] }
      : queryFilter;
  };

  getData = async () => {
    const version = ++this.requestVersion;
    try {
      const { tableName, db } = this.props;
      const { sort, page, pageSize } = this.state;
      const tableHandler = db[tableName] as TableHandlerClient | undefined;
      if (!tableHandler) return;

      const _filter = this.getQueryFilter();
      const counts: RowCounts | undefined =
        this.props.skipCount ?
          undefined
        : {
            totalRows: await tableHandler.count(this.props.fixedFilter),
            filteredRows: await tableHandler.count(_filter),
          };
      const rows = await tableHandler.find(_filter, {
        select: await this.getDataSelect(),
        limit: counts ? pageSize : pageSize + 1,
        orderBy: sort,
        offset: page * pageSize,
      });
      if (version !== this.requestVersion) {
        return;
      }
      this.setState({
        rows: counts ? rows : rows.slice(0, pageSize),
        counts,
        hasNextPage: counts ? undefined : rows.length > pageSize,
        loadedData: true,
        error: undefined,
      });
    } catch (error) {
      if (version === this.requestVersion) {
        this.setState({ error, loadedData: true });
      }
    }
  };

  getDataSelect = async () => {
    const { tableName, tables, methods, db } = this.props;
    const table = tables.find(({ name }) => name === tableName);
    if (!table || !table.columns.length) return "*" as const;

    const { select } = await getTableSelect(
      { table_name: tableName, columns: undefined },
      tables,
      db,
      {},
      true,
      methods,
    );
    // Row editing still needs the selectable source columns.
    table.columns.forEach(({ name, select: selectable }) => {
      if (selectable) select[name] ??= 1;
    });
    return select;
  };

  render() {
    const {
      tableName,
      db,
      tables,
      sql,
      onClickRow,
      onClosePopup,
      className,
      noDataComponent,
      titlePrefix,
      title,
      subTitle,
      clickCatchStyle,
      positioning = "right-panel",
      filterMode = "bar",
      fixedFilter,
    } = this.props;
    const {
      rows,
      filter,
      sort,
      page,
      pageSize,
      counts,
      hasNextPage,
      editRowFilter,
      loadedData,
      error,
    } = this.state;
    const extraFilters = fixedFilter ? [fixedFilter] : undefined;
    const showHeaderSearch = filterMode === "header";
    const filterColumns =
      filterMode === "hidden" ? undefined : (
        this.columnConfigs.filter(
          ({ name }) => this.props.columnOverrides?.[name]?.filter !== false,
        )
      );
    const titleContent =
      typeof title === "function" ?
        counts && title(counts)
      : (title ?? (
          <span className="text-1 pxd-1 py-p5">
            {titlePrefix ?? tableName}
            {counts && (
              <span>
                {" ("}
                {counts.filteredRows.toLocaleString()}
                {counts.filteredRows !== counts.totalRows &&
                  `/${counts.totalRows.toLocaleString()}`}
                )
              </span>
            )}
          </span>
        ));
    const headerSearch = showHeaderSearch && (
      <SmartFilterBarSearch
        db={db}
        tables={tables}
        tableName={tableName}
        columns={filterColumns}
        filter={filter}
        extraFilters={extraFilters}
        onFilterChange={this.onFilterChange}
        style={{ width: "240px", maxWidth: "40vw", margin: "unset" }}
      />
    );

    if (error) {
      return <ErrorComponent error={error} />;
    }

    if (!loadedData) {
      return <Loading />;
    }

    if (noDataComponent && !filter.length && !rows.length) {
      return noDataComponent;
    }

    const tableCols = this.columns.slice(0);

    const content = (
      <FlexCol
        className={
          "SmartTable gap-0 f-1 min-h-0 relative " +
          (onClosePopup ? "" : className)
        }
      >
        {!onClosePopup &&
          (headerSearch ?
            <FlexRowWrap className="gap-p5">
              <div className="f-1 min-w-0">{titleContent}</div>
              {headerSearch}
            </FlexRowWrap>
          : titleContent)}
        <TableHeaderActions
          className="px-1 py-p5"
          methods={this.props.methods}
          tableName={tableName}
        />
        {editRowFilter && (
          <SmartForm
            asPopup={true}
            confirmUpdates={true}
            db={db}
            sql={sql}
            methods={this.props.methods}
            tables={tables}
            tableName={tableName}
            rowFilter={editRowFilter}
            onSuccess={() => {
              void this.getData();
            }}
            onClose={() => {
              this.setState({ editRowFilter: undefined });
            }}
          />
        )}

        {filterMode !== "hidden" && (
          <SmartFilterBar
            className="p-1 bg-color-2 min-h-fit"
            rowCount={counts?.totalRows}
            db={db}
            sql={sql}
            methods={this.props.methods}
            table_name={tableName}
            columns={filterColumns}
            tables={tables}
            filter={filter}
            extraFilters={extraFilters}
            mode={showHeaderSearch ? "filters-only" : undefined}
            onChange={this.onFilterChange}
            onHavingChange={() => {
              console.warn("Having change not implemented");
            }}
            onSortChange={undefined}
            hideSort={true}
            showInsertUpdateDelete={{
              onSuccess: () => this.getData(),
            }}
          />
        )}
        <Table
          rows={rows}
          maxRowsPerPage={pageSize}
          cols={tableCols}
          className={"pb -1 "}
          onRowClick={onClickRow}
          sort={sort}
          onSort={(sort) => this.setState({ sort })}
          onColumnReorder={(newCols) => {
            const nonComputedColumnNames = newCols
              .filter((c) => !(c.computed && c.key === "edit_row"))
              .map((c) => c.name);
            this.setState({
              columns: tableCols
                .slice(0)
                .sort(
                  (a, b) =>
                    nonComputedColumnNames.indexOf(a.name) -
                    nonComputedColumnNames.indexOf(b.name),
                ),
            });
          }}
          pagination={{
            page,
            pageSize,
            totalRows: counts?.filteredRows,
            hasNextPage,
            onPageChange: (page) => this.setState({ page }),
            onPageSizeChange: (pageSize) =>
              this.setState({ page: 0, pageSize }),
          }}
        />
      </FlexCol>
    );

    if (!onClosePopup) {
      return content;
    }

    return (
      <Popup
        headerIcon={this.props.headerIcon}
        title={titleContent}
        subTitle={subTitle}
        headerLeftContent={this.props.headerLeftContent}
        headerRightContent={headerSearch}
        positioning={positioning}
        showFullscreenToggle={this.props.showFullscreenToggle}
        onClose={onClosePopup}
        contentStyle={{
          maxWidth: "calc(100vw - 20px)",
          padding: 0,
        }}
        clickCatchStyle={clickCatchStyle}
        contentClassName={className}
      >
        {content}
      </Popup>
    );
  }
}
