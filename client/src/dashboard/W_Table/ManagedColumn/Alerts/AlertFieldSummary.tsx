import type { AlertQueryDefinition } from "@common/alertQuerySchema";
import { getDetailedGroupFilterFromTableFilter } from "@common/filterUtils";
import type { AlertFieldName, AlertSchedule } from "@common/managedTableSchema";
import { FlexCol } from "@components/Flex";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { isObject } from "prostgles-types";
import React from "react";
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
  const { dbs, dbsTables } = usePrgl();
  let summary: AlertFieldSummaryProps["value"] = value;
  let filterSummary: React.ReactNode;
  if (field === "definition") {
    if (value === null) {
      summary = "Configured callback";
    } else if (isObject(value)) {
      const query = isObject(value.query) ? value.query : undefined;
      const title = isObject(value.template) ? value.template.title : undefined;
      summary = [query?.table, title]
        .filter((part) => typeof part === "string" && part)
        .join(" · ");
      if (typeof query?.table === "string") {
        filterSummary = (
          <AlertFilterSummary
            tableName={query.table}
            filter={query.filter}
            emptyLabel="All records"
          />
        );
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
