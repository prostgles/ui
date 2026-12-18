import Btn from "@components/Btn";
import React from "react";
import { usePrgl } from "src/pages/ProjectConnection/PrglContextProvider";
import type { DBSchemaTableWithRenderInfo } from "../../../Dashboard/getTables";
import { ViewMoreSmartCardList } from "../../../SmartForm/SmartFormField/ViewMoreSmartCardList";
import {
  RenderColumn,
  type RenderColumnProps,
} from "../../RenderColumn/RenderColumn";
import { RenderColumnButton } from "../../RenderColumn/RenderColumnButton";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import type { ColumnConfigNested } from "@common/ColumnConfig/ColumnConfig";
import { getLinkedRecordsFilter } from "./getLinkedRecordsFilter";
import { LinkedRecordSummary } from "./LinkedRecordSummary";
import { FlexRow } from "@components/Flex";
import "./NestedColumnRenderRecords.css";

export const NestedColumnRenderRecords = ({
  column,
  table,
  tables,
  rows,
  parentRow,
  rootTableName,
  shownColumns,
  barchartVals,
  recordLabel,
}: {
  column: ColumnConfigNested<ColumnConfigWithInfo>;
  table: DBSchemaTableWithRenderInfo;
  tables: DBSchemaTableWithRenderInfo[];
  rows: Record<string, unknown>[];
  parentRow: Record<string, unknown>;
  rootTableName: string;
  shownColumns: ColumnConfigWithInfo[];
  barchartVals: RenderColumnProps["barchartVals"];
  recordLabel: React.ReactNode;
}) => {
  const { db, methods, sql } = usePrgl();
  const popupTitle = getLinkedRecordsTitle(column, table);
  const previewLimit = column.nested.limit ?? rows.length;
  const isAggregate = shownColumns.some(
    (column) => column.computedConfig?.funcDef.isAggregate,
  );
  const [singleColumn] =
    !isAggregate && shownColumns.length === 1 ? shownColumns : [];
  const buttonColumn =
    singleColumn ?
      {
        ...singleColumn,
        nested: column.nested,
        style: { ...singleColumn.style, ...column.style },
      }
    : column;
  const rootTable = tables.find((table) => table.name === rootTableName);
  const linkedRecordsFilter = getLinkedRecordsFilter({
    column,
    parentRow,
    nestedRow: undefined,
    rootTableName,
    rootTable,
    table,
  });
  return (
    <div className="NestedColumnRenderRecords flex-row-wrap ai-center gap-p25 min-w-0 max-w-full ox-auto ws-nowrap">
      {rows.slice(0, previewLimit).map((row, index) => {
        const filter = getLinkedRecordsFilter({
          column,
          table,
          nestedRow: row,
          parentRow,
          rootTableName,
          rootTable,
        });
        const renderColumn = (child: ColumnConfigWithInfo) => (
          <RenderColumn
            column={
              child === singleColumn ?
                { ...child, style: buttonColumn.style }
              : child
            }
            row={row}
            table={table}
            tables={tables}
            barchartVals={barchartVals}
            getValues={() => rows.map((row) => row[child.name])}
            isNested
            recordLabel={child === singleColumn ? "button" : "inline"}
          />
        );
        return (
          <RenderColumnButton
            key={index}
            column={buttonColumn}
            row={row}
            table={table}
            tables={tables}
            barchartVals={barchartVals}
            relatedRecords={
              filter && {
                ...filter,
                rootTableName,
                popupTitle,
              }
            }
            defaultToCard={!isAggregate && shownColumns.length > 1}
          >
            {recordLabel ??
              (isAggregate ?
                <FlexRow className="gap-p5 min-w-0">
                  {shownColumns.map((child) => (
                    <React.Fragment key={child.name}>
                      {renderColumn(child)}
                    </React.Fragment>
                  ))}
                </FlexRow>
              : <LinkedRecordSummary
                  row={row}
                  shownNestedColumns={shownColumns}
                  table={table}
                  renderColumn={renderColumn}
                />)}
          </RenderColumnButton>
        );
      })}
      {rows.length > previewLimit &&
        linkedRecordsFilter &&
        db[table.name]?.find && (
          <ViewMoreSmartCardList
            db={db}
            methods={methods}
            sql={sql}
            tables={tables}
            ftable={table}
            getActions={undefined}
            rootTableName={rootTableName}
            searchFilter={linkedRecordsFilter.searchFilter}
            popupTitle={popupTitle}
            renderButton={({ onClick }) => (
              <Btn
                variant="text"
                size="small"
                onClick={onClick}
                data-command="LinkedColumn.ViewAll"
              >
                View all
              </Btn>
            )}
          />
        )}
    </div>
  );
};

export const getLinkedRecordsTitle = (
  column: ColumnConfigWithInfo,
  table: DBSchemaTableWithRenderInfo,
) => {
  const label = column.label || column.info?.label || column.name;
  return label === table.label ? label : `${label}: ${table.label}`;
};
