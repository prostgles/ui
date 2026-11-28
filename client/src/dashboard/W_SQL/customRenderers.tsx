import React from "react";
import type { AnyObject } from "prostgles-types";
import { isEmpty } from "prostgles-types";
import type { DivProps } from "@components/Flex";

const SHORT_NAMES = [
  ["years", "y"],
  ["months", "mo"],
  ["weeks", "w"],
  ["days", "d"],
  ["hours", "h"],
  ["minutes", "min"],
  ["seconds", "s"],
  ["milliseconds", "ms"],
] as const;

export type PG_Interval = Partial<
  Record<(typeof SHORT_NAMES)[number][0], number>
>;

export const getPGIntervalAsText = (
  v: AnyObject = {},
  shortVersion = false,
  withAgoText?: boolean,
  excludeMillis = false,
) => {
  let isNegative = false;

  const startIndex = SHORT_NAMES.findIndex(
    ([name]) => Number.isFinite(v[name]) && v[name] !== 0,
  );
  // const endIndex = SHORT_NAMES.slice(0).reverse().find(([name]) => Number.isFinite(v[name]) && v[name] !== 0)
  const intervalText =
    SHORT_NAMES.map(([name, shortName], i) => {
      let val = v[name];
      if (
        i >= startIndex &&
        Number.isFinite(val) &&
        (!excludeMillis || name !== "milliseconds")
      ) {
        isNegative = val < 0;
        if (withAgoText) val = Math.abs(val);
        return `${val}${shortVersion ? shortName : " " + name}`;
      }

      return undefined;
    })
      .filter((v) => v)
      .join(" ") || "0 seconds";

  if (withAgoText) {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return `${isNegative ? "In " : ""}${intervalText}${!isNegative ? " ago" : ""}`;
  }

  return intervalText;
};

type StyledIntervalProps = {
  value: PG_Interval;
  mode?: "backups" | "pg_stat" | "full" | "short";
  showAgo: boolean;
} & Pick<DivProps, "style" | "className">;
export const StyledInterval = ({
  value: v,
  mode = "backups",
  showAgo,
  ...divProps
}: StyledIntervalProps) => {
  const colorParts = {
    red: "-red-500",
    yellow: "-yellow-500",
    green: "-green-500",
    gray: "-gray-500",
  };

  const isFuture = Object.values(v).some((value) => value < 0);
  const textParts = getIntervalAsText(
    showAgo ?
      Object.fromEntries(
        Object.entries(v).map(([key, value]) => [key, Math.abs(value)]),
      )
    : v,
  );
  const shortTextParts =
    mode === "full" ? textParts.slice(0)
    : mode === "short" ? textParts.slice(0, 2)
    : textParts.slice(0, 1);
  const shortText = shortTextParts.join(" ");

  const color =
    mode === "full" || mode === "short" ? colorParts.gray
    : mode === "backups" ?
      isEmpty(v) ? colorParts.gray
      : "milliseconds" in v || "seconds" in v ? colorParts.green
      : "minutes" in v ? colorParts.yellow
      : colorParts.red
    : isEmpty(v) ? colorParts.gray
    : "milliseconds" in v || "seconds" in v || "minutes" in v || "hours" in v ?
      colorParts.green
    : "days" in v || "weeks" in v ? colorParts.yellow
    : colorParts.red;

  return (
    <span
      style={divProps.style}
      title={JSON.stringify(v, null, 2)}
      className={`${divProps.className ?? ""} text${color}`}
    >
      {showAgo && isFuture && "in "}
      {shortText}
      {showAgo && !isFuture && " ago"}
    </span>
  );
};

export const getIntervalAsText = (value: PG_Interval | null) => {
  const parts = SHORT_NAMES.flatMap(([unit, shortName]) => {
    const amount = value?.[unit];
    return amount ? [`${amount}${shortName}`] : [];
  });
  return parts.length ? parts : ["0 seconds"];
};
