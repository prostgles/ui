import React, { useCallback, useEffect, useState } from "react";
import { DEFAULT_SHOW_TENTHS } from "@common/columnDisplayFormat.schema";
import { classOverride } from "./Flex";

type StopwatchTiming = {
  startTime: Date;
  endTime: Date | undefined;
  showTenths?: boolean;
};

export const Stopwatch = ({
  title,
  className,
  style,
  ...timing
}: StopwatchTiming & {
  title?: string;
  className?: string;
  style?: React.CSSProperties;
}) => {
  const { displayTime } = useStopwatch(timing);
  return (
    <div
      title={title}
      className={classOverride("Stopwatch ws-nowrap", className)}
      style={style}
    >
      {displayTime}
    </div>
  );
};

export const useStopwatch = ({
  startTime,
  endTime,
  showTenths = DEFAULT_SHOW_TENTHS,
}: StopwatchTiming) => {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const updateElapsed = () => {
      setElapsed(
        Math.max(0, (endTime?.getTime() ?? Date.now()) - startTime.getTime()),
      );
    };

    updateElapsed();
    if (endTime) {
      return;
    }
    const interval = setInterval(updateElapsed, showTenths ? 100 : 1000);
    return () => clearInterval(interval);
  }, [endTime, startTime, showTenths]);

  const displayTime = getDurationAsStr(elapsed, {
    excludeMs: endTime === undefined,
    showTenths,
  });

  return {
    elapsed,
    displayTime,
  };
};

export const useCountdown = () => {
  const [state, start] = useState<
    { endTime: Date; onFinish: () => void } | undefined
  >(undefined);

  const [elapsed, setElapsed] = useState("");

  useEffect(() => {
    if (!state) {
      return;
    }

    const onElapsedUpdate = () => {
      setElapsed(
        getDurationAsStr(state.endTime.getTime() - Date.now(), {
          excludeMs: true,
        }),
      );
    };
    const interval = setInterval(() => {
      if (Date.now() >= state.endTime.getTime()) {
        state.onFinish();
        clearInterval(interval);
        start(undefined);
        setElapsed("");
      } else {
        onElapsedUpdate();
      }
    }, 1_000);
    return () => clearInterval(interval);
  }, [state]);

  const stop = useCallback(() => {
    start(undefined);
    setElapsed("");
  }, []);
  return {
    start,
    elapsed: state?.endTime ? elapsed : "",
    stop,
  };
};

type DurationOpts = {
  excludeMs?: boolean;
  showTenths?: boolean;
  keepTop?: number;
};
export const getDurationAsStr = (
  elapsedMs: number,
  {
    excludeMs = false,
    showTenths = DEFAULT_SHOW_TENTHS,
    keepTop,
  }: DurationOpts = {},
) => {
  const totalSeconds =
    showTenths ?
      Math.round(elapsedMs / 100) / 10
    : Math.floor(elapsedMs / 1000);
  const years = Math.floor(totalSeconds / 31536000);
  const months = Math.floor(totalSeconds / 2592000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const milliseconds = elapsedMs % 1000;

  const displayTime = [
    years > 0 ? `${years}y` : null,
    months > 0 ? `${months}mo` : null,
    days > 0 ? `${days}d` : null,
    hours > 0 ? `${hours}h` : null,
    hours > 0 || minutes > 0 ? `${minutes}m` : null,
    `${showTenths ? seconds.toFixed(1) : seconds}s`,
    hours || minutes || excludeMs || showTenths ? "" : `${milliseconds}ms`,
  ]
    .filter(Boolean)
    .slice(0, keepTop)
    .join(" ");
  return displayTime;
};
