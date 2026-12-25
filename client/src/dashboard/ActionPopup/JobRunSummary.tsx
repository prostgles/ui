import { jobSummarySchema } from "@common/jobAction";
import type { JobSummaryFields } from "@common/managedTableSchema";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import { ProgressBar } from "@components/ProgressBar";
import { Stopwatch } from "@components/Stopwatch";
import { mdiAlertOutline, mdiCancel, mdiCheckCircleOutline } from "@mdi/js";
import {
  isObject,
  validateJSONBObjectAgainstSchema,
  type JobRecord,
} from "prostgles-types";
import React from "react";

type SummaryRow = JobSummaryFields & {
  status: JobRecord["status"] | undefined;
};

export const JobRunSummary = ({ job }: { job: SummaryRow }) => {
  if (!job.status) {
    return null;
  }
  return (
    <FlexCol className="JobRunSummary w-full min-w-0 gap-1 ta-left">
      <RunStatus job={job} />
      {!!job.warnings?.length && (
        <ul
          aria-label="Job warnings"
          className="text-warning m-0"
          style={{
            maxHeight: "12em",
            overflow: "auto",
            overflowWrap: "anywhere",
          }}
        >
          {job.warnings.map((message, index) => (
            <li key={index}>{message}</li>
          ))}
        </ul>
      )}
    </FlexCol>
  );
};

const RunStatus = ({ job }: { job: SummaryRow }) => {
  const { status } = job;
  if (status === "failed") {
    return (
      <div role="status" aria-label={status}>
        <ErrorComponent error={job.error || "Job failed"} findMsg withIcon />
      </div>
    );
  }
  const { title, description, icon, color, active, progress } = getSummary(job);
  const percentage =
    progress && Math.round((100 * progress.done) / progress.total);
  return (
    <FlexCol
      role="status"
      aria-label={status}
      className="min-w-0 w-full gap-p75"
      style={{ overflowWrap: "anywhere" }}
    >
      <FlexRow className="gap-p5">
        {icon && <Icon path={icon} className={`${color} f-0`} sizePx={18} />}
        {active ?
          <span className="text-1 skeleton">{title}</span>
        : <strong>{title}</strong>}
        {status === "running" && job.started_at && (
          <div
            role="timer"
            title="Elapsed time"
            className="ml-auto f-0 text-1 text-sm"
          >
            <Stopwatch
              style={{ fontVariantNumeric: "tabular-nums" }}
              startTime={new Date(job.started_at)}
              endTime={undefined}
              showTenths={false}
            />
          </div>
        )}
      </FlexRow>
      {description && <div className="text-1">{description}</div>}
      {active && (
        <FlexRow className="gap-p75">
          <ProgressBar
            color="indigo"
            height={6}
            className="gap-0 f-1"
            role="progressbar"
            aria-label="Job progress"
            aria-valuenow={progress?.done}
            aria-valuemax={progress?.total}
            value={percentage ?? -1}
            totalValue={100}
          />
          {percentage !== undefined && (
            <span className="f-0 text-1 text-sm">{percentage}%</span>
          )}
        </FlexRow>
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
      icon: job.warnings?.length ? mdiAlertOutline : mdiCheckCircleOutline,
      color: job.warnings?.length ? "text-warning" : "text-green",
      title: summary?.title || (complete && message) || "Complete",
      description: summary?.description,
    };
  }
  if (status === "cancelled") {
    return { icon: mdiCancel, color: "text-1", title: "Cancelled" };
  }
  return {
    active: true,
    progress: progress && progress.total > 0 ? progress : undefined,
    title:
      job.cancel_requested ? "Cancelling" : (
        message || (status === "pending" ? "Queued" : "Running")
      ),
  };
};
