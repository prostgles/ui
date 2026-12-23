import { DEFAULT_JOB_ICON, jobTargetColumns } from "@common/managedTableSchema";
import Btn from "@components/Btn";
import ErrorComponent from "@components/ErrorComponent";
import { SvgIcon } from "@components/SvgIcon";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { getKeys, type JobRecord } from "prostgles-types";
import React from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";
import { t } from "../../i18n/i18nUtils";
import { getFilterableCols } from "../SmartFilter/SmartSearch/SmartSearch";
import { ViewMoreSmartCardList } from "../SmartForm/SmartFormField/ViewMoreSmartCardList";

const runningJobs = { status: "running" } satisfies Pick<JobRecord, "status">;

export const RunningJobsButton = ({ tableName }: { tableName: string }) => {
  const prgl = usePrgl();
  const jobsTable = prgl.tables.find(
    ({ managedTableType }) => managedTableType === "jobs",
  );
  const handler = jobsTable && prgl.db[jobsTable.name];
  const filter = {
    ...runningJobs,
    [jobTargetColumns.table]: tableName,
  } satisfies Partial<JobRecord>;
  const filterableColumnNames = new Set(
    getFilterableCols(jobsTable?.columns ?? []).map(({ name }) => name),
  );
  const canRead =
    handler?.find &&
    getKeys(filter).every((key) => filterableColumnNames.has(key));

  /* Identical subscriptions share one grouped query across table headers. */
  const { data, error } = useSubscribeOrFind(
    handler,
    runningJobs,
    {
      select: {
        target: { $column: [jobTargetColumns.table] },
        count: { $countAll: [] },
      },
      limit: null,
    },
    { skip: !canRead },
  );
  if (!canRead || !jobsTable) {
    return null;
  }
  if (error) {
    return <ErrorComponent error={error} />;
  }
  const group = data?.find(({ target }) => target === tableName);
  if (!group) {
    return null;
  }
  const title = t.W_QuickMenu["Running jobs"];
  return (
    <ViewMoreSmartCardList
      ftable={jobsTable}
      filter={filter}
      realtime={!!handler.subscribe}
      searchFilter={undefined}
      getActions={undefined}
      popupTitle={title}
      renderButton={({ onClick }) => (
        <Btn
          title={title}
          aria-label={title}
          variant="icon"
          color="action"
          size="small"
          iconNode={
            <SvgIcon icon={jobsTable.icon ?? DEFAULT_JOB_ICON} size="button" />
          }
          onClick={onClick}
        >
          {group.count}
        </Btn>
      )}
    />
  );
};
