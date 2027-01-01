import type { DBHandlerServer, GetClientDBHandlers } from "prostgles-server";
import type { AlertsOptions } from "./AlertTypes";
import type { AlertSchema } from "./getAlertTables";
import { prepareQueryAlert } from "./prepareQueryAlert";

export const prepareAlert = async ({
  dbo,
  options,
  alert,
  recipientId,
  getClientDBHandlers,
  includeRecords,
  occurrence = new Date(),
  signal,
  filterRows,
}: {
  dbo: DBHandlerServer;
  options: AlertsOptions;
  alert: Pick<
    Required<AlertSchema["alerts"]["columns"]>,
    "definition" | "config_key" | "schedule"
  >;
  recipientId: string;
  getClientDBHandlers: GetClientDBHandlers;
  includeRecords?: boolean;
  occurrence?: Date;
  signal: AbortSignal;
  filterRows: Parameters<typeof prepareQueryAlert>[2];
}) => {
  const { clientDb, clientSchema } = await getClientDBHandlers(
    { userId: recipientId },
    undefined,
  );
  const parts = new Intl.DateTimeFormat(undefined, {
    timeZone: alert.schedule.timezone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(occurrence);
  const date = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );
  signal.throwIfAborted();
  const context = {
    clientDb,
    recipientId,
    localDate: `${date.year}-${date.month}-${date.day}`,
    signal,
  };
  if (alert.definition) {
    const { definition } = alert;
    const recordTable =
      includeRecords ?
        clientSchema.tableSchema.find(
          ({ name }) => name === definition.query.table,
        )
      : undefined;
    /* A recipient may filter by a deadline that is absent from their selectable columns. */
    const reminderColumns =
      definition.query.reminder ?
        await dbo[definition.query.table]?.getColumns?.()
      : undefined;
    return prepareQueryAlert(definition, context, filterRows, {
      recordTable,
      reminderColumns,
    });
  }
  const configuredAlert =
    alert.config_key ? options.rules?.[alert.config_key] : undefined;
  if (!configuredAlert || !("prepare" in configuredAlert))
    throw new Error("Alert prepare callback is no longer configured");
  return configuredAlert.prepare(context);
};
