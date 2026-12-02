import type { PluginDefinition } from "@src/Plugins/Plugins";
import type { ProstglesContext } from "@src/schemaConfig";
import { createJobDefiner } from "@src/cli/overrides/createJobDefiner";
import type { DatabaseConfigs } from "..";
import { deliverOutboxEmail } from "./deliverOutboxEmail";
import type { EmailOutboxOptions } from "./EmailOutboxTypes";
import {
  getEmailOutboxTableNames,
  getEmailOutboxTables,
} from "./getEmailOutboxTables";

export const getEmailOutboxPlugin = (
  options: EmailOutboxOptions | undefined,
  authProviders: DatabaseConfigs["auth_providers"],
  jobsTableName: string,
  alertDeliveriesTableName: string | undefined,
  hasLocalUsersTable: boolean,
): PluginDefinition | undefined => {
  if (!options) return;
  const names = getEmailOutboxTableNames(options);
  const tables = getEmailOutboxTables(
    options,
    jobsTableName,
    alertDeliveriesTableName,
    hasLocalUsersTable,
  );
  const defineJob = createJobDefiner<void, ProstglesContext>();
  return {
    tableOptions: {
      [names.templates]: { label: "Email templates" },
      [names.outbox]: { label: "Email outbox" },
    },
    tableConfig: {
      [names.templates]: tables.templates,
      [names.outbox]: tables.outbox,
    },
    jobDefinitions: {
      __prostgles_emailDelivery: defineJob({
        display: { title: "Deliver email", icon: "EmailOutline" },
        trigger: {
          type: "row",
          table: names.outbox,
          on: ["insert"],
          jobIdColumn: "job_id",
          /* Alert emails retain their alert job, including its permission checks on retries. */
          when: { alert_delivery_id: null },
        },
        retry: { maxAttempts: 3, backoff: "exponential", delayMs: 1000 },
        concurrency: 4,
        run: async ({ dbo, row, signal }) => {
          await deliverOutboxEmail(
            dbo,
            row.id as string,
            options,
            authProviders,
            signal,
          );
        },
      }),
    },
  };
};
