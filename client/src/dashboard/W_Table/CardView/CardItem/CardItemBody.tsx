import { FlexRowWrap } from "@components/Flex";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { _PG_date, type AnyObject } from "prostgles-types";
import React from "react";
import { CardBodyActions } from "../../../SmartCard/CardBodyActions";
import { getCardFieldTitle } from "../../../SmartCard/getSectionedCardColumns";
import { RenderValue } from "../../../SmartForm/SmartFormField/RenderValue";
import type { IndexedRow } from "../CardView";
import { CARD_ITEM_PADDING } from "../constants";
import type { CardViewRowProps } from "./CardViewRow";

export const CardBody = ({
  bodyColumns,
  bodyByColumn,
  cardCellMinWidth,
  cardRows,
  row,
  hideCardFieldNames,
  maxCardRowHeight,
  rowIndex,
  indexedRows,
}: Pick<
  Required<CardViewRowProps["cardOpts"]>,
  "cardCellMinWidth" | "cardRows"
> & {
  bodyColumns: CardViewRowProps["cardFields"]["bodyColumns"];
  bodyByColumn: Map<string, React.ReactNode>;
  row: AnyObject;
  maxCardRowHeight: number | undefined;
  hideCardFieldNames: boolean | undefined;
  cardCellMinWidth: string;
  rowIndex: number;
  indexedRows: IndexedRow[];
}) => {
  const { tables } = usePrgl();
  const displayedColumns = bodyColumns.filter(
    ({ column }) => bodyByColumn.get(column.name) !== null,
  );
  const actionNodes: React.ReactNode[] = [];
  const columnNodeList = displayedColumns.map((displayedColumn, ci) => {
    const { column: c, hideLabel, style } = displayedColumn;
    const isAction = bodyByColumn.has(c.name);
    const value = row[c.name] as unknown;
    const renderedVal = <RenderValue column={c} value={value} />;
    const renderedColumn =
      c.onRender({
        row,
        value,
        renderedVal,
        rowIndex,
        nextRow: indexedRows[rowIndex + 1],
        prevRow: indexedRows[rowIndex - 1],
      }) ?? renderedVal;
    if (c.defaultRenderAs?.fullWidth) {
      return <React.Fragment key={c.name}>{renderedColumn}</React.Fragment>;
    }
    const columnNode = (
      <div
        key={ci}
        data-card-field={c.name}
        title={getCardFieldTitle(c.nested, c.udt_name, tables)}
        className={
          "flex-col gap-p25 min-w-0 max-w-full " +
          (isAction ? "CardAction"
          : cardRows > 1 ? " h-fit w-fit "
          : "")
        }
        style={{
          minWidth: isAction ? undefined : cardCellMinWidth,
          ...style,
        }}
      >
        {!hideCardFieldNames && !hideLabel && !isAction && (
          <div
            className=" text-2 noselect"
            onContextMenu={
              c.onContextMenu &&
              ((e) => c.onContextMenu?.(e, e.currentTarget, c, () => {}))
            }
          >
            {c.label || c.name}
          </div>
        )}
        <div
          className={isAction ? "flex-row-wrap min-w-0 gap-p5" : " o-auto "}
          title={
            (
              typeof value === "string" &&
              (_PG_date.some((v) => v === c.udt_name) ||
                c.tsDataType === "number")
            ) ?
              value
            : ""
          }
          style={{
            lineHeight: 1.33,
            ...(c.getCellStyle?.(row, value, value) || {}),
            maxHeight: isAction ? undefined : `${maxCardRowHeight || 100}px`,
          }}
        >
          {renderedColumn}
        </div>
      </div>
    );
    if (isAction) {
      actionNodes.push(columnNode);
      return null;
    }
    return columnNode;
  });

  return (
    <FlexRowWrap
      className={
        "CardBody jc-start ai-start f-0 min-w-0" +
        (actionNodes.length === displayedColumns.length ?
          " CardBody--actions-only"
        : "")
      }
      style={{
        gap: CARD_ITEM_PADDING,
      }}
    >
      {columnNodeList}
      <CardBodyActions actions={actionNodes} />
    </FlexRowWrap>
  );
};
