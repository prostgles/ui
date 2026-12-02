import type { TableOptions } from "@common/managedTableSchema";
import { FlexCol } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import type { JobRecord } from "prostgles-types";
import React from "react";
import { SmartCardList } from "../SmartCardList/SmartCardList";
import { ActionColumnWorkflows } from "../W_Table/ColumnMenu/ColumnDisplayFormat/ActionColumnWorkflows";

export const JobActionDetails = ({
  tableName,
  jobId,
  emptyMessage,
  onClose,
}: {
  tableName: string;
  jobId: string | undefined;
  emptyMessage: string | undefined;
  onClose: VoidFunction;
}) => {
  const prgl = usePrgl();
  const jobTableHandler = prgl.db[tableName];
  const jobTable = prgl.tables.find((table) => table.name === tableName);
  const canViewQueueTime = jobTable?.columns.some(
    ({ name, select }) => name === jobPopupCard.headerColumn && select,
  );
  return (
    <section aria-label="Job details" className="min-w-0">
      <FlexCol className="gap-p5">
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
            card={canViewQueueTime ? jobPopupCard : undefined}
            flat={false}
            realtime={!!jobTableHandler.subscribe}
            showTopBar={false}
            showEdit={false}
            limit={1}
            noDataComponent={<div>Job details unavailable</div>}
            noDataComponentMode="hide-all"
          />
        : <div>Job details unavailable</div>}
        {jobId && (
          <ActionColumnWorkflows invocationId={jobId} onOpen={onClose} />
        )}
      </FlexCol>
    </section>
  );
};

const jobPopupCard = {
  headerColumn: "created_at" satisfies keyof JobRecord,
} satisfies TableOptions["card"];
