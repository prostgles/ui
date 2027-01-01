import Btn from "@components/Btn";
import React from "react";
import type { SmartCardListProps } from "../../../SmartCardList/SmartCardList";
import { getRowFilter } from "../../tableUtils/getRowFilter";
import type { CardViewRowProps } from "./CardViewRow";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import type { Prgl } from "../../../../App";
import { useOpenDetailedCard } from "../../../SmartCard/DetailedCardPopup";
import { CARD_ITEM_CLASS } from "../constants";

export const CardItemTitle = ({
  table,
  tableHandler,
  columnConfig,
  draggedRow,
  row,
  prgl,
  showEdit,
  children,
  renderDetails,
  onClick,
}: Pick<CardViewRowProps, "table" | "tableHandler" | "draggedRow"> & {
  prgl: Pick<Prgl, "db" | "tables" | "methods" | "sql">;
  row: Record<string, unknown>;
  columnConfig: ColumnConfig[] | undefined;
  showEdit: boolean | undefined;
  children: React.ReactNode;
  renderDetails: (props: SmartCardListProps) => React.ReactNode;
  onClick?: VoidFunction;
}) => {
  const openDetailedCard = useOpenDetailedCard();

  return (
    <Btn
      variant="text"
      color="inherit"
      className="ta-left min-w-0"
      style={{
        padding: 0,
        fontSize: "inherit",
        fontWeight: "inherit",
        lineHeight: "inherit",
        whiteSpace: "nowrap",
        maxWidth: "100%",
        minHeight: 0,
        minWidth: 0,
      }}
      onClickPromise={async (event) => {
        event.stopPropagation();
        if (draggedRow) return;
        if (onClick) {
          onClick();
          return;
        }
        const card = event.currentTarget.closest(`.${CARD_ITEM_CLASS}`);
        const anchorRect = (
          card ?? event.currentTarget
        ).getBoundingClientRect();
        const { filter, error } = await getRowFilter(
          row,
          table,
          columnConfig,
          tableHandler,
        );
        if (!filter) throw new Error(error);
        await openDetailedCard({
          anchorRect,
          prgl,
          table,
          columnConfig,
          rowFilter: filter,
          showEdit,
          renderDetails,
        });
      }}
    >
      <span className="text-ellipsis">{children}</span>
    </Btn>
  );
};
