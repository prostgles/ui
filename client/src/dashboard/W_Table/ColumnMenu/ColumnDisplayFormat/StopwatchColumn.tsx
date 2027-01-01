import { Stopwatch } from "@components/Stopwatch";
import React from "react";

export const StopwatchColumn = ({
  startValue,
  endValue,
  showTenths,
}: {
  startValue: unknown;
  endValue: unknown;
  showTenths: boolean | undefined;
}) => {
  const startTime = getTimestampDate(startValue);
  const endTime = getTimestampDate(endValue);
  if (!startTime || endValue === undefined || (endValue !== null && !endTime))
    return null;

  return (
    <Stopwatch
      startTime={startTime}
      endTime={endTime}
      showTenths={showTenths}
      style={{ fontVariantNumeric: "tabular-nums" }}
    />
  );
};

const getTimestampDate = (value: unknown): Date | undefined => {
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    !(value instanceof Date)
  )
    return;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : undefined;
};
