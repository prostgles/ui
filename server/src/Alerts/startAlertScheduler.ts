import type {
  DBHandlerServerInternal,
  InitResult,
  ParamsOutput,
  ParamsSchema,
} from "prostgles-server";
import { parseCronSchedule } from "prostgles-server/dist/Jobs/cronSchedule";
import { getKeys } from "prostgles-types";
import { connectionManager } from "..";
import type { AlertsOptions } from "./AlertTypes";
import {
  getAlertDb,
  getAlertTableNames,
  type AlertSchema,
} from "./getAlertTables";

export const alertScheduleJobName = "__prostgles_alertSchedule";
export const alertScheduleWindow = "1 minute";
const scheduleRefreshIntervalMs = 60 * 60 * 1000;
export const alertScheduleParams = {
  revisions: { jsonbSchema: { record: { values: "integer" } }, default: {} },
  scheduledAt: { jsonbSchema: { type: "string" }, default: "" },
} as const satisfies ParamsSchema;
export type AlertScheduleParams = ParamsOutput<typeof alertScheduleParams>;

/** Watch persisted schedules, including SQL edits, without recording idle ticks as jobs. */
export const startAlertScheduler = async ({
  dbo,
  options,
  connectionId,
  jobsTableName,
}: {
  dbo: DBHandlerServerInternal;
  options: AlertsOptions;
  connectionId: string;
  jobsTableName: string;
}) => {
  const { alerts } = getAlertDb(dbo, options);
  const filter = { enabled: true };
  const fields = {
    select: { id: 1, revision: 1, schedule: 1 },
    limit: null,
  } as const;
  const readSchedules = () => alerts.find(filter, fields);
  let schedules = new Map<string, Schedule>();
  const refresh = (rows: Awaited<ReturnType<typeof readSchedules>>) => {
    schedules = new Map(
      rows.map((row) => {
        const previous = schedules.get(row.id);
        return [
          row.id,
          previous?.revision === row.revision ? previous : compileSchedule(row),
        ];
      }),
    );
  };

  const canSubscribe =
    dbo[getAlertTableNames(options).alerts]!.dboBuilder.canSubscribe;
  let poll = !canSubscribe;
  let nextRefreshAt = Date.now() + scheduleRefreshIntervalMs;
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let checking = Promise.resolve();
  const check = async () => {
    if (stopped) {
      return;
    }
    clearTimeout(timer);
    const connection =
      connectionManager.getActiveConnectionSilentFail(connectionId);
    if (!connection) {
      return Date.now() + 1000;
    }
    if (poll || Date.now() >= nextRefreshAt) {
      const schedulesBeforeRead = schedules;
      const rows = await readSchedules();
      /* Keep any newer subscription snapshot received during the read. */
      if (schedules === schedulesBeforeRead) {
        refresh(rows);
      }
      nextRefreshAt = Date.now() + scheduleRefreshIntervalMs;
    }
    if (!poll && !schedules.size) {
      return nextRefreshAt;
    }
    const now = new Date();
    const matches = new Map<string, ScheduleMatch>();
    for (const [id, schedule] of schedules) {
      const occurrence = schedule.getOccurrence(now)?.getTime();
      if (occurrence !== undefined && occurrence !== schedule.lastOccurrence) {
        matches.set(id, { schedule, occurrence });
      }
    }
    if (matches.size) {
      await startMatchingAlerts({
        prgl: connection.prgl,
        jobsTableName,
        matches,
        now,
      });
      for (const { schedule, occurrence } of matches.values()) {
        schedule.lastOccurrence = occurrence;
      }
    }
    const interval =
      poll || [...schedules.values()].some(({ hasSeconds }) => hasSeconds) ?
        1000
      : 60_000;
    const nextTick = now.getTime() + interval - (now.getTime() % interval);
    return Math.min(nextTick, nextRefreshAt);
  };
  const requestCheck = () => {
    checking = checking
      .then(check)
      .catch((error: unknown) => {
        console.error("Could not schedule alerts", error);
        return Date.now() + 1000;
      })
      .then((nextCheck) => {
        if (stopped || !nextCheck) {
          return;
        }
        timer = setTimeout(requestCheck, nextCheck - Date.now());
        timer.unref();
      });
  };
  let subscription: Awaited<ReturnType<typeof alerts.subscribe>> | undefined;
  if (canSubscribe) {
    try {
      subscription = await alerts.subscribe(
        filter,
        { ...fields, throttle: 0 },
        (rows, error) => {
          poll = !!error;
          if (error) {
            console.error("Could not refresh alert schedules", error);
          } else {
            refresh(rows);
          }
          requestCheck();
        },
      );
    } catch (error) {
      console.error(
        "Could not subscribe to alert schedules, polling instead",
        error,
      );
      poll = true;
    }
  }
  requestCheck();
  return {
    onUnmount: async () => {
      stopped = true;
      clearTimeout(timer);
      await subscription?.unsubscribe();
      await checking;
    },
  };
};

type Schedule = {
  revision: number;
  getOccurrence: ReturnType<typeof parseCronSchedule>;
  hasSeconds: boolean;
  lastOccurrence: number | undefined;
};

type ScheduleMatch = { schedule: Schedule; occurrence: number };

const startMatchingAlerts = async ({
  prgl: { db, jobs },
  jobsTableName,
  matches,
  now,
}: {
  prgl: Pick<InitResult, "db" | "jobs">;
  jobsTableName: string;
  matches: Map<string, ScheduleMatch>;
  now: Date;
}) => {
  await db.tx(async (dbx, sql) => {
    /* Serialize schedulers without waiting for alert edits. The job rechecks revisions. */
    await sql.one("SELECT pg_advisory_xact_lock(hashtext($1), hashtext($2))", [
      jobsTableName,
      alertScheduleJobName,
    ]);
    const lookback =
      [...matches.values()].every(({ schedule }) => schedule.hasSeconds) ?
        "1 second"
      : alertScheduleWindow;
    /* Jobs from before schedule snapshots have empty params. */
    const recent = await sql.any<{ params: Partial<AlertScheduleParams> }>(
      `SELECT params FROM $1:name
       WHERE job_name = $2 AND created_at >= CURRENT_TIMESTAMP - $3::interval`,
      [jobsTableName, alertScheduleJobName, lookback],
    );
    const revisions: AlertScheduleParams["revisions"] = {};
    for (const [id, { schedule, occurrence }] of matches) {
      const { revision } = schedule;
      const alreadyScheduled = recent.some(
        ({ params }) =>
          params.revisions?.[id] === revision &&
          params.scheduledAt &&
          schedule.getOccurrence(new Date(params.scheduledAt))?.getTime() ===
            occurrence,
      );
      if (!alreadyScheduled) {
        revisions[id] = revision;
      }
    }
    if (getKeys(revisions).length) {
      await jobs.withTransaction(dbx).start(alertScheduleJobName, {
        revisions,
        scheduledAt: now.toISOString(),
      } satisfies AlertScheduleParams);
    }
  });
};

const compileSchedule = ({
  revision,
  schedule,
}: Pick<
  Required<AlertSchema["alerts"]["columns"]>,
  "revision" | "schedule"
>): Schedule => {
  let getOccurrence: ReturnType<typeof parseCronSchedule>;
  try {
    getOccurrence = parseCronSchedule({ type: "schedule", ...schedule });
  } catch {
    /* A malformed SQL edit is reported by the durable job once per revision. */
    const firstSeen = new Date();
    getOccurrence = () => firstSeen;
  }
  return {
    revision,
    getOccurrence,
    lastOccurrence: undefined,
    hasSeconds: schedule.cron.trim().split(/\s+/).length === 6,
  };
};
