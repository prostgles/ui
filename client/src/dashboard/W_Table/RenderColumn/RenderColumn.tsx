import type { DBSchemaTable } from "prostgles-types";
import React from "react";
import type { DBSchemaTableWithOptions } from "src/dashboard/Dashboard/getTables";
import type { DBSchemaTablesWJoins } from "../../Dashboard/dashboardUtils";
import { CardColumnValue } from "../../SmartCard/CardColumnValue";
import {
  getNumericCellTitle,
  NumericCellValue,
  RenderValue,
} from "../../SmartForm/SmartFormField/RenderValue";
import type { NestedTimeChartMeta } from "../ColumnMenu/ColumnDisplayFormat/NestedColumnRender";
import { NestedColumnRender } from "../ColumnMenu/ColumnDisplayFormat/NestedColumnRender";
import {
  DISPLAY_FORMATS,
  type ColumnFormatRenderer,
} from "../ColumnMenu/ColumnDisplayFormat/columnFormatUtils";
import { getColumnFormat } from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { getColumnDrillDownDisabledInfo } from "../ColumnMenu/ColumnDisplayFormat/getColumnDrillDownDisabledInfo";
import type { MinMaxVals } from "../W_Table";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import { FlexRow } from "@components/Flex";
import { isNumericValue, type NumericValue } from "src/utils/isNumericValue";
import {
  RenderColumnButton,
  type RelatedRecordsContext,
} from "./RenderColumnButton";
import { StyledTableColumn } from "./StyledTableColumn";

export type RenderedColumn = ColumnConfigWithInfo;

export type RenderColumnProps = {
  column: RenderedColumn;
  getValues: () => unknown[];
  table: DBSchemaTable;
  maxCellChars?: number;
  isNested?: boolean;
  /** Labels use inline formats and suppress their own drill-down controls. */
  recordLabel?: "inline" | "button";
  relatedRecords?: RelatedRecordsContext;
  tables: DBSchemaTablesWJoins;
  barchartVals: MinMaxVals | undefined;
};

export const RenderColumn = (
  args: RenderColumnProps & {
    row: Record<string, unknown>;
  },
) => {
  const {
    row,
    column,
    table,
    tables,
    barchartVals,
    getValues,
    maxCellChars,
    recordLabel,
  } = args;
  const value = row[column.name];
  const showDrillDown =
    !recordLabel &&
    !!args.relatedRecords &&
    !getColumnDrillDownDisabledInfo(
      column,
      args.isNested ? "values" : undefined,
    );
  if (column.nested) {
    if (recordLabel) return <CardColumnValue column={column} row={row} />;
    const chartLimits = barchartVals?.get(column.name);
    const nestedTimeChartMeta: NestedTimeChartMeta | undefined =
      chartLimits?.type === "date" ?
        {
          fullExtent: [
            new Date(chartLimits.range.min),
            new Date(chartLimits.range.max),
          ],
        }
      : undefined;
    return (
      <NestedColumnRender
        row={row}
        column={{ ...column, nested: column.nested }}
        tables={tables}
        rootTableName={table.name}
        nestedTimeChartMeta={nestedTimeChartMeta}
        barchartVals={
          chartLimits?.type === "nested" ? chartLimits.children : undefined
        }
        getValues={getValues}
      />
    );
  }

  const fontWeight =
    column.style?.fontWeight ??
    ((
      !recordLabel &&
      !column.computedConfig &&
      (table as DBSchemaTableWithOptions).card?.headerColumn === column.name
    ) ?
      "bold"
    : undefined);
  const renderValue = (barchartTotal?: NumericValue) => (
    <RenderColumnValue
      column={column}
      row={row}
      barchartTotal={barchartTotal}
      showTitle={true}
      maxCellChars={maxCellChars}
      getValues={getValues}
      table={table as DBSchemaTableWithOptions}
      barchartVals={barchartVals}
      fontWeight={fontWeight}
      recordLabel={recordLabel}
    />
  );
  const formatType = getColumnFormat(column)?.type;
  const styleOnButton =
    (showDrillDown ||
      recordLabel === "button" ||
      (!recordLabel && formatType === "JSON Summary")) &&
    (!column.style?.type ||
      ["None", "Fixed", "Conditional", "Scale"].includes(column.style.type));
  const content =
    (
      !column.style?.type ||
      column.style.type === "None" ||
      styleOnButton ||
      formatType === "Avatar"
    ) ?
      renderValue()
    : <StyledTableColumn
        renderValue={renderValue}
        value={value}
        row={row}
        table={table}
        column={column}
        barchartVals={barchartVals}
        isNested={args.isNested}
      />;
  if (!showDrillDown) return content;
  return <RenderColumnButton {...args}>{content}</RenderColumnButton>;
};

type RenderColumnValueProps = {
  table: DBSchemaTableWithOptions;
  barchartVals?: MinMaxVals;
  column: RenderedColumn;
  row: Record<string, unknown>;
  barchartTotal?: NumericValue;
  maxCellChars: number | undefined;
  getValues: () => unknown[];
  showTitle?: boolean;
  fontWeight: React.CSSProperties["fontWeight"];
  recordLabel?: RenderColumnProps["recordLabel"];
  hideIfNullOrEmpty?: boolean;
  showNullAsEmpty?: boolean;
};

export const RenderColumnValue = ({
  table,
  barchartVals,
  column,
  row,
  barchartTotal,
  maxCellChars = 500,
  getValues,
  showTitle = true,
  fontWeight,
  recordLabel,
  hideIfNullOrEmpty,
  showNullAsEmpty = true,
}: RenderColumnValueProps) => {
  const { name } = column;
  const format = getColumnFormat(column);
  const formatRender: ColumnFormatRenderer | undefined =
    format && format.type !== "NONE" ? DISPLAY_FORMATS[format.type] : undefined;

  const value = row[name];
  if (
    hideIfNullOrEmpty &&
    (value === null || value === undefined || value === "")
  ) {
    return null;
  }
  if (showNullAsEmpty && (value === null || value === undefined)) {
    return null;
  }
  const columnLabel = column.label || column.info?.label || name;
  const getNumericTitle = () =>
    showTitle ? getNumericCellTitle(columnLabel, value) : undefined;
  const formattedRatio =
    format && barchartTotal !== undefined ?
      formatRender?.formatRatio?.(value, barchartTotal, format)
    : undefined;
  if (formattedRatio !== undefined) {
    return (
      <span style={{ fontWeight }} title={getNumericTitle()}>
        {formattedRatio}
      </span>
    );
  }
  const renderFormatted = (cellValue: unknown) =>
    format &&
    formatRender?.render(
      cellValue,
      row,
      { column, table, barchartVals },
      format,
      maxCellChars,
    );
  const useFormatRenderer =
    formatRender &&
    (!recordLabel ||
      (!formatRender.isInteractive && !formatRender.renderInline));
  const formattedValue =
    useFormatRenderer ? renderFormatted(value)
    : recordLabel && format ?
      formatRender?.renderInline?.(value, row, { column }, format)
    : undefined;
  const hasFormattedValue = useFormatRenderer || formattedValue !== undefined;
  const renderedValue =
    hasFormattedValue ? formattedValue : (
      <RenderValue
        column={column.info ?? column.computedConfig ?? column}
        columnLabel={columnLabel}
        value={value}
        showTitle={showTitle}
        style={
          (
            column.display === "drillable-records" ||
            recordLabel === "button" ||
            column.style?.type === "Fixed" ||
            column.style?.type === "Conditional"
          ) ?
            { color: "inherit" }
          : undefined
        }
        maxLength={maxCellChars}
        maximumFractionDigits={format?.type === "Currency" ? 2 : undefined}
        getValues={getValues}
      />
    );
  const label =
    barchartTotal === undefined ? renderedValue
    : !formatRender && isNumericValue(value) ?
      <NumericCellValue title={getNumericTitle()} maxLength={maxCellChars}>
        {`${barchartNumberFormat.format(value)} / ${barchartNumberFormat.format(barchartTotal)}`}
      </NumericCellValue>
    : <FlexRow className="gap-p25">
        {renderedValue}
        {" / "}
        {formatRender?.isNumericFormat ?
          renderFormatted(barchartTotal)
        : barchartNumberFormat.format(barchartTotal)}
      </FlexRow>;
  const title =
    formatRender?.isNumericFormat && isNumericValue(value) ?
      getNumericTitle()
    : undefined;
  if (hasFormattedValue && !fontWeight && !title) return label;
  return (
    <div
      title={title}
      className={hasFormattedValue ? "min-w-0" : "text-ellipsis fs-1"}
      style={{ fontWeight }}
    >
      {label}
    </div>
  );
};

const barchartNumberFormat = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 20,
  maximumSignificantDigits: 21,
  roundingPriority: "morePrecision",
});
