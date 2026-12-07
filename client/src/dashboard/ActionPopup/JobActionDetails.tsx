import { jobQueuedAgoColumn } from "@common/managedTableSchema";
import { FlexCol } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React from "react";
import {
  SmartCardList,
  type SmartCardListProps,
} from "../SmartCardList/SmartCardList";
import { SavedAgenticWorkflowsAndContainers } from "../DashboardMenu/SavedAgenticWorkflowsAndContainers";

export const JobActionDetails = ({
  tableName,
  jobId,
  emptyMessage,
  workflowName,
}: {
  tableName: string;
  jobId: string | undefined;
  emptyMessage: string | undefined;
  workflowName: string | undefined;
}) => {
  const prgl = usePrgl();
  const jobTableHandler = prgl.db[tableName];
  const jobTable = prgl.tables.find((table) => table.name === tableName);
  const canViewQueueTime = jobTable?.columns.some(
    ({ name, select }) => name === jobQueuedAgoColumn.sourceColumn && select,
  );
  return (
    <section aria-label="Job details" className="min-w-0">
      <FlexCol className="gap-p5">
        {(workflowName || jobId) && (
          <SavedAgenticWorkflowsAndContainers
            key={jobId}
            filter={{ jobId, workflowName }}
          />
        )}
        {!jobId ?
          <InfoRow variant="filled" color="info">
            {emptyMessage ?? "Job has not started"}
          </InfoRow>
        : jobTable && jobTableHandler?.find ?
          <SmartCardList
            {...prgl}
            tableName={tableName}
            filter={{ id: jobId }}
            cardMode="summary"
            {...(canViewQueueTime && jobPopupCard)}
            flat={false}
            realtime={!!jobTableHandler.subscribe}
            showTopBar={false}
            showEdit={false}
            limit={1}
            noDataComponent={<div>Job details unavailable</div>}
            noDataComponentMode="hide-all"
          />
        : <div>Job details unavailable</div>}
      </FlexCol>
    </section>
  );
};

const jobPopupCard = {
  card: { headerColumn: jobQueuedAgoColumn.name },
  hideColumns: [jobQueuedAgoColumn.sourceColumn],
} satisfies Pick<SmartCardListProps, "card" | "hideColumns">;
