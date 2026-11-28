import type { AnyObject } from "prostgles-types";
import React, { useState, type HTMLProps } from "react";
import type { Command } from "../Testing";
import type { PopupProps } from "./Popup/Popup";
import Popup, { POPUP_ZINDEX } from "./Popup/Popup";
import { classOverride } from "./Flex";

type P<State extends AnyObject> = {
  button:
    | React.ReactNode
    | ((
        onClick: NonNullable<HTMLProps<HTMLElement>["onClick"]>,
      ) => React.ReactNode);
  render?: (
    close: () => void,
    state: State,
    setState: (newState: Partial<State>) => void,
  ) => React.ReactNode;
  footer?: (close: VoidFunction) => React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  initialState?: State;

  /**
   * If true then will increase button zIndex when popup is open
   */
  raiseButton?: boolean;
};

export default function <S extends AnyObject>(
  props: P<S> & Partial<Omit<PopupProps, "footer">>,
) {
  const [ref, setRef] = useState<HTMLElement | null>();
  const [refBtn, setRefBtn] = useState<HTMLElement>();
  const {
    render,
    content,
    style = {},
    className = "",
    onClickClose,
    initialState = {},
    footer,
    onClose,
    raiseButton,
    button,
    ...otherProps
  } = props;

  const [state, setState] = useState<S>(initialState as S);

  const open = Boolean(ref);

  const popupClose = () => setRef(null);

  return (
    <>
      <div
        ref={(e) => {
          if (e) {
            setRefBtn(e);
          }
        }}
        style={{
          ...style,
          ...(raiseButton && open && { zIndex: POPUP_ZINDEX + 1 }),
        }}
        className={classOverride(
          `PopupMenu_triggerWrapper h-fit w-fit ${open ? "is-open" : ""} `,
          className,
        )}
        data-command={
          open ? undefined : (
            (props["data-command"] satisfies Command | undefined)
          )
        }
        onClick={(e) => {
          if (refBtn?.contains(e.nativeEvent.target as HTMLElement)) {
            e.stopPropagation();
            setRef(e.nativeEvent.target as HTMLElement);
          } else {
            setRef(null);
          }
        }}
      >
        {typeof button === "function" ?
          button((e) => setRef(e.currentTarget))
        : button}
      </div>
      {ref && (
        <Popup
          positioning="inside"
          {...otherProps}
          onClose={(e) => {
            {
              onClose?.(e);
              setRef(null);
            }
          }}
          onClickClose={onClickClose ?? !render}
          content={
            render ?
              render(popupClose, state, (newState) =>
                setState({ ...state, ...newState }),
              )
            : content || props.children
          }
          footer={footer?.(popupClose)}
          anchorEl={refBtn}
        />
      )}
    </>
  );
}
