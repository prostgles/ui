import { getFunctionOptions } from "@common/functionOptions";
import { getJobStatusSelect, type JobActionRow } from "@common/jobAction";
import { JSONBSchemaDataLookup } from "@components/JSONBSchema/JSONBSchemaDataLookup";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import {
  isObject,
  getCommonFunctionInputFields,
  type ClientServerFunction,
  type JobRecord,
} from "prostgles-types";
import React, { useEffect, useState } from "react";
import { useSubscribeOrFind } from "../../hooks/useSubscribeOrFind";

export const useManualJobRun = (method: ClientServerFunction) => {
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
      return typeof id === "string" ? id : undefined;
    },
  );
  const table =
    binding && tables.find(({ name }) => name === binding.jobsTableName);
  const handler = table && db[table.name];
  const filter = { job_name: binding?.jobName, target_table: null };
  const { data, error, isLoading } = useSubscribeOrFind(
    handler,
    selectedId ? { ...filter, id: selectedId } : filter,
    {
      select: { id: 1, ...getJobStatusSelect(table) },
      orderBy:
        selectedId ? undefined : (
          [
            { key: "created_at", asc: false },
            { key: "id", asc: false },
          ]
        ),
      limit: 1,
    },
    { skip: !handler?.find || selectedId === null },
  );
  const [found] = (data ?? []) as (Pick<JobRecord, "id"> & JobActionRow)[];
  useEffect(() => {
    if (selectedId === undefined && found) setSelectedId(found.id);
  }, [selectedId, found]);
  if (!binding) return;
  const run =
    selectedId !== null && (!selectedId || found?.id === selectedId) ?
      found
    : undefined;
  const jobId = selectedId ?? run?.id;
  const canStart = !!binding.operations.startOrRetry;
  const waitingForRun = selectedId !== null && handler?.find && isLoading;
  const missingSelectedRun = selectedId && !run;
  const emptyMessage =
    waitingForRun ? "Loading job details"
    : !handler?.find || error || missingSelectedRun ? "Job details unavailable"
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
    error,
    emptyMessage,
    disabledInfo:
      waitingForRun || missingSelectedRun ? emptyMessage : undefined,
    selectRun: table && handler?.find && (
      <JSONBSchemaDataLookup
        db={db}
        tables={tables}
        schema={{
          title: "Job run",
          description:
            canStart ? "Clear the selection to start a new run." : undefined,
          type: "RowLookup",
          table: table.name,
          filter,
          displayColumns: ["created_at"] satisfies (keyof JobRecord)[],
          optional: canStart,
        }}
        subLabelColumns={["id"] satisfies (keyof JobRecord)[]}
        value={jobId ? { id: jobId } : undefined}
        onChange={(value) =>
          setSelectedId(
            isObject(value) && typeof value.id === "string" ? value.id : null,
          )
        }
      />
    ),
    onExecuted: (result: unknown) => {
      if (isObject(result) && typeof result.jobId === "string")
        setSelectedId(result.jobId);
    },
  };
};
