import type { DetailedFilterBase } from "@common/filterUtils";
import Btn from "@components/Btn";
import React from "react";
import { useOpenRowPopup } from "@components/Popup/RowPopupProvider";
import type { Prgl } from "src/App";
import { SmartForm } from "../../../SmartForm/SmartForm";
import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";
import { useLocalSettings } from "../../../localSettings";
import { useOpenDetailedCard } from "../../../SmartCard/DetailedCardPopup";
import { SmartCardList } from "../../../SmartCardList/SmartCardList";

type LinkedRecordButtonProps = Pick<
  Prgl,
  "db" | "methods" | "sql" | "tables"
> & {
  children: React.ReactNode;
  buttonProps: Pick<
    React.ComponentProps<typeof Btn>,
    "variant" | "style" | "className"
  >;
  rowFilter: DetailedFilterBase[];
  table: DBSchemaTableWJoins;
};

export const LinkedRecordButton = ({
  children,
  buttonProps,
  db,
  methods,
  rowFilter,
  sql,
  table,
  tables,
}: LinkedRecordButtonProps) => {
  const openDetailedCard = useOpenDetailedCard();
  const openRowPopup = useOpenRowPopup();
  const { openLinkedRecordsAsCards } = useLocalSettings();

  return (
    <Btn
      color="action"
      size="small"
      {...buttonProps}
      className={`fs-1 ${buttonProps.className ?? ""}`}
      title={`Open ${table.label}`}
      data-command="LinkedColumn.OpenRecord"
      onClickPromise={async (event) => {
        event.stopPropagation();
        if (openLinkedRecordsAsCards) {
          return openDetailedCard({
            anchorRect: event.currentTarget.getBoundingClientRect(),
            prgl: { db, methods, sql, tables },
            table,
            rowFilter,
            columnConfig: undefined,
            showEdit: undefined,
            renderDetails: (props) => <SmartCardList {...props} />,
          });
        }
        openRowPopup((onClose) => (
          <SmartForm
            db={db}
            methods={methods}
            sql={sql}
            tables={tables}
            asPopup={true}
            tableName={table.name}
            rowFilter={rowFilter}
            confirmUpdates={true}
            onClose={onClose}
          />
        ));
      }}
    >
      {children}
    </Btn>
  );
};
