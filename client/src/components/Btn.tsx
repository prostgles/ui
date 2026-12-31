import { mdiAlert, mdiCheck } from "@mdi/js";
import { omitKeys, pickKeys } from "prostgles-types";
import React, { useMemo } from "react";
import { NavLink } from "react-router";
import RTComp from "../dashboard/RTComp";
import type { TestSelectors } from "../Testing";
import "./Btn.css";
import { parsedError } from "./ErrorComponent";
import { classOverride } from "./Flex";
import type { IconProps } from "./Icon/Icon";
import { Icon } from "./Icon/Icon";
import { Label, type LabelProps } from "./Label";
import Loading from "./Loader/Loading";
import Popup from "./Popup/Popup";
import { useOnErrorAlert } from "./AlertProvider";

type ClickMessage = (
  | { err: any }
  | { ok: React.ReactNode; replace?: boolean }
  | { loading: 1 | 0; delay?: number }
) & { duration?: number };
type ClickMessageArgs = (msg: ClickMessage, onEnd?: () => void) => void;

type BtnCustomProps = (
  | {
      iconPath?: never;
      iconStyle?: never;
      iconProps?: never;
      iconClassname?: never;
      iconNode?: never;
    }
  | {
      iconPath?: string;
      iconStyle?: React.CSSProperties;
      iconProps?: IconProps;
      iconClassname?: string;
      iconNode?: React.ReactNode;
    }
) & {
  iconPosition?: "left" | "right";
  label?: LabelProps;

  /**
   * If provided then the button is disabled and will display a tooltip with this message
   */
  disabledInfo?: string | false;
  /**
   * no-fade - will not fade out the button when disabled/loading
   */
  disabledVariant?: "no-fade";
  loading?: boolean | "allow-clicking" | "skeleton";
  fadeIn?: boolean;
  _ref?: React.RefObject<HTMLButtonElement>;

  size?: "large" | "default" | "small" | "micro" | "nano";
  variant?:
    | "outline"
    | "select"
    | "filled"
    | "faded"
    | "icon"
    | "inline"
    | "text"
    | "default"
    | "card";
  color?:
    | "danger"
    | "warn"
    | "action"
    | "inherit"
    | "transparent"
    | "white"
    | "green"
    | "indigo"
    | "default";

  "data-id"?: string;
  /**
   * If true then title will be used as children
   */
  titleAsLabel?: boolean;

  /**
   * If provided then will display a confirmation dialog before running any onClick function
   */
  clickConfirmation?: {
    color: "danger" | "action" | "warn";
    message: React.ReactNode;
    buttonText: string;
  };
} & (
    | {
        onClickMessage?: (
          e: React.MouseEvent<HTMLButtonElement, MouseEvent>,
          showMessage: ClickMessageArgs,
        ) => void;
        onClickPromise?: undefined;
        onClickPromiseMode?: undefined;
      }
    | {
        onClickMessage?: undefined;
        onClickPromise?: (
          e: React.MouseEvent<HTMLButtonElement, MouseEvent>,
        ) => Promise<void> | void;
        onClickPromiseMode?: "noTickIcon";
        /**
         * Will display it instead of the error message
         */
        onClickPromiseMessage?: React.ReactNode;
      }
  );
type KeysOfUnion<T> = T extends T ? keyof T : never;

type ExcludedButtonProps =
  | KeysOfUnion<BtnCustomProps>
  | "children"
  | "ref"
  | "onClick"
  | "style"
  | "title";
const CUSTOM_ATTRS: ExcludedButtonProps[] = [
  "iconPath",
  "children",
  "disabledInfo",
  "title",
  "disabledVariant",
  "onClick",
  "loading",
  "color",
  "fadeIn",
  "_ref",
  "ref",
  "style",
  "size",
  "iconProps",
  "iconNode",
  "iconPosition",
  "iconClassname",
  "onClickMessage",
  "onClickPromise",
  "onClickPromiseMessage",
  "onClickPromiseMode",
  //@ts-ignore
  "asNavLink",
  "iconStyle",
  "titleAsLabel",
  "clickConfirmation",
  "label",
];

export type BtnProps<HREF extends string | void = void> = TestSelectors &
  BtnCustomProps & {
    /**
     * If provided then will render as an anchor
     */
    href?: HREF;
    target?: string;
    asNavLink?: boolean;
    download?: boolean;
  } & React.HTMLAttributes<HTMLButtonElement> & {
    value?: string;
    type?: "button" | "submit";
  };

type BtnState = {
  show: boolean;
  isPromisePending: boolean;
  clickMessage?: {
    type: "err" | "ok" | "loading";
    msg: React.ReactNode;
    replace?: boolean;
  };
  showClickConfirmation?: boolean;
};

class Button<HREF extends string | void = void> extends RTComp<
  BtnProps<HREF>,
  BtnState
> {
  state: BtnState = {
    show: true,
    isPromisePending: false,
  };

  timeOut?: NodeJS.Timeout;
  loadingTimeOut?: NodeJS.Timeout;

  latestMsg?: ClickMessage;
  clickMessage: ClickMessageArgs = (msg, onEnd) => {
    if (!this.mounted) return;
    this.latestMsg = msg;
    const hasErr = "err" in msg;
    if (this.loadingTimeOut) clearTimeout(this.loadingTimeOut);
    if (this.timeOut) clearTimeout(this.timeOut);

    if (hasErr) {
      this.setState({
        clickMessage: {
          type: "err",
          msg: parsedError(msg.err, true),
        },
      });
    } else if ("ok" in msg) {
      this.setState({
        clickMessage: {
          type: "ok",
          msg: msg.ok,
          replace: msg.replace,
        },
      });
    } else if ("loading" in msg) {
      if (!msg.loading) {
        this.setState({ clickMessage: undefined }, onEnd);
      } else {
        this.loadingTimeOut = setTimeout(() => {
          /** Check if msg is stale */
          if (
            this.mounted &&
            JSON.stringify(this.latestMsg) === JSON.stringify(msg)
          ) {
            this.setState({
              clickMessage: { type: "loading", msg: "" },
            });
          }
        }, msg.delay ?? 750);
      }

      return;
    }

    this.timeOut = setTimeout(
      () => {
        if (this.mounted) {
          this.setState({ clickMessage: undefined }, onEnd);
        }
      },
      msg.duration ?? (hasErr ? 5000 : 2000),
    );
  };

  setPromise = async (
    promise: ReturnType<Required<BtnProps>["onClickPromise"]>,
  ) => {
    this.setState({ isPromisePending: true });
    const minDuration = 500;
    this.clickMessage({ loading: 1, delay: minDuration });
    try {
      await promise;
      if (!this.mounted) return;
      this.clickMessage({ loading: 0 });
    } catch (err) {
      if (this.props.onClickPromiseMode === "noTickIcon") {
        this.clickMessage({ loading: 0 });
        return;
      }
      this.clickMessage({
        err:
          ("onClickPromiseMessage" in this.props ?
            this.props.onClickPromiseMessage
          : undefined) ?? err,
      });
    } finally {
      this.setState({ isPromisePending: false });
    }
  };

  render() {
    const {
      iconPath,
      iconPosition = "left",
      className = "",
      style = {},
      iconStyle = {},
      disabledInfo,
      disabledVariant,
      title,
      fadeIn,
      variant = iconPath && !this.props.children ? "icon" : "default",
      iconProps,
      iconNode,
      iconClassname = "",
      titleAsLabel,
      label,
      clickConfirmation,
      onClickPromiseMode,
      ...otherProps
    } = this.props;
    const { clickMessage, showClickConfirmation, isPromisePending } =
      this.state;
    let extraStyle: React.CSSProperties = {};

    const color =
      (clickMessage?.type === "err" ? "danger"
      : clickMessage?.type === "ok" ? "action"
      : this.props.color) ?? "default";
    const loading =
      clickMessage?.type === "loading" ? true : (this.props.loading ?? false);
    const showSkeleton = loading === "skeleton";
    const showSpinner = loading && !showSkeleton;
    const children =
      clickMessage?.msg || (titleAsLabel ? title : this.props.children);

    if (clickMessage?.replace) return clickMessage.msg;

    const showDisabledStyle = disabledInfo || loading === true || showSkeleton;
    const isDisabled = showDisabledStyle || isPromisePending;
    let _className = "";
    const { size: sizeFromProps = "small" } = this.props;
    const size =
      sizeFromProps === "default" && window.isLowWidthScreen ?
        "small"
      : sizeFromProps;

    const hasBgClassname = (className + "").includes("bg-");
    const hasIcon = iconPath || iconProps || iconNode;
    _className =
      " f-0 flex-row gap-p5 ai-center  " +
      ("href" in this.props ? " button-css " : "  ") +
      (variant === "outline" ? " b " : "");

    const isInline = variant === "inline";
    if (isInline) {
      extraStyle.padding = 2;
    } else if (children && !hasIcon && !showSpinner) {
      if (variant === "outline") {
        if (!hasBgClassname)
          _className =
            _className.replace("bg-transparent", "") + " bg-color-0 ";
        extraStyle = {
          borderColor: "currentcolor",
        };
      }

      if (size === "micro") {
        extraStyle.padding = "5px";
      }

      if (size === "small") {
        extraStyle.padding = "6px 8px";
      }

      if (size === "default") {
        extraStyle.padding = "12px 14px";
      }
      if (size === "large") {
        extraStyle.padding = "12px";
      }

      if (variant === "text" && style.padding === undefined) {
        extraStyle.paddingLeft = 0;
      }
    } else {
      const padding =
        size === "nano" ? "0px"
        : size === "micro" ? "4px"
        : size === "small" ? "6px"
        : size === "default" ? "8px"
        : "10px";
      const sidePadding = children ? `calc(${padding} * 1.5)` : padding;
      /** Must add right padding to icon and text button */
      extraStyle = {
        padding: `${padding} ${sidePadding}`,
      };
    }

    _className +=
      (showSkeleton ? " skeleton " : "") +
      (fadeIn ? " fade-in " : "") +
      (iconPath && !children ? "  " : "rounded") + // round
      (showDisabledStyle ?
        ` disabled ${disabledVariant ? "no-fade" : ""} `
      : " ");

    const loadingSize = {
      large: 22,
      default: 20,
      small: 14,
      micro: 12,
      nano: 10,
    }[size];
    const loadingMargin = {
      large: 1,
      default: 1,
      small: 0,
      micro: 2,
      nano: 0,
    }[size];
    const childrenContent =
      children === undefined || children === null || children === "" ? null
      : showSpinner ?
        <div
          className="min-w-0 ws-nowrap text-ellipsis f-1 o-hidden flex-row"
          style={{ opacity: 0.5 }}
        >
          {children}
        </div>
      : children;

    const content = (
      <>
        {iconPosition === "right" && childrenContent}

        {!hasIcon || showSpinner ? null : (
          (iconNode ?? (
            <Icon
              path={
                clickMessage?.type === "err" ? mdiAlert
                : (
                  clickMessage?.type === "ok" &&
                  onClickPromiseMode !== "noTickIcon"
                ) ?
                  mdiCheck
                : (iconPath ?? iconProps!.path)
              }
              sizeName={size}
              className={iconClassname + " f-0 "}
              style={iconStyle}
              {...iconProps}
            />
          ))
        )}

        {showSpinner && (
          <Loading
            style={{ margin: `${loadingMargin}px` }}
            sizePx={loadingSize}
            delay={0}
            colorAnimation={false}
          />
        )}

        {iconPosition === "left" && childrenContent}
      </>
    );

    type PropsOf<E> = React.HTMLAttributes<E> & { ref?: React.Ref<E> };

    const needsConfirmation = () => {
      if (clickConfirmation && !showClickConfirmation) {
        this.setState({ showClickConfirmation: true });
        return true;
      }
      return false;
    };
    let onClick = this.props.onClick;
    if (this.props.onClickPromise) {
      const { onClickPromise } = this.props;
      onClick = (e) => {
        if (needsConfirmation()) return;
        void this.setPromise(onClickPromise(e));
      };
    } else if (this.props.onClickMessage) {
      const { onClickMessage } = this.props;
      onClick = (e) => {
        if (needsConfirmation()) return;
        onClickMessage(e, this.clickMessage);
      };
    } else if (this.props.onClick) {
      onClick = (e) => {
        if (needsConfirmation()) return;
        this.props.onClick?.(e);
      };
    }

    if (size === "small" && !isInline) {
      extraStyle.minHeight = "var(--small-control-size)";
      extraStyle.minWidth = "var(--small-control-size)";
    }

    const finalProps: PropsOf<HTMLAnchorElement> | PropsOf<HTMLButtonElement> =
      {
        ...omitKeys(this.props, CUSTOM_ATTRS as any),
        onClick:
          isDisabled ?
            !window.isMobileDevice ?
              undefined
            : () => alert(disabledInfo)
          : onClick,
        title: disabledInfo || title,
        "aria-disabled": isDisabled ? true : undefined,
        "aria-busy": loading ? true : undefined,
        style: {
          ...extraStyle,
          display: isInline ? "inline-flex" : "flex",
          lineHeight: isInline ? 1.3 : "1em",
          width: "fit-content",
          fontSize: getButtonFontSize(size),
          ...style,
        },
        onMouseDown: (e) => e.preventDefault(),
        className: classOverride(
          `${_className} btn btn-${variant} btn-size-${size} btn-color-${color} ws-nowrap w-fit `,
          className,
        ),
        ref: this.props._ref,
        ...pickKeys(otherProps, ["data-id"]),
      };

    const withLabel = (content: React.ReactNode) => {
      if (label) {
        return (
          <div className="flex-col f-0 min-h-fit">
            <Label {...label} />
            {content}
          </div>
        );
      }
      return content;
    };

    if ("href" in this.props && this.props.href) {
      if (this.props.asNavLink) {
        return withLabel(
          <NavLink
            {...(finalProps as PropsOf<HTMLAnchorElement>)}
            onClick={
              !disabledInfo ? undefined : (
                (e) => {
                  e.preventDefault();
                }
              )
            }
            to={this.props.href}
          >
            {content}
          </NavLink>,
        );
      }
      return withLabel(
        <a
          {...(finalProps as PropsOf<HTMLAnchorElement>)}
          target={this.props.target}
          onClick={disabledInfo ? undefined : () => false}
          {...(this.props.download && { download: true })}
        >
          {content}
        </a>,
      );
    }

    return withLabel(
      <>
        <button
          {...finalProps}
          data-color={color}
          disabled={isDisabled ? true : undefined}
        >
          {content}
        </button>
        {clickConfirmation && showClickConfirmation && (
          <Popup
            data-command="Btn.ClickConfirmation"
            onClickClose={false}
            onClose={() => this.setState({ showClickConfirmation: false })}
            footerButtons={[
              {
                label: "Cancel",
                onClickClose: true,
              },
              {
                label: clickConfirmation.buttonText,
                color: clickConfirmation.color,
                "data-command": "Btn.ClickConfirmation.Confirm",
                variant: "filled",
                className: "ml-auto",
                onClick: (e) => {
                  onClick?.(e);
                  this.setState({ showClickConfirmation: false });
                },
              },
            ]}
          >
            {clickConfirmation.message}
          </Popup>
        )}
      </>,
    );
  }
}

const Btn = <HREF extends string | void = void>(allProps: BtnProps<HREF>) => {
  const { onClickPromise, children, ...props } = allProps;
  const { onErrorAlert } = useOnErrorAlert();

  const propsWithOnAlert = useMemo(() => {
    if (!onClickPromise) return props;
    return {
      ...props,
      onClickPromise: async (e) => {
        await onErrorAlert(async () => {
          return onClickPromise(e);
        });
      },
    };
  }, [onClickPromise, onErrorAlert, props]);
  return (
    <Button
      {...(propsWithOnAlert as BtnProps<string>)}
      children={
        children && typeof children === "string" ?
          <span className="text-ellipsis">{children}</span>
        : children
      }
    />
  );
};

export default Btn;

export const getButtonFontSize = (size: BtnCustomProps["size"] = "small") => {
  const buttonSize =
    size === "default" && window.isLowWidthScreen ? "small" : size;
  return {
    large: "16px",
    default: "16px",
    small: "14px",
    micro: "12px",
    nano: "10px",
  }[buttonSize];
};
