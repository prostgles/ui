import { jobTargetColumns } from "@common/managedTableSchema";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { useFetch } from "prostgles-client";
import type { JobRecord } from "prostgles-types";
import React, { useCallback } from "react";
import type { DBSchemaTableWithRenderInfo } from "../../Dashboard/getTables";
import { LinkedValues } from "../ColumnMenu/ColumnDisplayFormat/NestedColumnRender";
import { LinkedRecordButton } from "../ColumnMenu/ColumnDisplayFormat/LinkedRecordButton";
import { getTableRowIdentityColumns } from "../ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import { isEmptyColumnValue } from "../ColumnMenu/ColumnDisplayFormat/isEmptyColumnValue";
import { NESTED_DATA_TYPE } from "../tableUtils/getColumnsWithInfo";
import { fetchJobTarget, getJobTargetDisplay } from "./fetchJobTarget";

type Target = Pick<
  JobRecord,
  (typeof jobTargetColumns)[keyof typeof jobTargetColumns]
>;

export const JobTarget = ({ job }: { job: Partial<Target> }) => {
  const { tables, db, methods } = usePrgl();
  const table = tables.find(({ name }) => name === job[jobTargetColumns.table]);
  const key = job[jobTargetColumns.key];
  const load = useCallback(
    async (targetKey: Target[typeof jobTargetColumns.key]) =>
      table && fetchJobTarget(table, targetKey, { tables, db, methods }),
    [table, tables, db, methods],
  );
  const { data } = useFetch(load, [key], {
    skip: !table || !key || isReferenceDisabled(table),
  });
  if (!key || job[jobTargetColumns.table] === null) {
    return null;
  }
  return table && data ?
      <JobTargetReference table={table} {...data} />
    : formatKey(Object.values(key));
};

export const JobTargetReference = ({
  table,
  row: source,
  display: resolvedDisplay,
}: {
  table: DBSchemaTableWithRenderInfo;
  row: Record<string, unknown>;
  display?: ReturnType<typeof getJobTargetDisplay>;
}) => {
  const prgl = usePrgl();
  const display = resolvedDisplay ?? getJobTargetDisplay(table, prgl.tables);
  const row = { ...source };
  /* The action popup already has the source row, without computed display aliases. */
  for (const { name, format, computedConfig } of display?.columns ?? []) {
    if (format?.type === "Mapped" && computedConfig?.column) {
      row[name] ??= source[computedConfig.column];
    }
  }
  const rowFilter = getTableRowIdentityColumns(table, undefined, row).map(
    ({ name }) => ({ fieldName: name, value: row[name] }),
  );
  if (
    !display ||
    display.columns.every((column) =>
      isEmptyColumnValue(column, row, { ignoreEmptyStrings: true }),
    )
  ) {
    const label = formatKey(rowFilter.map(({ value }) => value));
    if (
      !label ||
      !prgl.db[table.name]?.find ||
      table.referenceDisplay?.display?.type === "values" ||
      isReferenceDisabled(table)
    ) {
      return label;
    }
    return (
      <LinkedRecordButton
        {...prgl}
        table={table}
        rowFilter={rowFilter}
        buttonProps={{ variant: "text" }}
      >
        {label}
      </LinkedRecordButton>
    );
  }
  return (
    <LinkedValues
      column={{
        name: jobTargetColumns.key,
        ...NESTED_DATA_TYPE,
        display: display.drillDown,
      }}
      display={display.values}
      table={table}
      tables={prgl.tables}
      rows={[row]}
      shownColumns={display.columns}
      getValues={() => [[row]]}
      getRelatedRecords={() =>
        rowFilter.length ?
          {
            rowFilter,
            searchFilter: rowFilter,
            rootTableName: table.name,
            popupTitle: table.label,
          }
        : undefined
      }
    />
  );
};

const isReferenceDisabled = (table: DBSchemaTableWithRenderInfo) =>
  table.referenceDisplay?.columns.length === 0;

const formatKey = (values: unknown[]) =>
  values
    .map((value) => (typeof value === "string" ? value : JSON.stringify(value)))
    .join(" · ");
