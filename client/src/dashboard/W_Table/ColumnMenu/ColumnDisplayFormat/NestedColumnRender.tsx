import { FlexRowWrap } from "@components/Flex";
import type { AnyObject } from "prostgles-types";
import React from "react";
import type { DBSchemaTableWithRenderInfo } from "src/dashboard/Dashboard/getTables";
import type { ChartValues } from "../../tableUtils/fetchChartRangeValues";
import { RenderColumn } from "../../RenderColumn/RenderColumn";
import type {
  ColumnConfigNested,
  ColumnConfigWithInfo,
  NestedDisplay,
} from "@common/ColumnConfig/ColumnConfig";
import { getLinkedRecordsFilter } from "./getLinkedRecordsFilter";
import { NestedColumnRenderRecords } from "./NestedColumnRenderRecords";
import { NestedColumnRenderTimechart } from "./NestedColumnRenderTimechart";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { excludeFkeyActions } from "../../tableUtils/excludeFkeyActions";
import { CardColumnValue } from "../../../SmartCard/CardColumnValue";
import { getNestedFallbackColumn } from "./isEmptyColumnValue";
import {
  RenderColumnButton,
  type RelatedRecordsContext,
} from "../../RenderColumn/RenderColumnButton";
import { getColumnDrillDownDisabledInfo } from "./getColumnDrillDownDisabledInfo";

export type NestedTimeChartMeta = {
  fullExtent: [Date, Date];
};
export type NestedColumnRenderProps = {
  column: ColumnConfigNested<ColumnConfigWithInfo>;
  row: AnyObject;
  nestedTimeChartMeta: NestedTimeChartMeta | undefined;
  barchartVals?: ChartValues;
  tables: DBSchemaTableWithRenderInfo[];
  getValues: () => unknown[];
  rootTableName: string;
};

export const NestedColumnRender = ({
  column,
  row: parentRow,
  nestedTimeChartMeta,
  barchartVals,
  tables,
  getValues,
  rootTableName,
}: NestedColumnRenderProps): JSX.Element => {
  const { methods } = usePrgl();
  const { nested } = column;
  const table = tables.find((t) => t.name === nested.path.at(-1)?.table);
  if (!table) return <>Unexpected issue: No nested table</>;
  const rows = (parentRow[column.name] ?? []) as Record<string, unknown>[];
  const display = nested.display ?? { type: "values" };
  const shownColumns = excludeFkeyActions(
    nested.columns,
    table,
    methods,
  ).filter((c) => c.show);
  const rootTable = tables.find((table) => table.name === rootTableName);
  const fallbackValue = column.fallbackColumn && (
    <CardColumnValue column={column.fallbackColumn} row={parentRow} />
  );
  if (fallbackValue && getNestedFallbackColumn(nested, shownColumns, rows)) {
    return fallbackValue;
  }
  if (display.type === "timechart") {
    return (
      <NestedColumnRenderTimechart
        chart={display}
        columnName={column.name}
        row={parentRow}
        nestedTimeChartMeta={nestedTimeChartMeta}
      />
    );
  }

  if (display.type === "drillable-records") {
    return (
      <NestedColumnRenderRecords
        column={column}
        table={table}
        tables={tables}
        rows={rows}
        parentRow={parentRow}
        rootTableName={rootTableName}
        shownColumns={shownColumns}
        barchartVals={barchartVals}
        recordLabel={display.useFallbackAsLabel ? fallbackValue : undefined}
      />
    );
  }

  const getRelatedRecords = (
    row: Record<string, unknown>,
    child: ColumnConfigWithInfo | undefined,
  ) => {
    const filter = getLinkedRecordsFilter({
      column,
      nestedColumn: child,
      nestedRow: row,
      parentRow,
      rootTableName,
      rootTable,
      table,
    });
    return (
      filter && {
        ...filter,
        rootTableName,
        popupTitle:
          child ?
            `${child.label || child.info?.label || child.name}: ${table.label}`
          : column.label || column.name,
      }
    );
  };
  return (
    <LinkedValues
      column={column}
      display={display}
      table={table}
      tables={tables}
      rows={rows}
      shownColumns={shownColumns}
      barchartVals={barchartVals}
      getValues={getValues}
      getRelatedRecords={getRelatedRecords}
    />
  );
};

export const LinkedValues = ({
  column,
  display,
  table,
  tables,
  rows,
  shownColumns,
  barchartVals,
  getValues,
  getRelatedRecords,
}: Pick<NestedColumnRenderProps, "tables" | "barchartVals" | "getValues"> & {
  column: ColumnConfigWithInfo;
  display: Extract<NestedDisplay, { type: "values" }>;
  table: DBSchemaTableWithRenderInfo;
  rows: Record<string, unknown>[];
  shownColumns: ColumnConfigWithInfo[];
  getRelatedRecords: (
    row: Record<string, unknown>,
    child: ColumnConfigWithInfo | undefined,
  ) => RelatedRecordsContext | undefined;
}) => {
  const labels =
    !display.labels || display.labels === "auto" ?
      shownColumns.length === 1 ?
        "none"
      : "above"
    : display.labels;
  const canDrillDown = (child: ColumnConfigWithInfo) =>
    child.display === "drillable-records" &&
    !getColumnDrillDownDisabledInfo(child, "values");
  const groupDrillDown =
    column.display === "drillable-records" &&
    (shownColumns.length > 1 || shownColumns[0]?.nested) &&
    shownColumns.every(
      (child) =>
        !child.computedConfig?.funcDef.isAggregate && canDrillDown(child),
    );
  const render = (
    child: ColumnConfigWithInfo,
    row: Record<string, unknown>,
  ) => {
    return (
      <RenderColumn
        column={child}
        table={table}
        tables={tables}
        row={row}
        barchartVals={barchartVals}
        isNested
        recordLabel={groupDrillDown ? "inline" : undefined}
        getValues={() =>
          getValues().flatMap(
            (rows) =>
              (rows as Record<string, unknown>[] | undefined)?.map(
                (r) => r[child.name],
              ) ?? [],
          )
        }
        relatedRecords={
          !groupDrillDown && canDrillDown(child) ?
            getRelatedRecords(row, child)
          : undefined
        }
      />
    );
  };
  const firstColumn = shownColumns[0];
  if (
    !groupDrillDown &&
    labels === "none" &&
    shownColumns.length === 1 &&
    !table.isFileTable
  ) {
    return (
      <>
        {rows.map((row, index) => (
          <React.Fragment key={index}>
            {render(firstColumn!, row)}
          </React.Fragment>
        ))}
      </>
    );
  }
  const content = rows.map((row, index) => {
    const values = (
      <div key={index} className="flex-row-wrap gap-p5 ws-pre min-w-0">
        {shownColumns.map((child) => (
          <div
            key={child.name}
            className={
              labels === "inline" ?
                "flex-row gap-p25 min-w-0"
              : "flex-col gap-0 min-w-0"
            }
          >
            {labels !== "none" && (
              <span className="text-2 font-12">
                {child.label || child.info?.label || child.name}
              </span>
            )}
            {render(child, row)}
          </div>
        ))}
      </div>
    );
    if (!groupDrillDown) return values;
    return (
      <RenderColumnButton
        key={index}
        column={column}
        row={row}
        table={table}
        tables={tables}
        barchartVals={barchartVals}
        relatedRecords={getRelatedRecords(row, undefined)}
      >
        {values}
      </RenderColumnButton>
    );
  });
  return table.isFileTable ?
      <FlexRowWrap className="max-h-full">{content}</FlexRowWrap>
    : <>{content}</>;
};
