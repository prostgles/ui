import {
  DEFAULT_HIDE_SECONDS_AFTER_MINUTE,
  type UserColumnFormat,
} from "@common/columnDisplayFormat.schema";
import { getAgeFromDiff, MINUTE, SECOND } from "@common/utils";
import React, { useEffect, useState } from "react";
import { dateAsYMD_Time } from "../../../Charts";
import {
  INTERVAL_UNIT_LIMITS,
  StyledInterval,
} from "../../../W_SQL/customRenderers";

export const AgeColumn = ({
  date,
  params,
}: {
  date: Date;
  params: Extract<UserColumnFormat, { type: "Age" }>["params"];
}) => {
  const [now, setNow] = useState(Date.now);
  const elapsed = now - date.getTime();
  const { milliseconds: _milliseconds, ...age } = getAgeFromDiff(elapsed);
  const { seconds: _seconds, ...largerUnits } = age;
  const {
    variant = "short",
    hideSecondsAfterMinute = DEFAULT_HIDE_SECONDS_AFTER_MINUTE,
  } = params ?? {};
  const hideSeconds = hideSecondsAfterMinute && Math.abs(elapsed) >= MINUTE;
  const hasRoomForSeconds =
    Object.values(largerUnits).filter(Boolean).length <
    INTERVAL_UNIT_LIMITS[variant];
  const refreshInterval = !hideSeconds && hasRoomForSeconds ? SECOND : MINUTE;

  useEffect(() => {
    /* Refresh on the next unit boundary, even when opened mid-minute. */
    const remainder = Math.abs(elapsed) % refreshInterval;
    const delay = elapsed < 0 ? remainder + 1 : refreshInterval - remainder;
    const timeout = setTimeout(() => setNow(Date.now()), delay);
    return () => clearTimeout(timeout);
  }, [elapsed, refreshInterval]);

  const ageLabel = (
    <StyledInterval
      value={hideSeconds ? largerUnits : age}
      mode={variant}
      showAgo={params?.showAgo ?? false}
    />
  );
  if (!params?.showTimestamp) {
    return ageLabel;
  }

  const isoTimestamp = date.toISOString();
  return (
    <span className="flex-col">
      {ageLabel}
      <time className="text-2" dateTime={isoTimestamp} title={isoTimestamp}>
        {dateAsYMD_Time(date)}
      </time>
    </span>
  );
};
