import Btn from "@components/Btn";
import { FlexRow } from "@components/Flex";
import Popup from "@components/Popup/Popup";
import { mdiCardTextOutline } from "@mdi/js";
import type { ValidatedColumnInfo } from "prostgles-types";
import React from "react";
import type { PrglCore } from "../../../App";
import type { SmartFormProps } from "../SmartForm";
import type { SmartFormState } from "../useSmartForm";
import { SmartFormPrevNext } from "./SmartFormPrevNext";
import { useSmartFormPrevNext } from "./useSmartFormPrevNext";
import { useSmartFormSubTitle } from "./useSmartFormSubTitle";
import { SMART_FORM_POPUP_MIN_WIDTH } from "../constants";
import { AuditTrailButton } from "../../AuditTrail/AuditTrailButton";
import { useOpenDetailedCard } from "../../SmartCard/DetailedCardPopup";
import { SmartCardList } from "../../SmartCardList/SmartCardList";
import { SmartFormHeader } from "./SmartFormHeader";

type P = Pick<
  SmartFormProps,
  "onPrevOrNext" | "prevNext" | "asPopup" | "db" | "sql" | "tables" | "methods"
> & {
  mode: SmartFormState["mode"];
  displayedColumns: Pick<
    ValidatedColumnInfo,
    "name" | "is_pkey" | "references"
  >[];
  headerText: string;
  fileSubTitle: string | undefined;
  children: React.ReactNode;
  maxWidth: string;
  onClose: () => void;
  table: SmartFormState["table"];
};
export const SmartFormPopupWrapper = ({
  onPrevOrNext,
  prevNext,
  mode,
  displayedColumns,
  headerText,
  fileSubTitle,
  children,
  maxWidth,
  onClose,
  asPopup,
  table,
  db,
  sql,
  tables,
  methods,
}: P) => {
  const openDetailedCard = useOpenDetailedCard();
  const record = "currentRow" in mode ? mode : undefined;
  const rowFilterObj = "rowFilterObj" in mode ? mode.rowFilterObj : undefined;
  const prevNextState = useSmartFormPrevNext({ onPrevOrNext, prevNext });
  const { subTitle } = useSmartFormSubTitle({ displayedColumns, rowFilterObj });

  if (!asPopup) {
    return children;
  }
  const autoFocusFirstIfIsInsert = !rowFilterObj;
  const prgl = { db, sql, tables, methods } satisfies PrglCore;
  return (
    <Popup
      title={<SmartFormHeader table={table} headerText={headerText} />}
      subTitle={fileSubTitle ?? subTitle}
      headerRightContent={
        <FlexRow className="gap-p25">
          {prevNextState && <SmartFormPrevNext {...prevNextState} />}
          <AuditTrailButton
            {...prgl}
            table={table}
            row={record?.currentRow}
            headerText={headerText}
          />
          {record?.currentRow && (
            <Btn
              title="Show card"
              iconPath={mdiCardTextOutline}
              onClickPromise={({ currentTarget }) =>
                openDetailedCard({
                  anchorRect: currentTarget.getBoundingClientRect(),
                  prgl,
                  table,
                  rowFilter: record.rowFilter,
                  columnConfig: undefined,
                  showEdit: false,
                  renderDetails: (props) => <SmartCardList {...props} />,
                })
              }
            />
          )}
        </FlexRow>
      }
      onKeyDown={prevNextState?.onKeyDown}
      autoFocusFirst={autoFocusFirstIfIsInsert ? "content" : undefined}
      contentClassName={maxWidth}
      positioning="right-panel"
      onClose={onClose}
      clickCatchStyle={{ opacity: 0.2 }}
      showFullscreenToggle={{
        getStyle: (fullscreen) =>
          fullscreen ?
            {}
          : { width: `min(${SMART_FORM_POPUP_MIN_WIDTH}px, 100vw)` },
      }}
    >
      {children}
    </Popup>
  );
};
