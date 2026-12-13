import { jobSummarySchema, type JobActionRow } from "@common/jobAction";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import { ProgressBar } from "@components/ProgressBar";
import {
  mdiCancel,
  mdiCheckCircleOutline,
  mdiCircleOutline,
  mdiLoading,
} from "@mdi/js";
import {
  isObject,
  validateJSONBObjectAgainstSchema,
  type JobRecord,
} from "prostgles-types";
import React from "react";

export const jobProgressColumns = [
  "progress_message",
  "progress_numeric",
] as const satisfies readonly (keyof JobRecord)[];

export const jobSummaryColumns = [
  ...jobProgressColumns,
  "error",
  "output",
] as const satisfies readonly (keyof JobRecord)[];

export type SummaryRow = JobActionRow &
  Partial<Pick<JobRecord, (typeof jobSummaryColumns)[number]>>;

export const JobRunSummary = ({ job }: { job: SummaryRow }) => {
  const { status, progress_numeric: progress } = job;
  if (status === "failed") {
    return (
      <div role="status" aria-label={status}>
        <ErrorComponent error={job.error || "Job failed"} findMsg withIcon />
      </div>
    );
  }
  const { title, description, icon, color } = getSummary(job);
  const active = status === "running" || status === "pending";
  const showProgress = active && progress && progress.total > 0;
  return (
    <FlexCol
      role="status"
      aria-label={status}
      className="min-w-0 w-full gap-p75"
      style={{ overflowWrap: "anywhere" }}
    >
      <FlexRow className="gap-p5">
        <Icon path={icon} className={color} spin={active && 0.8} sizePx={18}>
          {active ?
            <g fill="currentColor">
              <path d={mdiCircleOutline} opacity={0.2} />
              <path d={icon} />
            </g>
          : undefined}
        </Icon>
        {active ?
          <span className="text-1">{title}</span>
        : <strong>{title}</strong>}
        {showProgress && (
          <strong className="ml-auto JobProgress">
            {Math.round((100 * progress.done) / progress.total)}%
          </strong>
        )}
      </FlexRow>
      {description && <div className="text-1">{description}</div>}
      {showProgress && (
        <ProgressBar
          color="indigo"
          height={6}
          className="gap-0"
          role="progressbar"
          aria-label="Job progress"
          aria-valuenow={progress.done}
          aria-valuemax={progress.total}
          value={progress.done}
          totalValue={progress.total}
        />
      )}
    </FlexCol>
  );
};

const getSummary = (job: SummaryRow) => {
  const {
    status,
    output,
    progress_numeric: progress,
    progress_message: message,
  } = job;
  if (status === "succeeded") {
    const summary =
      (
        isObject(output) &&
        "summary" in output &&
        validateJSONBObjectAgainstSchema(
          jobSummarySchema,
          output.summary,
          "summary",
        )
      ) ?
        output.summary
      : undefined;
    const complete =
      progress && progress.total > 0 && progress.done === progress.total;
    return {
      icon: mdiCheckCircleOutline,
      color: "text-green",
      title: summary?.title || (complete && message) || "Complete",
      description: summary?.description,
    };
  }
  if (status === "cancelled") {
    return { icon: mdiCancel, color: "text-1", title: "Cancelled" };
  }
  return {
    icon: mdiLoading,
    color: "JobProgress",
    title:
      job.cancel_requested ? "Cancelling" : (
        message || (status === "pending" ? "Queued" : "Running")
      ),
  };
};
