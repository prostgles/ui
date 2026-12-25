import type { PopupProps } from "@components/Popup/Popup";
import React, { useState } from "react";
import type { SmartCardListProps } from "./SmartCardList";
import {
  getSmartCardListHeading,
  type SmartCardListLabel,
} from "./SmartCardListHeading";

export const useSmartCardListPopup = (
  table: SmartCardListLabel,
  title?: string,
) => {
  const [controlsTarget, setControlsTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [countTarget, setCountTarget] = useState<HTMLOutputElement | null>(
    null,
  );

  return {
    popupProps: {
      ...getSmartCardListHeading({
        table,
        title,
        countRef: setCountTarget,
      }),
      headerRightContent: <div className="min-w-0" ref={setControlsTarget} />,
      contentClassName: "p-0 o-hidden",
    } satisfies PopupProps,
    listProps: {
      showTopBar: { sort: true },
      headerTargets: { controls: controlsTarget, count: countTarget },
    } satisfies Pick<SmartCardListProps, "showTopBar" | "headerTargets">,
  };
};
