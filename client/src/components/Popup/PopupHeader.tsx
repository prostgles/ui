import {
  mdiClose,
  mdiFullscreen,
  mdiUnfoldLessHorizontal,
  mdiUnfoldMoreHorizontal,
} from "@mdi/js";
import React from "react";
import Btn from "../Btn";
import { FlexCol, FlexRow } from "../Flex";
import { POPUP_CLASSES, type PopupProps } from "./Popup";
import { t } from "../../i18n/i18nUtils";

type PopupHeaderProps = PopupProps & {
  collapsed: boolean;
  fullScreen: boolean | undefined;
  onToggleFullscreen: VoidFunction;
  toggleContent: VoidFunction;
  rootDiv: HTMLDivElement | undefined;
};
export const PopupHeader = ({
  subTitle,
  title,
  titleSuffix,
  collapsible,
  showFullscreenToggle,
  onToggleFullscreen,
  headerIcon,
  headerLeftContent,
  headerRightContent,
  positioning,
  onClose,
  collapsed,
  fullScreen,
  toggleContent,
  rootDiv,
}: PopupHeaderProps) => {
  const showTitle = !!title;
  if (title && !onClose) {
    console.warn(
      "Popup title will not be shown because onClose is not defined",
    );
  }
  if (!showTitle) return null;
  const titleContent =
    typeof title === "function" ? rootDiv && title(rootDiv) : title;
  const heading = (
    <>
      {collapsible && (
        <Btn
          className="f-0"
          onClick={toggleContent}
          iconPath={
            !collapsed ? mdiUnfoldLessHorizontal : mdiUnfoldMoreHorizontal
          }
          title="Collapse/Expand content"
          variant="icon"
        />
      )}
      {headerIcon}
      <FlexCol
        id="modal-headline"
        className={
          "ai-none jc-none gap-p25 font-20 noselect font-medium text-0 o-hidden ta-left m-0 ws-nowrap " +
          (titleSuffix || headerLeftContent ? "" : "f-1 ") +
          (collapsible ? " pointer " : " ")
        }
        onClick={collapsible ? toggleContent : undefined}
      >
        <h4
          className="m-0 ta-left text-ellipsis"
          style={{
            ...(collapsible ? { paddingLeft: 0 } : {}),
          }}
          title={typeof title === "string" ? title : undefined}
        >
          {titleContent}
        </h4>
        {subTitle && (
          <h6
            title={subTitle}
            className="font-14 font-normal m-0 text-ellipsis text-1"
          >
            {subTitle}
          </h6>
        )}
      </FlexCol>
      {titleSuffix}
    </>
  );
  /* Keep the icon and text together when controls on both sides need two rows. */
  const wrapActions = Boolean(
    (titleSuffix || headerLeftContent) && headerRightContent,
  );
  const layout = wrapActions ? "flex-row-wrap" : "flex-row";
  return (
    <header
      className={`${POPUP_CLASSES.title} pl-1 py-p5 pr-p5 ${layout} ai-center bb b-color gap-1`}
      data-command="Popup.header"
    >
      {wrapActions ?
        <FlexRow className="min-w-0 gap-p5">{heading}</FlexRow>
      : heading}
      {headerLeftContent}
      <FlexRow className="Popup-header-actions min-w-0 gap-p5 ml-auto">
        {headerRightContent}

        {showFullscreenToggle && (
          <Btn
            className="f-0"
            variant="icon"
            iconPath={mdiFullscreen}
            color={fullScreen ? "action" : undefined}
            onClick={onToggleFullscreen}
            title={t.common["Toggle fullscreen"]}
            data-command="Popup.toggleFullscreen"
          />
        )}
        <Btn
          data-command="Popup.close"
          variant="icon"
          data-close-popup={true}
          className="f-0"
          iconPath={mdiClose}
          onClick={onClose}
          title={t.common.Close}
        />
      </FlexRow>
    </header>
  );
};
