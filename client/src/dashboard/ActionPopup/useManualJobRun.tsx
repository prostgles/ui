import { getFunctionOptions } from "@common/functionOptions";
import {
  getJobStatusSelect,
  jobDetailsUnavailable,
  type JobActionRow,
} from "@common/jobAction";
import { Select, type FullOption } from "@components/Select/Select";
import { mdiPlus } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import {
  isObject,
  getCommonFunctionInputFields,
  type ClientServerFunction,
  type JobRecord,
  type Select as ColumnSelect,
} from "prostgles-types";
import React, { useEffect, useState } from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";

export const useManualJobRun = (
  method: ClientServerFunction,
  initialJobId?: string,
) => {
  const { db, tables } = usePrgl();
  const binding =
    method.jobControl?.manualJobIdArgName ? method.jobControl : undefined;
  /* On opening, select the latest visible run. Null explicitly starts a new one. */
  const [selectedId, setSelectedId] = useState<string | null | undefined>(
    () => {
      const id =
        binding &&
        (getFunctionOptions(method)?.defaultArgs?.[
          binding.manualJobIdArgName
        ] as unknown);
      return initialJobId ?? (typeof id === "string" ? id : undefined);
    },
  );
  const table =
    binding && tables.find(({ name }) => name === binding.jobsTableName);
  const statusSelect = getJobStatusSelect(table);
  const handler = table && statusSelect && db[table.name];
  const filter = { job_name: binding?.jobName, target_table: null };
  const select = {
    id: 1,
    created_at: 1,
    ...statusSelect,
  } satisfies ColumnSelect<JobRecord>;
  const { data, error, isLoading } = useSubscribeOrFind(
    handler,
    filter,
    { select, orderBy: { created_at: -1, id: -1 } },
    { skip: !handler?.find },
  );
  const history: ManualRun[] = data ?? [];
  /* A returned ID can be missing from a non-realtime history query. */
  const fetchSelected =
    !!selectedId && !!data && !history.some(({ id }) => id === selectedId);
  const selected = useSubscribeOrFind(
    handler,
    { ...filter, id: selectedId },
    { select, limit: 1 },
    { skip: !fetchSelected },
  );
  const [extraRun]: ManualRun[] = selected.data ?? [];
  /* A configured selection can also be older than the visible history. */
  const runs =
    fetchSelected && extraRun?.id === selectedId ?
      [...history, extraRun].sort(
        (first, second) =>
          new Date(second.created_at).getTime() -
            new Date(first.created_at).getTime() ||
          second.id.localeCompare(first.id),
      )
    : history;
  const [latest] = runs;
  useEffect(() => {
    if (selectedId === undefined && latest) {
      setSelectedId(latest.id);
    }
  }, [selectedId, latest]);
  if (!binding) {
    return;
  }
  const run =
    selectedId === undefined ? latest : (
      runs.find(({ id }) => id === selectedId)
    );
  const jobId = selectedId ?? run?.id;
  const canStart = !!binding.operations.startOrRetry;
  const loadingHistory = handler?.find && isLoading;
  const waitingForRun =
    selectedId !== null &&
    (loadingHistory || (fetchSelected && selected.isLoading));
  const missingSelectedRun = selectedId && !run;
  /* Keep "New run" available while checking a selection that left the history. */
  const showSelector =
    !!latest || (canStart && !!missingSelectedRun && !loadingHistory);
  const emptyMessage =
    waitingForRun ? "Loading job details"
    : !handler?.find || error || missingSelectedRun ? jobDetailsUnavailable
    : undefined;
  return {
    getFixedArgs: (control: ClientServerFunction) => {
      const params = getCommonFunctionInputFields(control.input ?? {}).params;
      const hasParams =
        params &&
        typeof params !== "string" &&
        isObject(params.type) &&
        Object.keys(params.type).length;
      return {
        [binding.manualJobIdArgName]: jobId,
        ...((!hasParams || control.jobControl?.operations.cancel) && {
          params: undefined,
        }),
      };
    },
    run,
    jobId,
    error: error ?? (fetchSelected ? selected.error : undefined),
    emptyMessage,
    disabledInfo:
      waitingForRun || missingSelectedRun ? emptyMessage : undefined,
    selectRun: showSelector && (
      <Select<string | null>
        size="small"
        btnProps={{
          "aria-label": "Job run",
          className: "ws-wrap",
          style: { maxWidth: "42vw" },
        }}
        value={run?.id ?? (missingSelectedRun ? undefined : null)}
        emptyLabel="Run unavailable"
        fullOptions={[
          ...(canStart ?
            [{ key: null, label: "New run", iconPath: mdiPlus }]
          : []),
          ...getRunOptions(runs),
        ]}
        onChange={setSelectedId}
      />
    ),
    onExecuted: (result: unknown) => {
      if (isObject(result) && typeof result.jobId === "string") {
        setSelectedId(result.jobId);
      }
    },
  };
};

type ManualRun = Pick<JobRecord, "id" | "created_at"> & JobActionRow;

const getRunOptions = (runs: ManualRun[]): FullOption[] => {
  const dates = runs.map(({ created_at }) =>
    new Date(created_at).toLocaleString(),
  );
  return runs.map(({ id, status }, index) => {
    const date = dates[index];
    const sameSecond = date === dates[index - 1] || date === dates[index + 1];
    return {
      key: id,
      label:
        index === 0 ? "Latest run"
        : sameSecond ? `#${id.slice(-8)}`
        : date,
      subLabel: index === 0 || sameSecond ? `${date} · ${status}` : status,
    };
  });
};
