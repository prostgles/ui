import type { DBHandlerServer } from "prostgles-server";
import { parseCronSchedule } from "prostgles-server/dist/Jobs/cronSchedule";
import { PermanentJobError } from "prostgles-server/dist/Jobs/jobUtils";
import type { AlertsOptions } from "./AlertTypes";
import { getAlertDb } from "./getAlertTables";
import type { DBS } from "..";
import { getAlertRecipients } from "./getAlertRecipients";
import { getKeys, getSerialisableError } from "prostgles-types";
import type { AlertScheduleParams } from "./startAlertScheduler";

/** Re-read only the matching revisions, using the original time even after a retry. */
export const enqueueAlerts = async (
  dbo: DBHandlerServer,
  options: AlertsOptions,
  dbs: DBS,
  hasLocalUsersTable: boolean,
  { revisions = {}, scheduledAt }: AlertScheduleParams,
) => {
  /* Pending scheduler ticks from older deployments have no rule snapshot. */
  const alertIds = getKeys(revisions);
  if (!alertIds.length) {
    return;
  }
  const now = new Date(scheduledAt);
  const alerts = await getAlertDb(dbo, options).alerts.find(
    { enabled: true, id: { $in: alertIds } },
    { limit: null },
  );
  const schedulingErrors: { alertId: string; error: unknown }[] = [];
  for (const alert of alerts) {
    if (alert.revision !== revisions[alert.id]) {
      continue;
    }
    try {
      const occurrence = parseCronSchedule({
        type: "schedule",
        ...alert.schedule,
      })(now);
      if (!occurrence) continue;
      const recipients = await getAlertRecipients(
        dbs,
        dbo,
        alert.user_filter,
        hasLocalUsersTable,
      );
      if (!recipients.length) continue;
      await dbo.tx(async (dbx) => {
        const tables = getAlertDb(dbx, options);
        /* The unique constraint arbitrates between workers. Row hooks queue delivery jobs in this transaction. */
        await tables.deliveries.insertMany(
          recipients.flatMap((recipient) =>
            alert.channels.map((channel) => ({
              alert_id: alert.id,
              user_id: recipient.id,
              channel,
              occurrence: occurrence.toISOString(),
              definition: alert.definition,
              revision: alert.revision,
              outcome: "pending",
            })),
          ),
          { onConflict: "DoNothing" },
        );
      });
    } catch (error) {
      schedulingErrors.push({
        alertId: alert.id,
        error: getSerialisableError(error),
      });
    }
  }
  if (schedulingErrors.length) {
    /* Retrying a broken rule would block every later tick of the shared job. */
    throw new PermanentJobError("Failed to schedule one or more alerts", {
      cause: schedulingErrors,
    });
  }
};
