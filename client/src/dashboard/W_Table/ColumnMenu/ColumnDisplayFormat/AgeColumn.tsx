import type { UserColumnFormat } from "@common/columnDisplayFormat.schema";
import { getAge, MINUTE, SECOND } from "@common/utils";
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
  const { milliseconds: _milliseconds, ...age } = getAge(+date, now, true);
  const { seconds: _seconds, ...largerUnits } = age;
  const variant = params?.variant ?? "short";
  /* Refresh every second only when the format has room to display seconds. */
  const hasRoomForSeconds =
    Object.values(largerUnits).filter(Boolean).length <
    INTERVAL_UNIT_LIMITS[variant];
  const refreshInterval = hasRoomForSeconds ? SECOND : MINUTE;

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), refreshInterval);
    return () => clearInterval(interval);
  }, [refreshInterval]);

  const ageLabel = (
    <StyledInterval
      value={age}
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
