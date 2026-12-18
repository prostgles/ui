import { CellBarchart } from "@components/ProgressBar";
import type { JobRecord } from "prostgles-types";
import React from "react";

export const JobProgress = ({
  job,
}: {
  job: Partial<Pick<JobRecord, "progress_numeric">>;
}) => {
  const progress = job.progress_numeric;
  if (!progress || progress.total <= 0) {
    return null;
  }
  const { done, total } = progress;
  return (
    <CellBarchart
      role="progressbar"
      aria-label="Job progress"
      aria-valuenow={done}
      aria-valuemax={total}
      min={0}
      max={total}
      value={done}
      message={`${done} / ${total}`}
      barColor="var(--indigo)"
      textColor={undefined}
    />
  );
};
