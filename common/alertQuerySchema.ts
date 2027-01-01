import type { DBSchema, JSONB } from "prostgles-types";
import { groupedDetailedFilterSchema } from "./detailedFilterSchema";
import type { GroupedDetailedFilter } from "./filterUtils";

/** Sends when the query returns rows, available as rows alongside recipientId and localDate. */
export const alertQuerySchema = {
  type: {
    deduplicate: {
      optional: true,
      description:
        "Suppress previously sent query rows per recipient and channel. Omit to send every scheduled occurrence.",
      type: {
        key: {
          arrayOf: "string",
          description:
            "Selected scalar columns identifying an item, including computed query columns.",
        },
        for: {
          type: "string",
          description:
            "Time since successful delivery, e.g. 30m, 24h or 7d (s/m/h/d/w).",
        },
      },
    },
    query: {
      type: {
        table: "string",
        reminder: {
          optional: true,
          description: "Match calendar dates in the schedule's timezone.",
          type: {
            dateColumn: "string",
            daysBefore: {
              type: "integer[]",
              description:
                "Days before the deadline. Zero includes the due date.",
            },
            includeOverdue: {
              type: "boolean",
              description: "Include past deadlines on every scheduled run.",
            },
          },
        },
        filter: groupedDetailedFilterSchema,
        select: "unknown",
        orderBy: { type: "unknown", optional: true },
        groupBy: { type: "boolean", optional: true },
        having: { ...groupedDetailedFilterSchema, optional: true },
        limit: { type: "integer", nullable: true, optional: true },
      },
    },
    template: {
      type: {
        title: "string",
        body: "string",
        data: {
          description: "Render each query row into a named template value.",
          record: {
            values: {
              type: {
                text: "string",
                separator: "string",
                nullText: { type: "string", optional: true },
              },
            },
          },
        },
      },
    },
  },
} as const satisfies JSONB.FieldType;

type StoredAlertQuery = JSONB.GetType<typeof alertQuerySchema>;

type Reminder = NonNullable<StoredAlertQuery["query"]["reminder"]>;
type AlertQueryTable<S> =
  S extends DBSchema ?
    {
      [Table in keyof S & string]: {
        table: Table;
        reminder?: Reminder & { dateColumn: keyof S[Table]["columns"] };
      };
    }[keyof S & string]
  : unknown;

export type AlertQueryDefinition<S = void> = Omit<StoredAlertQuery, "query"> & {
  query: Omit<StoredAlertQuery["query"], "filter" | "having"> & {
    filter: GroupedDetailedFilter;
    having?: GroupedDetailedFilter;
  } & AlertQueryTable<S>;
};

export const getReminderDaysError = (daysBefore: Reminder["daysBefore"]) => {
  /* Round down so even schedules a day ahead of UTC stay within YYYY-MM-DD. */
  const maxDays = Math.floor(
    (Date.UTC(9999, 11, 31) - Date.now()) / 86_400_000,
  );
  if (
    !daysBefore.length ||
    daysBefore.some(
      (days) => !Number.isInteger(days) || days < 0 || days > maxDays,
    ) ||
    new Set(daysBefore).size !== daysBefore.length
  ) {
    return `Enter one or more distinct whole days between 0 and ${maxDays}`;
  }
};
