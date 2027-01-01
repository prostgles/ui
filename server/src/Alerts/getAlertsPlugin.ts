import type { PluginDefinition } from "@src/Plugins/Plugins";
import type {
  GetClientDBHandlers,
  JobDefinition,
  JobsOptions,
} from "prostgles-server";
import { createJobDefiner } from "@src/cli/overrides/createJobDefiner";
import { parseCronSchedule } from "prostgles-server/dist/Jobs/cronSchedule";
import { connectionManager, type DBS } from "..";
import type { ProstglesContext } from "../schemaConfig";
import type { AlertsOptions } from "./AlertTypes";
import type { EmailOutboxOptions } from "../Emails/EmailOutboxTypes";
import { enqueueAlerts } from "./enqueueAlerts";
import {
  alertScheduleJobName,
  alertScheduleParams,
  alertScheduleWindow,
  startAlertScheduler,
} from "./startAlertScheduler";
import {
  alertChannelsJoinName,
  getAlertTableNames,
  getAlertTables,
  type AlertSchema,
} from "./getAlertTables";
import { runAlertDelivery } from "./runAlertDelivery";
import { validateAlertQuery } from "./prepareQueryAlert";
import { getAlertTableOptions } from "./getAlertTableOptions";
import { pickKeys } from "prostgles-types";
import { getAlertFunctions } from "./getAlertFunctions";

export const getAlertsPlugin = (
  connectionId: string,
  options: AlertsOptions | undefined,
  jobsTableName: string,
  emailOutbox: EmailOutboxOptions | undefined,
  hasLocalUsersTable: boolean,
  dbs: DBS,
): PluginDefinition | undefined => {
  if (!options) return;
  const channelNames = Object.keys(options.channels);
  if (!channelNames.length) {
    throw new Error("alerts requires at least one channel");
  }
  const names = getAlertTableNames(options);
  const tables = getAlertTables(options, jobsTableName, hasLocalUsersTable);
  for (const [key, alert] of Object.entries(options.rules ?? {})) {
    if (!key.trim() || !alert.name.trim())
      throw new Error(`Invalid configured alert: ${key}`);
    if ("query" in alert) {
      if ("prepare" in alert)
        throw new Error(`Alert ${key} must use either query or prepare`);
      validateAlertQuery(pickKeys(alert, ["query", "template", "deduplicate"]));
    } else if (typeof alert.prepare !== "function") {
      throw new Error(`Alert ${key} requires a query or prepare callback`);
    } else if ("deduplicate" in alert) {
      throw new Error(`Alert ${key} requires a query to deduplicate rows`);
    }
    if (
      !alert.channels.length ||
      alert.channels.some((name) => !options.channels[name])
    )
      throw new Error(`Invalid alert channels for ${key}`);
    parseCronSchedule({ type: "schedule", ...alert.schedule });
  }

  const getClientDBHandlers: GetClientDBHandlers = (request, scope) =>
    connectionManager
      .getActiveConnection(connectionId)
      .prgl.getClientDBHandlers(request, scope);
  const defineJob = createJobDefiner<void, ProstglesContext>();
  const retry = {
    maxAttempts: 3,
    backoff: "exponential",
    delayMs: 1000,
  } satisfies JobDefinition["retry"];
  const jobDefinitions = {
    [alertScheduleJobName]: defineJob({
      display: { title: "Schedule alerts", icon: "CalendarClock" },
      type: "manual",
      params: alertScheduleParams,
      retry,
      retention: { succeeded: alertScheduleWindow, failed: "7d" },
      run: ({ dbo, params }) =>
        enqueueAlerts(dbo, options, dbs, hasLocalUsersTable, params),
    }),
    __prostgles_alertDelivery: defineJob({
      display: { title: "Deliver alert", icon: "BellOutline" },
      type: "row",
      table: names.deliveries,
      on: { insert: true },
      jobIdColumn: "job_id",
      retry,
      concurrency: 4,
      run: ({ dbo, row, signal, run }) =>
        runAlertDelivery(
          dbo,
          options,
          getClientDBHandlers,
          row as Required<AlertSchema["deliveries"]["columns"]>,
          signal,
          run.id,
          emailOutbox,
          dbs,
          hasLocalUsersTable,
          jobsTableName,
        ),
    }),
  } satisfies JobsOptions<void, ProstglesContext>["definitions"];

  return {
    ...getAlertFunctions(options, dbs, hasLocalUsersTable, getClientDBHandlers),
    tableOptions: getAlertTableOptions(names),
    tableConfig: {
      [jobsTableName]: {
        indexes: {
          [`${jobsTableName}_alert_ticks`]: {
            columns: "created_at",
            where: `job_name = '${alertScheduleJobName}'`,
          },
        },
      },
      [names.channels]: {
        getJoins: () => [
          {
            tables: [names.alerts, names.channels],
            on: [
              {
                $joinName: alertChannelsJoinName,
                $sql: ({ left, right }) =>
                  `${left("channels")} ? ${right("id")}`,
              },
            ],
          },
        ],
        isLookupTable: {
          values: Object.fromEntries(
            channelNames.map((channel) => [channel, {}]),
          ),
        },
        publishRestrictions: { insert: false, update: false, delete: false },
      },
      [names.alerts]: {
        ...tables.alerts,
        onMount: async (params) => {
          await tables.alerts.onMount(params);
          return startAlertScheduler({
            dbo: params.dbo,
            options,
            connectionId,
            jobsTableName,
          });
        },
      },
      [names.deliveries]: {
        ...tables.deliveries,
        publishRestrictions: { insert: false, update: false, delete: false },
      },
    },
    tableHooks: {
      [names.alerts]: {
        beforeEach: [
          {
            commands: { insert: 1, update: 1 },
            validate: async ({ data, dbx }) => {
              if (data.user_filter) {
                await dbs.users.find(data.user_filter, {
                  select: ["id"],
                  limit: 0,
                });
              }
              if (
                data.channels &&
                (!Array.isArray(data.channels) ||
                  data.channels.some(
                    (channel) => !channelNames.includes(channel),
                  ))
              ) {
                throw new Error("Invalid alert channels");
              }
              if (data.definition) {
                validateAlertQuery(
                  data.definition,
                  (table) => dbx[table]?.columns,
                );
              }
              if (data.schedule)
                parseCronSchedule({
                  type: "schedule",
                  ...(data.schedule as AlertSchema["alerts"]["columns"]["schedule"]),
                });
            },
          },
        ],
      },
    },
    jobDefinitions,
  };
};
