import type { AlertQueryDefinition } from "@common/alertQuerySchema";
import { alertRulePreviewColumn } from "@common/managedTableSchema";
import Btn from "@components/Btn";
import { FlexRow } from "@components/Flex";
import PopupMenu from "@components/PopupMenu";
import { SvgIcon } from "@components/SvgIcon";
import { mdiFilterOutline } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import { getKeys, isObject } from "prostgles-types";
import React from "react";
import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";
import { FullFilterValuesContext } from "../../../SmartFilter/MinimisedFilter";
import {
  AlertFieldSummary,
  getAlertQuerySummary,
  getReminderSummary,
} from "./AlertFieldSummary";

export const AlertRuleSummary = ({
  row,
}: {
  row: { [alertRulePreviewColumn]?: AlertQueryDefinition | null };
}) => {
  const { tables } = usePrgl();
  const definition = row[alertRulePreviewColumn];
  if (!definition) {
    return <AlertFieldSummary field="definition" value={definition} />;
  }
  const { query } = definition;
  const table = tables.find(({ name }) => name === query.table);
  const fields = getSelectedFields(query.select, table);
  const conditions = getAlertQuerySummary(query);
  const reminder = getReminderSummary(query.reminder, table);
  return (
    <FlexRow className="gap-p25 min-w-0 ai-start" style={{ maxWidth: "32rem" }}>
      <SvgIcon icon={table?.icon || "Table"} size="button" className="mt-p25" />
      <span className="ws-wrap" style={{ overflowWrap: "anywhere" }}>
        <span className="font-medium">{table?.label || query.table}</span>
        <span className="text-1"> · {fields}</span>
        {reminder && (
          <span className="text-1 font-14" style={{ display: "block" }}>
            {reminder}
          </span>
        )}
      </span>
      {conditions.text ?
        <PopupMenu
          className="min-w-0"
          title="Query conditions"
          positioning="beneath-left"
          contentClassName="p-p5 ta-left"
          contentStyle={{ maxWidth: "min(36rem, 95vw)" }}
          onClickClose={false}
          button={
            <Btn
              className="max-w-full gap-p25 font-normal"
              variant="inline"
              iconPath={mdiFilterOutline}
              title="View query conditions"
            >
              <span
                className="text-ellipsis ws-nowrap"
                style={{ maxWidth: "min(12rem, 30vw)" }}
              >
                {conditions.text}
              </span>
            </Btn>
          }
        >
          <FullFilterValuesContext.Provider value={true}>
            {table?.columns.length ? conditions.content : conditions.text}
          </FullFilterValuesContext.Provider>
        </PopupMenu>
      : !reminder && (
          <span className="text-1 font-14 ws-nowrap">· All records</span>
        )
      }
    </FlexRow>
  );
};

const getSelectedFields = (
  select: unknown,
  table: DBSchemaTableWJoins | undefined,
) => {
  const names =
    Array.isArray(select) ? select
    : isObject(select) ? getKeys(select)
    : [select];
  const getLabel = (name: string) =>
    name === "*" ? "All fields" : (
      table?.columns.find((column) => column.name === name)?.label || name
    );
  const fields = names.map(getLabel).join(", ");
  if (!fields) {
    return "No fields";
  }
  const isExclusion =
    isObject(select) &&
    Object.values(select).every((value) => value === 0 || value === false);
  return isExclusion ? `All except ${fields}` : fields;
};
