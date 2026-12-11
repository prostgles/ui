import {
  getSmartGroupFilter,
  type DetailedFilterBase,
} from "@common/filterUtils";
import Popup from "@components/Popup/Popup";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import Btn from "@components/Btn";
import React, { useMemo, useState } from "react";
import {
  MAX_NESTED_JOIN_DEPTH,
  type ColumnConfig,
} from "@common/ColumnConfig/ColumnConfig";
import type { Prgl } from "../../App";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import type { SmartCardListProps } from "../SmartCardList/SmartCardList";
import type { FieldConfig } from "./SmartCard";
import { getTableCardFieldConfigs } from "../SmartForm/SmartFormField/getTableCardFieldConfigs";
import { getColumnsWithInfo } from "../W_Table/tableUtils/getColumnsWithInfo";
import { getTableCardColumns } from "./getTableCardColumns";
import "./DetailedCardPopup.css";
import { hasCardFieldLists } from "@common/ColumnConfig/cardLayout";

export const DetailedCardPopup = ({
  anchorRect,
  prgl,
  table,
  rowFilter,
  fieldConfigs,
  columnConfig,
  showEdit,
  onClose,
  renderDetails,
}: {
  anchorRect: DOMRectReadOnly;
  prgl: Pick<Prgl, "db" | "tables" | "methods" | "sql">;
  table: DBSchemaTableWJoins;
  rowFilter: DetailedFilterBase[];
  fieldConfigs: FieldConfig[] | undefined;
  columnConfig: ColumnConfig[] | undefined;
  showEdit: boolean | undefined;
  onClose: VoidFunction;
  renderDetails: (props: SmartCardListProps) => React.ReactNode;
}) => {
  const filter = useMemo(() => getSmartGroupFilter(rowFilter), [rowFilter]);
  const [expandedFieldConfigs, setExpandedFieldConfigs] =
    useState<FieldConfig[]>();
  const hasAdditionalFields = useMemo(() => {
    const columns = getColumnsWithInfo(table.name, prgl.tables, columnConfig, {
      maxReferenceDepth: MAX_NESTED_JOIN_DEPTH,
      showAllColumns: true,
    });
    return getTableCardColumns(table, columns, "expanded").hasAdditionalFields;
  }, [table, prgl.tables, columnConfig]);

  return (
    <Popup
      onClose={onClose}
      anchorRect={anchorRect}
      positioning="beneath-left-css"
      clickCatchStyle={{ opacity: 1 }}
      contentClassName="DetailedCardPopup p-0 o-hidden"
      rootStyle={{
        border: 0,
        boxShadow: "none",
        background: "transparent",
        width: "max-content",
        maxWidth:
          hasCardFieldLists(table.card) ? "min(900px, 100vw)" : (
            "min(700px, 100vw)"
          ),
      }}
    >
      {renderDetails({
        ...prgl,
        tableName: table.name,
        filter,
        realtime: !!prgl.db[table.name]?.subscribe,
        fieldConfigs: expandedFieldConfigs ?? fieldConfigs,
        showEdit,
        cardMode: expandedFieldConfigs ? "expanded" : "details",
        getRowFooter:
          hasAdditionalFields ?
            () => (
              <Btn
                className="as-start m-p5"
                onClickPromise={async () => {
                  if (expandedFieldConfigs) {
                    setExpandedFieldConfigs(undefined);
                    return;
                  }
                  setExpandedFieldConfigs(
                    await getTableCardFieldConfigs({
                      ...prgl,
                      table,
                      columnConfig,
                      cardMode: "expanded",
                    }),
                  );
                }}
              >
                {expandedFieldConfigs ?
                  "Hide additional fields"
                : "Show additional fields"}
              </Btn>
            )
          : undefined,
        showTopBar: false,
        className: "o-hidden min-h-0",
        style: { margin: 0, padding: 0 },
        onClose,
      })}
    </Popup>
  );
};

export const useOpenDetailedCard = () => {
  const openRowPopup = useOpenRowPopup();
  return async (
    props: Omit<
      React.ComponentProps<typeof DetailedCardPopup>,
      "fieldConfigs" | "onClose"
    >,
  ) => {
    const fieldConfigs = await getTableCardFieldConfigs({
      ...props.prgl,
      table: props.table,
      columnConfig: props.columnConfig,
      cardMode: "details",
    });
    openRowPopup((onClose) => (
      <DetailedCardPopup
        {...props}
        fieldConfigs={fieldConfigs}
        onClose={onClose}
      />
    ));
  };
};
