import {
  alertRulePreviewColumn,
  type AlertFieldName,
  type InternalColumnFormat,
  type TableOptions,
} from "@common/managedTableSchema";
import { getColumnAlias } from "../Plugins/getColumnAlias";
import {
  alertChannelsJoinName,
  type AlertSchema,
  type getAlertTableNames,
} from "./getAlertTables";

type AlertRecord = AlertSchema["alerts"]["columns"];
const ruleColumn = "definition" satisfies keyof AlertRecord;

export const getAlertTableOptions = (
  names: ReturnType<typeof getAlertTableNames>,
): Record<string, Partial<TableOptions>> => ({
  [names.alerts]: {
    label: "Alerts",
    managedTableType: "alerts",
    icon: "BellOutline",
    defaultColumns: [
      "name",
      "enabled",
      "user_filter",
      "channels",
      ruleColumn,
      "schedule",
      "actions",
    ],
    sort: [{ key: "created_at", asc: false }],
    referenceDisplay: { columns: [{ name: "name" }] },
    card: {
      headerColumn: "name",
      subHeaderColumns: ["enabled", "schedule", "channels"],
      summaryFields: [alertRulePreviewColumn, "user_filter", "actions"],
      excludeFromAdditional: [ruleColumn],
      layoutSections: [
        { items: ["id", "config_key", "created_by", "revision", "created_at"] },
      ],
    },
    columns: {
      name: { width: 220 },
      enabled: {
        format: {
          type: "Mapped",
          params: {
            column: "enabled",
            values: {
              true: { title: "Enabled" },
              false: { title: "Disabled" },
            },
          },
        },
        style: {
          type: "Conditional",
          defaultStyle: {
            chipColor: "var(--light-gray)",
            textColor: "var(--gray)",
          },
          conditions: [
            {
              operator: "=",
              condition: true,
              chipColor: "var(--light-green)",
              textColor: "var(--green)",
            },
          ],
        },
      },
      user_filter: {
        label: "Recipients",
        defaultRenderAs: getAlertColumnFormat("user_filter"),
      },
      channels: {
        defaultRenderAs: getAlertColumnFormat("channels"),
        nested: {
          path: [{ table: names.channels, on: alertChannelsJoinName }],
          columns: [{ name: "id", show: true }],
          fallbackColumn: "channels",
          display: { type: "drillable-records" },
        },
      },
      [alertRulePreviewColumn]: {
        ...getColumnAlias<AlertRecord>({
          column: ruleColumn,
          label: "Rule",
          tsDataType: "any",
          udt_name: "jsonb",
        }),
        defaultRenderAs: {
          type: "Internal",
          params: { component: "AlertRuleSummary" },
        },
      },
      [ruleColumn]: {
        label: "Rule",
        width: 320,
        defaultRenderAs: getAlertColumnFormat(ruleColumn),
      },
      schedule: {
        width: 220,
        defaultRenderAs: getAlertColumnFormat("schedule"),
      },
      config_key: { label: "Config key" },
      created_at: { renderAs: { type: "Age" } },
    },
  },
  [names.deliveries]: {
    label: "Alert deliveries",
    managedTableType: "alert-deliveries",
    icon: "BellCheckOutline",
    defaultColumns: [
      "occurrence",
      "alert_id",
      "user_id",
      "channel",
      "outcome",
      "is_test",
      "reason",
      "job_id",
    ],
    sort: [{ key: "occurrence", asc: false }],
    card: {
      headerColumn: "outcome",
      subHeaderColumn: "user_id",
      summaryFields: [
        "alert_id",
        "occurrence",
        "channel",
        "is_test",
        "reason",
        "job_id",
      ],
      layoutSections: [
        {
          items: [
            "id",
            "revision",
            "provider_id",
            "deduplication_keys",
            "sent_at",
            "definition",
            "created_at",
          ],
        },
      ],
    },
    columns: {
      alert_id: { label: "Alert" },
      is_test: { label: "Test delivery" },
      deduplication_keys: { label: "Deduplication keys" },
      sent_at: { renderAs: { type: "Age" } },
      user_id: { label: "Recipient" },
      job_id: { label: "Delivery job" },
      definition: {
        label: "Rule snapshot",
        width: 320,
        defaultRenderAs: getAlertColumnFormat("definition"),
      },
      created_at: { renderAs: { type: "Age" } },
      outcome: {
        style: {
          type: "Conditional",
          conditions: [
            {
              operator: "=",
              condition: "pending",
              textColor: "var(--yellow)",
            },
            { operator: "=", condition: "sent", textColor: "var(--green)" },
            { operator: "=", condition: "skipped", textColor: "var(--gray)" },
          ],
        },
      },
    },
  },
  [names.channels]: { label: "Alert channels", card: { headerColumn: "id" } },
});

const getAlertColumnFormat = (field: AlertFieldName): InternalColumnFormat => ({
  type: "Internal",
  params: { component: "Alert", field },
});
