import { FlexRow } from "@components/Flex";
import React from "react";
import type { DBSchemaTableWithRenderInfo } from "src/dashboard/Dashboard/getTables";
import { RecordSummary } from "../../../SmartCard/RecordSummary";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";

export const LinkedRecordSummary = ({
  row,
  shownNestedColumns,
  table,
  renderColumn,
}: {
  row: Record<string, unknown>;
  shownNestedColumns: ColumnConfigWithInfo[];
  table: DBSchemaTableWithRenderInfo;
  renderColumn: (column: ColumnConfigWithInfo) => React.ReactNode;
}) => {
  const fallbackColumns = shownNestedColumns.filter(
    (column) => !column.computedConfig && row[column.name] !== undefined,
  );
  const getAvailableColumn = (name: string | undefined) =>
    name ?
      fallbackColumns.find(
        (column) => (column.nested?.fallbackColumn ?? column.name) === name,
      )
    : undefined;
  const avatarColumn = getAvailableColumn(table.card?.avatarColumn);
  const headerColumn =
    getAvailableColumn(table.card?.headerColumn) ?? fallbackColumns[0];
  const subHeaderNames = table.card?.subHeaderColumns ?? [
    table.card?.subHeaderColumn,
  ];
  const preferredSubHeaderColumns = subHeaderNames.flatMap((name) => {
    const column = getAvailableColumn(name);
    return column && column !== headerColumn ? [column] : [];
  });
  const subHeaderColumns =
    table.card?.subHeaderColumns || preferredSubHeaderColumns.length ?
      preferredSubHeaderColumns
    : fallbackColumns
        .filter((column) => column.name !== headerColumn?.name)
        .slice(0, 1);
  const remainingColumns = shownNestedColumns.filter(
    (column) =>
      ![avatarColumn?.name, headerColumn?.name].includes(column.name) &&
      !subHeaderColumns.some((subHeader) => subHeader.name === column.name),
  );

  return (
    <FlexRow className="gap-p5 min-w-0 ta-left">
      <RecordSummary
        row={row}
        table={table}
        avatarColumn={avatarColumn}
        avatarValue={avatarColumn && row[avatarColumn.name]}
        headerColumn={headerColumn}
        subHeaderColumns={subHeaderColumns}
        compact={true}
        renderHeader={(fallback) =>
          headerColumn && headerColumn !== avatarColumn ?
            renderColumn(headerColumn)
          : fallback
        }
        renderSubHeader={(column, fallback) =>
          column === avatarColumn ? fallback : renderColumn(column)
        }
      />
      {remainingColumns.map((column) => (
        <div key={column.name} className="f-1 max-w-fit text-ellipsis">
          {renderColumn(column)}
        </div>
      ))}
    </FlexRow>
  );
};
