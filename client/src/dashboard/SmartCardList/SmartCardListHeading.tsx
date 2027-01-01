import { FlexRow } from "@components/Flex";
import type { PopupProps } from "@components/Popup/Popup";
import { SvgIcon } from "@components/SvgIcon";
import React from "react";
import type { DBSchemaTableWJoins } from "../Dashboard/dashboardUtils";
import type { SmartCardListProps } from "./SmartCardList";
import "./SmartCardListHeading.css";

export type SmartCardListLabel = Pick<DBSchemaTableWJoins, "label" | "icon">;

type HeadingProps = Pick<SmartCardListProps, "title"> & {
  table: SmartCardListLabel;
} & (
    | { totalRows: number | undefined }
    | { countRef: React.Ref<HTMLOutputElement> }
  );

export const SmartCardListHeading = (props: HeadingProps) => {
  const { headerIcon, title, titleSuffix } = getSmartCardListHeading(props);
  return (
    <FlexRow className="min-w-0 gap-p5">
      {headerIcon}
      <h4 className="m-0 min-w-0">{title}</h4>
      {titleSuffix}
    </FlexRow>
  );
};

export const getSmartCardListHeading = (props: HeadingProps) => {
  const title =
    typeof props.title === "string" ? props.title : props.table.label;
  return {
    headerIcon: props.table.icon && (
      <SvgIcon icon={props.table.icon} size={20} className="text-1" />
    ),
    title: (
      <span
        className="font-14 font-medium text-1 text-ellipsis ws-nowrap"
        title={title}
      >
        {title}
      </span>
    ),
    titleSuffix: (
      <output
        ref={"countRef" in props ? props.countRef : undefined}
        aria-label="Record count"
        className="SmartCardListCount f-0 font-12 font-medium text-1 rounded"
      >
        {"totalRows" in props && formatRecordCount(props.totalRows)}
      </output>
    ),
  } satisfies Pick<PopupProps, "headerIcon" | "title" | "titleSuffix">;
};

export const formatRecordCount = (totalRows: number | undefined) =>
  totalRows != null && totalRows >= 0 ? totalRows.toLocaleString() : null;
