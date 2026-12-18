import { getJobStatusSelect, jobDetailsUnavailable } from "@common/jobAction";
import {
  DEFAULT_JOB_ICON,
  jobQueuedAgoColumn,
  jobTargetColumns,
  jobTitleColumn,
} from "@common/managedTableSchema";
import ErrorComponent from "@components/ErrorComponent";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";
import { SavedAgenticWorkflowsAndContainers } from "../DashboardMenu/SavedAgenticWorkflowsAndContainers";
import { CardPopup, useCardDetails } from "../SmartCard/CardPopup";
import { getSelectForFieldConfigs } from "../SmartCard/getSelectForFieldConfigs";
import { SmartCard } from "../SmartCard/SmartCard";
import { getTableCardFieldConfigs } from "../SmartForm/SmartFormField/getTableCardFieldConfigs";
import {
  jobProgressColumns,
  jobSummaryColumns,
  JobRunSummary,
  type SummaryRow,
} from "./JobRunSummary";
import "./JobActionDetails.css";

type JobActionDetailsProps = {
  anchorRect: React.ComponentProps<typeof CardPopup>["anchorRect"] | undefined;
  title: string;
  subtitle?: React.ReactNode;
  icon: string | undefined;
  selectRun?: React.ReactNode;
  controls?: React.ReactNode;
  renderFallback?: () => React.ReactNode;
  tableName: string;
  jobId: string | undefined;
  emptyMessage?: string;
  workflowKey?: string;
  onClose: VoidFunction;
  children?: React.ReactNode;
};

export const JobActionDetails = ({
  title,
  subtitle,
  icon,
  selectRun,
  controls,
  renderFallback,
  tableName,
  jobId,
  emptyMessage,
  workflowKey,
  anchorRect,
  onClose,
  children,
}: JobActionDetailsProps) => {
  const prgl = usePrgl();
  const table = prgl.tables.find(({ name }) => name === tableName);
  const getExpandedFields = async () => {
    if (!jobId || !table) {
      return [];
    }
    return getTableCardFieldConfigs({
      ...prgl,
      table,
      cardMode: "expanded",
      /* Keep the table's header fields in the body when the action owns the heading. */
      card: {
        headerColumn: undefined,
        avatarColumn: undefined,
        subHeaderColumns: [],
      },
      hideColumns: [
        jobTitleColumn,
        jobQueuedAgoColumn.name,
        jobTargetColumns.key,
        "status" satisfies keyof SummaryRow,
        "warnings" satisfies keyof SummaryRow,
        ...jobProgressColumns,
      ],
      columnConfig: [
        {
          name: "error" satisfies keyof SummaryRow,
          format: { type: "JSON Summary", params: { path: [] } },
        },
      ],
    });
  };

  const { expandedFields, cardMode, footer } = useCardDetails(
    jobId || workflowKey ? getExpandedFields : undefined,
  );
  const statusSelect = getJobStatusSelect(table, jobSummaryColumns);
  const handler = statusSelect && prgl.db[tableName];
  const fields = expandedFields ?? [];
  const select = {
    ...getSelectForFieldConfigs(fields, table?.columns),
    ...statusSelect,
  };
  const { data, error, isLoading } = useSubscribeOrFind(
    handler,
    { id: jobId },
    { select, limit: 1 },
    { skip: !jobId || !handler?.find },
  );
  const [job]: SummaryRow[] = data ?? [];
  const loadingJob = handler?.find && isLoading;
  const message =
    !jobId ? emptyMessage
    : loadingJob ? "Loading job details"
    : jobDetailsUnavailable;
  const details = (
    <section
      aria-label="Job details"
      className="JobActionDetails flex-col min-h-0"
    >
      <SmartCard
        {...prgl}
        tableName={tableName}
        columns={table?.columns ?? []}
        defaultData={job ?? {}}
        fullData={{ rows: data ?? [], index: 0 }}
        fieldConfigs={job ? fields : []}
        cardMode={cardMode}
        showViewEditBtn={false}
        onClose={onClose}
        style={{ width: anchorRect ? "100vw" : "100%", maxWidth: "100%" }}
        heading={{ title, subtitle, icon: icon || DEFAULT_JOB_ICON }}
        getActions={() => selectRun}
        footer={footer}
        footerActions={controls}
        contentClassname="ta-left gap-1"
      >
        {children}
        {job && <JobRunSummary job={job} />}
        {!!job?.warnings?.length && (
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
        {expandedFields && (
          <SavedAgenticWorkflowsAndContainers filter={{ jobId, workflowKey }} />
        )}
        {error ?
          <ErrorComponent error={error} findMsg={true} />
        : !job && message && <div className="text-1">{message}</div>}
        {!job && !loadingJob && renderFallback?.()}
      </SmartCard>
    </section>
  );
  if (!anchorRect) {
    return details;
  }
  return (
    <CardPopup
      data-command="ActionPopup"
      anchorRect={anchorRect}
      onClose={onClose}
      maxWidth={
        expandedFields ? 800
        : selectRun ?
          420
        : 380
      }
    >
      {details}
    </CardPopup>
  );
};
