import {
  getSmartGroupFilter,
  type DetailedFilterBase,
} from "@common/filterUtils";
import { CardPopup, useCardDetails } from "./CardPopup";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import React, { useMemo } from "react";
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
  const hasAdditionalFields = useMemo(() => {
    const columns = getColumnsWithInfo(table.name, prgl.tables, columnConfig, {
      maxReferenceDepth: MAX_NESTED_JOIN_DEPTH,
      showAllColumns: true,
    });
    return getTableCardColumns(table, columns, "expanded").hasAdditionalFields;
  }, [table, prgl.tables, columnConfig]);

  const { expandedFields, cardMode, footer } = useCardDetails(
    hasAdditionalFields ?
      () =>
        getTableCardFieldConfigs({
          ...prgl,
          table,
          columnConfig,
          cardMode: "expanded",
        })
    : undefined,
  );

  return (
    <CardPopup
      anchorRect={anchorRect}
      onClose={onClose}
      maxWidth={hasCardFieldLists(table.card) ? 900 : 700}
    >
      {renderDetails({
        ...prgl,
        tableName: table.name,
        filter,
        realtime: !!prgl.db[table.name]?.subscribe,
        fieldConfigs: expandedFields ?? fieldConfigs,
        showEdit,
        cardMode,
        getRowFooter: footer,
        showTopBar: false,
        className: "o-hidden min-h-0",
        style: { margin: 0, padding: 0 },
        onClose,
      })}
    </CardPopup>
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
