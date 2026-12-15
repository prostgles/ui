import type { DBSchemaForInsert } from "@common/DBGeneratedSchema";
import { envNames } from "@common/envNames";
import type { TableConfig } from "prostgles-server";
import type { EventInfo } from "prostgles-server/dist/Logging";
import { pickKeys } from "prostgles-types";
import type { DBS } from ".";
import { getAuthSetupData } from "./authConfig/subscribeToAuthSetupChanges";
import { cliErrorReporting } from "./cli/cliErrorReporting";
import { createTestLogger } from "./testLogger";

const testLogPath =
  process.env[envNames.test] ? process.env[envNames.testLogPath] : undefined;
export const testLogger =
  testLogPath ? createTestLogger(testLogPath) : undefined;

export const addLog = (event: EventInfo, connectionId: string | null) => {
  testLogger?.add(event, connectionId);
  if (event.type === "function" || event.type === "job") {
    /* Both events signal failure, even for `throw undefined`.
     * Keep raw errors out of the state DB because they can contain user data. */
    cliErrorReporting?.capture(event.error, event.type, event.operationName);
    return;
  }
  addDatabaseLog(event, connectionId);
};

export const loggerTableConfig: TableConfig<{ en: 1 }> = {
  logs: {
    columns: {
      id: `BIGSERIAL PRIMARY KEY`,
      connection_id: `UUID`,
      type: "TEXT",
      command: "TEXT",
      table_name: "TEXT",
      sid: "TEXT",
      tx_info: "JSONB",
      socket_id: "TEXT",
      duration: "NUMERIC",
      data: "JSONB",
      error: "JSON",
      has_error: "BOOLEAN",
      created: "TIMESTAMPTZ DEFAULT NOW()",
    },
  },
};

let loggerDBS: DBS | undefined;
export const setLoggerDBS = (dbs: DBS) => {
  loggerDBS = dbs;
};

const batchSize = 20;
const logRecords: DBSchemaForInsert["logs"][] = [];

const addDatabaseLog = (event: EventInfo, connectionId: string | null) => {
  if (!getAuthSetupData().stateDatabaseConfig?.enable_logs) {
    return;
  }
  if (
    connectionId === null &&
    event.type === "table" &&
    ["logs", "windows"].includes(event.tableName)
  ) {
    return;
  }

  const data =
    (
      event.type === "sync" &&
      (event.command === "pushData" || event.command === "upsertData")
    ) ?
      pickKeys(event, ["connectedSocketIds", "rows"])
    : event.type === "connect" || event.type === "disconnect" ?
      pickKeys(event, ["connectedSocketIds"])
    : event.type === "method" ? pickKeys(event, ["args"])
    : undefined;
  logRecords.push({
    connection_id: connectionId,
    created: new Date().toISOString(),
    type: event.type,
    command: "command" in event ? event.command : null,
    table_name: "tableName" in event ? event.tableName : null,
    sid:
      (
        event.type === "table" ||
        event.type === "sync" ||
        event.type === "connect" ||
        event.type === "disconnect"
      ) ?
        event.sid
      : null,
    tx_info: event.type === "table" ? event.txInfo : null,
    error: "error" in event ? event.error : null,
    duration: "duration" in event ? event.duration : null,
    has_error: "error" in event && event.error !== undefined,
    data,
  });
  if (loggerDBS && logRecords.length >= batchSize) {
    void loggerDBS.logs
      .insertMany(logRecords.splice(0, batchSize))
      .catch((error: unknown) => {
        console.error("Failed to save database logs", error);
      });
  }
};
