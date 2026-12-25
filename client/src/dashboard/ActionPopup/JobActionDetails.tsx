import { getJobStatusSelect, jobDetailsUnavailable } from "@common/jobAction";
import { DEFAULT_JOB_ICON } from "@common/managedTableSchema";
import ErrorComponent from "@components/ErrorComponent";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { useFetch } from "prostgles-client";
import React, { useCallback } from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";
import { SavedAgenticWorkflowsAndContainers } from "../DashboardMenu/SavedAgenticWorkflowsAndContainers";
import { CardPopup, useCardDetails } from "../SmartCard/CardPopup";
import { getSelectForFieldConfigs } from "../SmartCard/getSelectForFieldConfigs";
import { SmartCard } from "../SmartCard/SmartCard";
import { getTableCardFieldConfigs } from "../SmartForm/SmartFormField/getTableCardFieldConfigs";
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
  const getFields = useCallback(
    async (cardMode: "summary" | "expanded") => {
      if (!table) {
        return [];
      }
      return getTableCardFieldConfigs({
        ...prgl,
        table,
        cardMode,
        hideActions: true,
      });
    },
    [prgl, table],
  );
  const summary = useFetch(getFields, ["summary"], { skip: !jobId || !table });
  const { expandedFields, cardMode, footer } = useCardDetails(
    jobId || workflowKey ? () => getFields("expanded") : undefined,
  );
  const fields =
    expandedFields ?? (summary.isLoading || summary.error ? [] : summary.data);
  const handler = getJobStatusSelect(table) ? prgl.db[tableName] : undefined;
  const select = getSelectForFieldConfigs(fields, table?.columns);
  const { data, error, isLoading } = useSubscribeOrFind(
    handler,
    { id: jobId },
    { select, limit: 1 },
    { skip: !jobId || !handler?.find || !fields.length },
  );
  const [job] = data ?? [];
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
        {expandedFields && (
          <SavedAgenticWorkflowsAndContainers filter={{ jobId, workflowKey }} />
        )}
        {error || summary.error ?
          <ErrorComponent error={error ?? summary.error} findMsg={true} />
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
