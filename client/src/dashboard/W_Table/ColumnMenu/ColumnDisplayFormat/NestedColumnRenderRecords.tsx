import Btn from "@components/Btn";
import React from "react";
import { usePrgl } from "src/pages/ProjectConnection/PrglContextProvider";
import type { DBSchemaTableWithRenderInfo } from "../../../Dashboard/getTables";
import { ViewMoreSmartCardList } from "../../../SmartForm/SmartFormField/ViewMoreSmartCardList";
import { RenderColumnButton } from "../../RenderColumn/RenderColumnButton";
import { NESTED_DATA_TYPE } from "../../tableUtils/getColumnsWithInfo";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import type { ColumnConfigNested } from "@common/ColumnConfig/ColumnConfig";
import { getLinkedRecordsFilter } from "./getLinkedRecordsFilter";
import { LinkedRecordSummary } from "./LinkedRecordSummary";
import { FlexRow } from "@components/Flex";
import { RenderValue } from "../../../SmartForm/SmartFormField/RenderValue";

export const NestedColumnRenderRecords = ({
  column,
  table,
  tables,
  rows,
  parentRow,
  rootTableName,
  shownColumns,
  recordLabel,
}: {
  column: ColumnConfigNested;
  table: DBSchemaTableWithRenderInfo;
  tables: DBSchemaTableWithRenderInfo[];
  rows: Record<string, unknown>[];
  parentRow: Record<string, unknown>;
  rootTableName: string;
  shownColumns: ColumnConfigWithInfo[];
  recordLabel: React.ReactNode;
}) => {
  const { db, methods, sql } = usePrgl();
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
    : { ...column, ...NESTED_DATA_TYPE };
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
    <div className="NestedColumnRenderRecords flex-row-wrap gap-p25 min-w-0 max-w-full">
      {rows.slice(0, previewLimit).map((row, index) => {
        const filter = getLinkedRecordsFilter({
          column,
          table,
          nestedRow: row,
          parentRow,
          rootTableName,
          rootTable,
        });
        return (
          <RenderColumnButton
            key={index}
            column={buttonColumn}
            row={row}
            table={table}
            tables={tables}
            barchartVals={undefined}
            relatedRecords={
              filter && {
                ...filter,
                rootTableName,
                popupTitle: column.label || column.name,
              }
            }
            defaultToCard={!isAggregate && shownColumns.length > 1}
          >
            {recordLabel ??
              (isAggregate ?
                <FlexRow className="gap-p5 ai-center">
                  {shownColumns.map((column) => (
                    <RenderValue
                      key={column.name}
                      column={column}
                      value={row[column.name]}
                      style={{ color: "inherit" }}
                    />
                  ))}
                </FlexRow>
              : <LinkedRecordSummary
                  row={row}
                  shownNestedColumns={shownColumns}
                  table={table}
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
            popupTitle={column.label || column.name}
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
