import React, { useEffect, useLayoutEffect } from "react";
import type { TestSelectors } from "../Testing";
import { setPan, type PanListeners } from "../dashboard/setPan";

type PanProps = TestSelectors &
  PanListeners & {
    /** Setting zIndex AND position absolute allows "clicking" through any popups that obscure this element */
    style?: Omit<React.CSSProperties, "zIndex">;
    className?: string;
    threshold?: number;
    children?: React.ReactNode;
  };

export const Pan = (props: PanProps) => {
  const {
    style,
    className,
    children,
    id,
    onPanStart,
    onPan,
    onDoubleTap,
    threshold,
    onPanEnd,
    onRelease,
    onPress,
  } = props;
  const ref = React.useRef<HTMLDivElement>(null);
  const panListeners = React.useRef<PanListeners>({ onPan });
  //@ts-expect-error zIndex is intentionally omitted from style
  if (style?.zIndex !== undefined) {
    throw new Error(
      "Setting zIndex AND position absolute allows clicking through any popups that obscure this element.",
    );
  }
  useLayoutEffect(() => {
    /* Preserve the active gesture when a render replaces its callbacks. */
    Object.assign(panListeners.current, {
      onPanStart,
      onPan,
      onPanEnd,
      onRelease,
      onPress,
      threshold,
      onDoubleTap,
    } satisfies PanListeners);
  }, [onDoubleTap, onPan, onPanEnd, onPanStart, onPress, onRelease, threshold]);
  useEffect(() => {
    if (!ref.current) return;
    return setPan(ref.current, panListeners.current);
  }, []);

  return (
    <div
      ref={ref}
      id={id}
      data-command={props["data-command"]}
      data-key={props["data-key"]}
      style={style}
      className={className}
    >
      {children}
    </div>
  );
};
