import { cardDetailsLabel } from "@common/ColumnConfig/cardLayout";
import Btn from "@components/Btn";
import Popup, { type PopupProps } from "@components/Popup/Popup";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import React, { useState } from "react";
import type { FieldConfig } from "./SmartCard";
import "./DetailedCardPopup.css";

export const CardPopup = ({
  anchorRect,
  onClose,
  maxWidth,
  children,
  ...selectors
}: Pick<PopupProps, "data-command"> & {
  anchorRect: Pick<DOMRectReadOnly, "left" | "top">;
  onClose: VoidFunction;
  maxWidth: number;
  children: React.ReactNode;
}) => {
  return (
    <Popup
      {...selectors}
      onClose={onClose}
      positioning="as-is"
      clickCatchStyle={{ opacity: 1 }}
      contentClassName="DetailedCardPopup p-0 o-hidden"
      rootStyle={{
        border: 0,
        boxShadow: "none",
        background: "transparent",
        top: 0,
        left: 0,
        /* Keep the clicked corner until the popup would overflow the viewport. */
        translate: `clamp(0px, ${anchorRect.left}px, 100vw - 100%) clamp(0px, ${anchorRect.top}px, 100vh - 100%)`,
        width: "max-content",
        height: "max-content",
        maxWidth: `min(${maxWidth}px, 100vw)`,
      }}
    >
      {children}
    </Popup>
  );
};

export const useCardDetails = (
  getExpandedFields: (() => Promise<FieldConfig[]>) | undefined,
) => {
  const [expandedFields, setExpandedFields] = useState<FieldConfig[]>();
  const toggle = getExpandedFields && (
    <Btn
      className="as-start"
      iconPath={expandedFields ? mdiChevronUp : mdiChevronDown}
      aria-expanded={!!expandedFields}
      onClickPromise={async () => {
        setExpandedFields(
          expandedFields ? undefined : await getExpandedFields(),
        );
      }}
    >
      {cardDetailsLabel}
    </Btn>
  );

  return {
    expandedFields,
    cardMode: expandedFields ? "expanded" : "details",
    footer: () => toggle,
  } as const;
};
