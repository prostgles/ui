import { DatabaseError } from "pg";
import type { EventInfo } from "prostgles-server/dist/Logging";
import type { DBS } from "..";
import { getJobUserForeignKeyName } from "./jobsPlugin";

export const reportJobUserForeignKeyError = (
  event: EventInfo,
  {
    dbs,
    connectionId,
    databaseId,
    jobsTableName,
  }: {
    dbs: DBS;
    connectionId: string;
    databaseId: number;
    jobsTableName: string | undefined;
  },
) => {
  if (
    !jobsTableName ||
    event.type !== "debug" ||
    event.command !== "initTableConfig" ||
    !(event.error instanceof DatabaseError) ||
    event.error.code !== "23503" ||
    event.error.table !== jobsTableName ||
    event.error.constraint !== getJobUserForeignKeyName(jobsTableName)
  )
    return;

  event.error.message +=
    '\nTo preserve historical job owner IDs, set jobs.userForeignKey to "NOT VALID". PostgreSQL will still check new and changed owner IDs.';
  return dbs.alerts
    .insert({
      severity: "error",
      title: "Jobs reference missing users",
      message: event.error.message,
      database_config_id: databaseId,
      connection_id: connectionId,
      ui_path: { page: "/connection-config", section: "access_control" },
    })
    .catch((error: unknown) => {
      console.error("Could not save the job owner alert", error);
    });
};
