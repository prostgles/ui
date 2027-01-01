import type { TabItems } from "@components/Tabs";
import Tabs from "@components/Tabs";
import {
  mdiChartBar,
  mdiEye,
  mdiEyeOff,
  mdiEyeRemove,
  mdiFilter,
  mdiFormatColorFill,
  mdiFormatText,
  mdiFunction,
  mdiLinkPlus,
  mdiSort,
  mdiTableColumnPlusAfter,
  mdiTools,
  mdiViewColumnOutline,
} from "@mdi/js";
import React, { useEffect, useMemo, useState } from "react";

import { AlterColumn } from "./AlterColumn/AlterColumn";
import { ColumnStyleMenu } from "./ColumnStyleControls/ColumnStyleMenu";

import type { DetailedFilter, DetailedFilterBase } from "@common/filterUtils";
import Popup from "@components/Popup/Popup";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { useIsMounted } from "prostgles-client";
import {
  _PG_date,
  _PG_numbers,
  includes,
  isEqual,
  pickKeys,
  type TableInfo,
  type ValidatedColumnInfo,
} from "prostgles-types";
import { useReactiveState } from "../../../appUtils";
import type { CommonWindowProps } from "../../Dashboard/Dashboard";
import type { WindowSyncItem } from "../../Dashboard/dashboardUtils";
import { useEffectAsync } from "../../DashboardMenu/DashboardMenuSettings";
import { getAndFixWColumnsConfig } from "../TableMenu/getAndFixWColumnsConfig";
import type { ReactiveState } from "../../../appUtils";
import { getFilterableCols } from "../../SmartFilter/SmartSearch/SmartSearch";
import { getColumnsWithInfoAndWidth } from "../tableUtils/getColumnsWithInfoAndWidth";
import { getColumnsAfterRemoving } from "../tableUtils/getColumnsAfterRemoving";
import { updateWCols } from "../tableUtils/tableUtils";
import { AggregateFunctionOptions } from "./AddComputedColumn/AggregateFunctionOptions";
import { AddComputedColMenu } from "./AddComputedColumn/AddComputedColMenu";
import { QuickAddComputedColumn } from "./AddComputedColumn/QuickAddComputedColumn";
import { ColumnDisplayFormat } from "./ColumnDisplayFormat/ColumnDisplayFormat";
import { getFormatOptions } from "./ColumnDisplayFormat/columnFormatUtils";
import { ColumnQuickStats } from "./ColumnQuickStats/ColumnQuickStats";
import { ColumnSortMenu } from "./ColumnSortMenu";
import { ColumnsMenu } from "./ColumnsMenu";
import { FunctionSelector } from "./FunctionSelector/FunctionSelector";
import { LinkedColumn } from "./LinkedColumn/LinkedColumn";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";

type P = Pick<CommonWindowProps, "suggestions"> & {
  w: WindowSyncItem<"table">;
  columnMenuState: ColumnMenuState;
};

export type ColumnMenuState = ReactiveState<
  { column: string; clientX: number; clientY: number } | undefined
>;

export const ColumnMenu = (props: P) => {
  const prgl = usePrgl();
  const { sql, db, tables } = prgl;
  const [w, setW] = useState<WindowSyncItem<"table">>(props.w);
  const tableName = w.table_name;
  const [activeKey, setActiveKey] = useState<keyof typeof items | undefined>(
    "Sort",
  );
  const { state, setState } = useReactiveState(props.columnMenuState);
  const colName = state?.column;
  const getIsMounted = useIsMounted();

  const columnsWithInfo = useMemo(
    () => getColumnsWithInfoAndWidth(tables, w),
    [tables, w],
  );
  const column = columnsWithInfo.find((column) => column.name === colName);
  const referenceDisplayColumns = columnsWithInfo.filter(
    (column) => column.show && column.defaultConfig?.nested?.fallbackColumn,
  );

  useEffect(() => {
    const wSub = props.w.$cloneSync((data) => {
      if (!getIsMounted()) return;
      setW(data);
    });
    return wSub.$unsync;
  }, [setW, getIsMounted, props.w]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffectAsync(async () => {
    if (!w.columns || !Array.isArray(w.columns)) {
      void updateWCols(w, await getAndFixWColumnsConfig(tables, w));
    } else if (colName) {
      const column = getColumnsWithInfoAndWidth(tables, w).find(
        (c) => c.name === colName,
      );
      if (!column) {
        console.warn(`Column (${colName}) was not found, delete?!`);
      } else {
        // setColumn(column);
      }
    }
  }, [w, colName, tables]);

  const onUpdate = (nc: Partial<ColumnConfig>) => {
    if (!column) return;
    const newCols = w.columns?.map((c) => {
      if (c.name === column.name) {
        return { ...c, ...nc };
      }
      return c;
    });
    void updateWCols(w, newCols);
  };

  if (!column || !state) return null;

  const onClose = () => {
    setState(undefined);
    setActiveKey(undefined);
  };

  const table = tables.find((t) => t.name === w.table_name);
  const validatedColumn = table?.columns.find((c) => c.name === colName);
  const nestedTable = tables.find(
    (table) => table.name === column.nested?.path.at(-1)?.table,
  );
  const nestedFilterColumns = getFilterableCols(nestedTable?.columns ?? []);
  const defaultFilterColumn =
    !column.nested ? validatedColumn : (
      (nestedFilterColumns.find(
        (column) => column.name === nestedTable?.card?.headerColumn,
      ) ??
      column.nested.columns.find(
        (column) =>
          column.show &&
          !column.computedConfig &&
          nestedFilterColumns.some(({ name }) => name === column.name),
      )?.info)
    );
  const hasColumnFilter = w.filter.some((filter) =>
    column.nested ?
      "path" in filter && isEqual(filter.path, column.nested.path)
    : "fieldName" in filter && filter.fieldName === column.name,
  );

  const isAction =
    column.format?.type === "Action" || column.format?.type === "ActionColumns";
  const isComputed = Boolean(
    column.computedConfig ||
    column.nested?.columns.some((c) => c.computedConfig),
  );
  const computedType =
    column.nested ? "nested" : (
      column.computedConfig &&
      (column.computedConfig.isColumn ? "column" : "added")
    );
  const hasSort = w.sort?.some((s) =>
    !column.nested ?
      s.key === column.name
    : column.nested.columns.some((nc) => `${column.name}.${nc.name}`),
  );

  const items = {
    Sort: {
      leftIconPath: mdiSort,
      disabledText:
        !validatedColumn?.orderBy && !column.nested ?
          "Not permitted"
        : undefined,
      style: hasSort ? { color: "var(--active)" } : {},
      content: <ColumnSortMenu column={column} w={w} tables={tables} />,
    },
    Style: {
      leftIconPath: mdiFormatColorFill,
      disabledText:
        column.format?.type === "Media" ? "Cannot style a media format column"
        : column.nested?.display?.type === "timechart" ?
          "Cannot style a time chart column"
        : undefined,
      style:
        (
          (column.nested?.columns ?? [column]).some(
            (c) => c.show && c.style && c.style.type !== "None",
          )
        ) ?
          { color: "var(--active)" }
        : {},
      content: (
        <ColumnStyleMenu
          db={db}
          tableName={tableName}
          tables={tables}
          column={column}
          onUpdate={onUpdate}
        />
      ),
    },
    "Render as": {
      style:
        column.format && column.format.type !== "NONE" ?
          { color: "var(--active)" }
        : {},
      leftIconPath: mdiFormatText,
      hide: !!column.nested,
      disabledText:
        (
          !isAction &&
          getFormatOptions(column.info || column.computedConfig).length <= 1
        ) ?
          "Only text columns can have custom formats at the moment"
        : undefined,
      content: (
        <ColumnDisplayFormat
          db={db}
          column={column}
          tables={tables}
          table={tables.find((t) => t.name === tableName)!}
          onChange={(format) => {
            onUpdate({ format });
          }}
        />
      ),
    },
    Filter: {
      leftIconPath: mdiFilter,
      disabledText:
        !defaultFilterColumn?.filter ? "Not permitted"
        : !column.nested && isComputed ? "Cannot filter a computed column"
        : undefined,
      style: hasColumnFilter ? { color: "var(--active)" } : {},
    },
    "Quick Stats": {
      leftIconPath: mdiChartBar,
      hide: !!column.nested,
      disabledText:
        isComputed ? "Cannot add quick stats on a computed column"
        : (
          validatedColumn?.udt_name.startsWith("geo") ||
          includes(["json", "xml"], validatedColumn?.udt_name)
        ) ?
          `Not supported for ${validatedColumn.udt_name} columns`
        : undefined,
      content: table && w.columns && validatedColumn && (
        <ColumnQuickStats column={validatedColumn} db={db} w={w} />
      ),
    },
    Columns: {
      leftIconPath: mdiViewColumnOutline,
      content: (
        <ColumnsMenu
          w={w}
          db={db}
          sql={sql}
          tables={tables}
          onClose={onClose}
          suggestions={props.suggestions}
          nestedColumnOpts={undefined}
        />
      ),
    },
    "Add Computed Column": {
      hide: !!column.nested || isComputed || isAction,
      disabledText: isComputed ? "Not allowed on computed columns" : undefined,
      leftIconPath: mdiTableColumnPlusAfter,
      content: (
        <AddComputedColMenu
          variant="no-popup"
          nestedColumnOpts={
            column.nested ?
              { type: "existing", config: { ...column, nested: column.nested } }
            : undefined
          }
          onClose={onClose}
          tables={tables}
          w={w}
          db={db}
          selectedColumn={column.name}
          tableHandler={db[tableName]}
        />
      ),
    },
    "Edit Computed Column": {
      hide: !isComputed || !!column.nested,
      leftIconPath: mdiTableColumnPlusAfter,
      style: { color: "var(--active)" },
      content: (
        <QuickAddComputedColumn
          existingColumn={column}
          onAddColumn={(newCol) => {
            void updateWCols(
              w,
              (w.columns ?? []).map((c) => {
                if (c.name === column.name) {
                  return {
                    ...c,
                    ...newCol,
                  };
                }
                return c;
              }),
            );
            onClose();
          }}
          tableName={tableName}
        />
      ),
    },
    "Apply function": {
      style: column.computedConfig ? { color: "var(--active)" } : {},
      leftIconPath: mdiFunction,
      hide:
        !!column.nested ||
        (column.computedConfig && !column.computedConfig.isColumn),
      content: table && w.columns && validatedColumn && (
        // <SummariseColumn
        //   column={column}
        //   columns={w.columns}
        //   onChange={cols => updateWCols(w, cols)}
        //   tableColumns={table.columns}
        // />
        <div className="flex-col gap-1">
          <FunctionSelector
            selectedFunction={column.computedConfig?.funcDef.key}
            column={validatedColumn.name}
            tableColumns={table.columns}
            wColumns={w.columns}
            onSelect={(funcDef) =>
              onUpdate({
                computedConfig: funcDef && {
                  ...pickKeys(validatedColumn, ["tsDataType", "udt_name"]),
                  funcDef,
                  isColumn: column.computedConfig?.isColumn ?? true,
                  column: validatedColumn.name,
                  aggregateOptions:
                    funcDef.isAggregate ?
                      column.computedConfig?.aggregateOptions
                    : undefined,
                },
              })
            }
          />
          {column.computedConfig?.funcDef.isAggregate && (
            <AggregateFunctionOptions
              table={table}
              value={column.computedConfig.aggregateOptions}
              onChange={(aggregateOptions) => {
                if (!column.computedConfig) return;
                onUpdate({
                  computedConfig: {
                    ...column.computedConfig,
                    aggregateOptions,
                  },
                });
              }}
            />
          )}
        </div>
      ),
    },
    "Add Linked Data": {
      style: column.nested ? { color: "var(--active)" } : {},
      leftIconPath: mdiLinkPlus,
      disabledText:
        !table?.joinOptions.length ?
          "No available relationships for this table"
        : undefined,
      label: `${column.nested ? "Edit" : "Add"} Linked Columns`,
      content: (
        <LinkedColumn
          w={w}
          column={
            column.nested ? { ...column, nested: column.nested } : undefined
          }
          onClose={onClose}
        />
      ),
    },
    Alter: {
      leftIconPath: mdiTools,
      disabledText:
        !sql ? "Not enough privileges"
        : computedType === "added" ? "Cannot alter a computed column"
        : undefined,
      hide: isComputed || isAction,
      content: !!table && (
        <AlterColumn
          table={table}
          field={column.name}
          prgl={prgl}
          suggestions={props.suggestions}
          onClose={onClose}
        />
      ),
    },
    Hide: {
      leftIconPath: mdiEyeOff,
      hide: (w.columns?.filter((c) => c.show).length ?? 0) < 2,
    },
    Remove: {
      label:
        column.defaultConfig?.nested?.fallbackColumn ?
          "Remove reference display"
        : isAction ? "Remove action column"
        : "Remove computed column",
      leftIconPath: mdiEyeRemove,
      style: { color: "var(--text-warning)" },
      hide: !isAction && (!computedType || computedType === "column"),
    },
    "Hide Others": {
      leftIconPath: mdiEyeOff,
      hide: (w.columns?.filter((c) => c.show).length ?? 0) < 2,
    },
    "Unhide all": {
      leftIconPath: mdiEye,
      hide: !w.columns?.some((c) => !c.show),
    },
    "Remove all reference displays": {
      leftIconPath: mdiEyeRemove,
      hide: !referenceDisplayColumns.length,
    },
  } as const satisfies TabItems;

  const content = (
    <div className="min-h-0 flex-col">
      <Tabs
        compactMode={window.isMobileDevice ? "hide-inactive" : undefined}
        variant="vertical"
        listClassName="o-auto"
        contentClass={
          " min-w-300 flex-col ml-p25 o-auto " +
          (activeKey === "Alter" ? " o-auto " : " p-1 ")
        }
        activeKey={activeKey}
        items={items}
        menuStyle={{ borderRadius: 0 }}
        onChange={(v) => {
          if (v === "Add Computed Column") {
            // onClose();
          } else if (v === "Filter") {
            if (!defaultFilterColumn) return;
            const filter: DetailedFilterBase = {
              fieldName: defaultFilterColumn.name,
              type: getDefaultFilterType(
                defaultFilterColumn,
                (column.nested ? nestedTable : table)?.uniqueColumnGroups,
              ),
            };
            const newFilter: DetailedFilter =
              column.nested ?
                { type: "$existsJoined", path: column.nested.path, filter }
              : filter;
            void w.$update({ filter: [newFilter, ...w.filter] });
            onClose();
          } else if (v === "Remove") {
            const columns = getColumnsAfterRemoving(w.columns ?? [], column);
            void updateWCols(w, columns);
            onClose();
          } else if (v === "Hide") {
            const columns = (w.columns ?? []).map((cc) => ({
              ...cc,
              show: column.name === cc.name ? false : cc.show,
            }));
            void updateWCols(w, columns);
            onClose();
          } else if (v === "Hide Others") {
            const columns = (w.columns ?? []).map((cc) => ({
              ...cc,
              show: column.name === cc.name,
            }));
            void updateWCols(w, columns);
            onClose();
          } else if (v === "Unhide all") {
            const columns = (w.columns ?? []).map((cc) => ({
              ...cc,
              show: true,
            }));

            void w.$update({ columns });
            onClose();
          } else if (v === "Remove all reference displays") {
            const columns = referenceDisplayColumns.reduce(
              getColumnsAfterRemoving,
              w.columns ?? [],
            );
            void updateWCols(w, columns);
            onClose();
          }

          setActiveKey(v);
        }}
      />
    </div>
  );

  return (
    <Popup
      anchorXY={{ x: state.clientX, y: state.clientY }}
      clickCatchStyle={{ opacity: 0.5 }}
      key="columnMenu"
      rootStyle={{ padding: 0 }}
      contentClassName={"p-0 o-none"}
      showFullscreenToggle={{}}
      title={column.label || column.info?.label || colName}
      positioning="beneath-left"
      onClose={onClose}
      fixedTopLeft={false}
    >
      {content}
    </Popup>
  );
};

const getDefaultFilterType = (
  column: ValidatedColumnInfo,
  uniqueColumnGroups: TableInfo["uniqueColumnGroups"],
): DetailedFilterBase["type"] => {
  if (includes(_PG_date, column.udt_name)) return "$in";
  if (includes(_PG_numbers, column.udt_name)) {
    const isUnique =
      uniqueColumnGroups?.some(
        (group) => group.length === 1 && group[0] === column.name,
      ) ?? column.is_pkey;
    return isUnique ? "=" : "$between";
  }
  return column.is_pkey || column.references?.length ? "=" : "$in";
};
