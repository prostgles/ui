import { defineFunction } from "@src/cli/overrides/defineFunction";
import type { PluginDefinition } from "@src/Plugins/Plugins";
import type { GetClientDBHandlers } from "prostgles-server";
import type { JSONB } from "prostgles-types";
import type { DBS } from "..";
import type { AlertsOptions } from "./AlertTypes";
import { getAlertDb, getAlertTableNames } from "./getAlertTables";
import { getAlertRecipients } from "./getAlertRecipients";
import { prepareAlert } from "./prepareAlert";

export const getAlertFunctions = (
  options: AlertsOptions,
  dbs: DBS,
  hasLocalUsersTable: boolean,
  getClientDBHandlers: GetClientDBHandlers,
) => {
  const names = getAlertTableNames(options);
  const alertInput = {
    type: "ValueLookup",
    table: names.alerts,
    column: "id",
    title: "Alert",
  } as const satisfies JSONB.ValueLookup;
  const recipientInput = {
    recipientId: {
      type: "ValueLookup",
      table: "users",
      column: "id",
      filter: { status: "active" },
      optional: true,
      title: "Preview as",
      description:
        "Defaults to your user. Uses the selected user's permissions.",
    },
  } as const satisfies Record<string, JSONB.FieldType>;
  const functions = {
    __prostgles_alerts: {
      userFilter: { type: "admin" },
      functions: {
        previewAlert: defineFunction({
          unrestrictedDbAccess: true,
          display: {
            title: "Preview alert",
            action: { defaultValue: { text: "Preview", icon: "EyeOutline" } },
            output: "markdownContent",
          },
          description:
            "Preview the saved alert without sending or suppressing deliveries.",
          inputSchema: {
            alertId: {
              ...alertInput,
              showInRowCard: {},
            },
            ...(hasLocalUsersTable ? recipientInput : {}),
          },
          run: async ({ alertId, recipientId }, { dbo, user }) => {
            const alert = await getAlertDb(dbo, options).alerts.findOne({
              id: alertId,
            });
            if (!alert) throw new Error("Alert not found");
            const previewUserId: string = recipientId ?? user.id;
            const [recipient] = await getAlertRecipients(
              dbs,
              dbo,
              { id: previewUserId },
              hasLocalUsersTable,
            );
            if (!recipient) throw new Error("Alert recipient is not active");
            const message = await prepareAlert({
              dbo,
              options,
              alert,
              recipientId: recipient.id,
              getClientDBHandlers,
              signal: AbortSignal.timeout(30_000),
              filterRows: (rows) => Promise.resolve(rows),
            });
            return {
              markdownContent:
                message ?
                  `## ${message.title}\n\n${message.body}`
                : "No matching items to notify",
            };
          },
        }),
        sendTestAlert: defineFunction({
          unrestrictedDbAccess: true,
          display: {
            title: "Send test alert",
            action: {
              defaultValue: {
                text: "Send test",
                icon: "SendCheckOutline",
                cardPlacement: "header",
                variant: "faded",
              },
            },
            output: "markdownContent",
          },
          description:
            "Send the saved alert only to yourself, including when disabled. Test sends ignore schedules and deduplication.",
          inputSchema: {
            alertId: {
              ...alertInput,
              showInRowCard: {},
            },
            channel: {
              type: "ValueLookup",
              table: names.channels,
              column: "id",
              title: "Channel",
            },
          },
          run: async ({ alertId, channel }, { dbo, user }) => {
            const { alerts, deliveries } = getAlertDb(dbo, options);
            const alert = await alerts.findOne({ id: alertId });
            if (!alert) throw new Error("Alert not found");
            if (!alert.channels.includes(channel))
              throw new Error("Channel is not enabled for this alert");
            const [recipient] = await getAlertRecipients(
              dbs,
              dbo,
              { id: user.id },
              hasLocalUsersTable,
            );
            if (!recipient) throw new Error("Alert recipient is not active");
            const message = await prepareAlert({
              dbo,
              options,
              alert,
              recipientId: recipient.id,
              getClientDBHandlers,
              signal: AbortSignal.timeout(30_000),
              filterRows: (rows) => Promise.resolve(rows),
            });
            if (!message) {
              throw new Error(
                "Cannot send test alert: no matching items to notify",
              );
            }
            const delivery = await deliveries.insert(
              {
                alert_id: alert.id,
                user_id: recipient.id,
                channel,
                occurrence: new Date().toISOString(),
                definition: alert.definition,
                revision: alert.revision,
                is_test: true,
                outcome: "pending",
              },
              { returning: "*" },
            );
            return {
              markdownContent: [
                "## Test alert queued",
                "The alert will be sent only to you. Check delivery history for its status.",
                `**Delivery:** \`${delivery.id}\``,
                `**Job:** \`${delivery.job_id}\``,
              ].join("\n\n"),
            };
          },
        }),
      },
    },
  } satisfies NonNullable<PluginDefinition["functions"]>;
  return { functions };
};
