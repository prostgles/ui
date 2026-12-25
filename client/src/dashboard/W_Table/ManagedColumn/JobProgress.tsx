import {
  jobSummaryColumn,
  type JobProgressVariant,
  type JobSummaryFields,
} from "@common/managedTableSchema";
import { CellBarchart } from "@components/ProgressBar";
import type { JobRecord } from "prostgles-types";
import React from "react";
import { JobRunSummary } from "../../ActionPopup/JobRunSummary";

export const JobProgress = ({
  job,
  variant,
}: {
  job: JobSummaryFields & {
    [jobSummaryColumn.name]?: JobRecord[typeof jobSummaryColumn.sourceColumn];
  };
  variant: JobProgressVariant;
}) => {
  if (variant === "summary") {
    const status = job[jobSummaryColumn.name];
    return <JobRunSummary job={{ ...job, status }} />;
  }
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
