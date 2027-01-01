import type { AlertQueryDefinition } from "@common/alertQuerySchema";
import {
  flattenGroupedFilter,
  getDetailedGroupFilterFromTableFilter,
  getFinalFilterInfo,
} from "@common/filterUtils";
import type { AlertFieldName, AlertSchedule } from "@common/managedTableSchema";
import { FlexCol } from "@components/Flex";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { isObject } from "prostgles-types";
import React from "react";
import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";
import { RenderFilter, type RenderFilterProps } from "../../../RenderFilter";
import { RenderValue } from "../../../SmartForm/SmartFormField/RenderValue";
import { getAlertScheduleSummary } from "./alertSchedule";

type AlertFieldValues = {
  definition: AlertQueryDefinition;
  schedule: Partial<AlertSchedule>;
  channels: string[];
  user_filter: Record<string, unknown>;
};

export type AlertFieldSummaryProps = {
  [Field in AlertFieldName]: {
    field: Field;
    value: AlertFieldValues[Field] | string | null | undefined;
    maxLength?: number;
  };
}[AlertFieldName];

export const AlertFieldSummary = ({
  field,
  value,
  maxLength,
}: AlertFieldSummaryProps) => {
  const { dbs, dbsTables, tables } = usePrgl();
  let summary: AlertFieldSummaryProps["value"] = value;
  let filterSummary: React.ReactNode;
  if (field === "definition") {
    if (value === null) {
      summary = "Configured callback";
    } else if (isObject(value)) {
      const query = isObject(value.query) ? value.query : undefined;
      const title = isObject(value.template) ? value.template.title : undefined;
      const reminder = getReminderSummary(
        query?.reminder,
        tables.find(({ name }) => name === query?.table),
      );
      summary = [query?.table, title, reminder]
        .filter((part) => typeof part === "string" && part)
        .join(" · ");
      if (typeof query?.table === "string") {
        const conditions = getAlertQuerySummary(query);
        if (conditions.text || !reminder) {
          filterSummary = conditions.content;
        }
      }
    }
  } else if (field === "schedule" && isObject(value)) {
    summary = [getAlertScheduleSummary(value.cron ?? ""), value.timezone]
      .filter(Boolean)
      .join(" · ");
  } else if (field === "user_filter" && isObject(value)) {
    try {
      return (
        <AlertFilterSummary
          tableName="users"
          filter={getDetailedGroupFilterFromTableFilter(value)}
          source={{ db: dbs, tables: dbsTables }}
          emptyLabel="All active users"
        />
      );
    } catch {
      summary = "Custom recipient filter";
    }
  }
  const summaryNode = (
    <RenderValue column={undefined} value={summary} maxLength={maxLength} />
  );
  return filterSummary ?
      <FlexCol className="gap-p5 min-w-0">
        {summaryNode}
        {filterSummary}
      </FlexCol>
    : summaryNode;
};

export const getReminderSummary = (
  reminder: AlertQueryDefinition["query"]["reminder"],
  table: DBSchemaTableWJoins | undefined,
) => {
  if (!reminder) {
    return;
  }
  const { dateColumn, daysBefore, includeOverdue } = reminder;
  const label = table?.columns.find(({ name }) => name === dateColumn)?.label;
  const timings = daysBefore.map((days) =>
    days ? `${days}d before` : "on the day",
  );
  if (includeOverdue) {
    timings.push("when overdue");
  }
  return `${label || dateColumn} · ${timings.join(", ")}`;
};

export const getAlertQuerySummary = (query: AlertQueryDefinition["query"]) => {
  const where = getFinalFilterInfo(flattenGroupedFilter(query.filter));
  const having = getFinalFilterInfo(query.having);
  const filters = (
    <AlertFilterSummary
      tableName={query.table}
      filter={query.filter}
      emptyLabel="All records"
    />
  );
  if (!having) {
    return { text: where, content: filters };
  }
  /* Aggregate aliases are not table columns, so render their conditions as text. */
  const threshold = `HAVING ${having}`;
  if (!where) {
    return { text: threshold, content: threshold };
  }
  return {
    text: `WHERE ${where} ${threshold}`,
    content: (
      <FlexCol className="gap-p5">
        <span>WHERE</span>
        {filters}
        <span>{threshold}</span>
      </FlexCol>
    ),
  };
};

const AlertFilterSummary = ({
  filter,
  emptyLabel,
  ...props
}: Pick<RenderFilterProps, "filter" | "tableName" | "source"> & {
  emptyLabel: string;
}) => {
  const conditions = filter && ("$and" in filter ? filter.$and : filter.$or);
  if (!conditions?.length) return <>{emptyLabel}</>;
  return (
    <RenderFilter
      {...props}
      filter={filter}
      mode="minimised"
      onChange={() => {}}
      itemName="condition"
      contextData={undefined}
      selectedColumns={undefined}
    />
  );
};
