import Btn, { type BtnProps } from "@components/Btn";
import type { DetailedFilterBase } from "@common/filterUtils";
import React from "react";
import { _PG_numbers, includes } from "prostgles-types";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import { usePrgl } from "src/pages/ProjectConnection/PrglContextProvider";
import { ViewMoreSmartCardList } from "../../SmartForm/SmartFormField/ViewMoreSmartCardList";
import { LinkedRecordButton } from "../ColumnMenu/ColumnDisplayFormat/LinkedRecordButton";
import type { LinkedRecordsSearchFilter } from "../ColumnMenu/ColumnDisplayFormat/getLinkedRecordsFilter";
import type { RenderColumnProps } from "./RenderColumn";
import {
  getColumnButtonColors,
  getColumnValueStyle,
  StyledCell,
} from "./StyledTableColumn";
import { getColumnFormat } from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";

export type RelatedRecordsContext = {
  searchFilter: LinkedRecordsSearchFilter[];
  rowFilter?: DetailedFilterBase[];
  rootTableName: string;
  popupTitle: string;
};

type Props = Pick<RenderColumnProps, "table" | "tables" | "barchartVals"> & {
  column: ColumnConfig &
    Pick<RenderColumnProps["column"], "udt_name" | "tsDataType">;
  row: Record<string, unknown>;
  children: React.ReactNode;
  defaultToCard?: boolean;
  relatedRecords?: RelatedRecordsContext;
};

export const RenderColumnButton = ({
  column,
  table,
  tables,
  barchartVals,
  row,
  children,
  defaultToCard,
  relatedRecords,
}: Props) => {
  const { db, methods, sql } = usePrgl();
  const targetTable = tables.find((t) => t.name === table.name);
  // Avatars apply their own colors within the circle.
  const colors =
    getColumnFormat(column)?.type === "Avatar" ?
      undefined
    : getColumnValueStyle({ column, table, row, barchartVals });
  const fallback = <StyledCell style={colors} renderedVal={children} />;
  if (!targetTable || !db[table.name]?.find) {
    return fallback;
  }
  const recordVariant = defaultToCard ? "card" : "text";
  const variant =
    column.style?.buttonVariant ??
    (relatedRecords?.rowFilter ? recordVariant
    : column.nested?.display?.type === "drillable-records" ? "faded"
    : "text");
  const buttonProps = {
    variant,
    className: `max-w-full text-ellipsis ${includes(_PG_numbers, column.udt_name) ? "as-end" : "as-start"}`,
    style: {
      padding: "4px 8px",
      borderRadius: variant === "card" ? undefined : "12px",
      minHeight: "unset",
      minWidth: "unset",
      fontSize: "inherit",
      fontWeight:
        column.nested?.display?.type === "drillable-records" ?
          (column.style?.fontWeight ?? "normal")
        : undefined,
      lineHeight: "inherit",
      ...(variant === "text" && !colors?.chipColor && { padding: 0 }),
      ...getColumnButtonColors(colors),
    },
  } satisfies BtnProps;

  if (relatedRecords?.rowFilter) {
    return (
      <LinkedRecordButton
        db={db}
        methods={methods}
        sql={sql}
        tables={tables}
        table={targetTable}
        rowFilter={relatedRecords.rowFilter}
        buttonProps={buttonProps}
      >
        {children}
      </LinkedRecordButton>
    );
  }
  if (!relatedRecords) return fallback;

  return (
    <ViewMoreSmartCardList
      db={db}
      methods={methods}
      sql={sql}
      tables={tables}
      ftable={targetTable}
      getActions={undefined}
      {...relatedRecords}
      renderButton={({ onClick }) => (
        <Btn
          {...buttonProps}
          size="small"
          title={`View related ${targetTable.label}`}
          data-command="LinkedColumn.OpenRecords"
          onClick={onClick}
        >
          {children}
        </Btn>
      )}
    />
  );
};
