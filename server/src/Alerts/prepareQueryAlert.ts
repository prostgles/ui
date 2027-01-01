import {
  getJSONBSchemaValidationError,
  type ColumnInfo,
  type ComplexFilter,
  type DBSchemaTable,
  type JSONB,
  type SelectParams,
} from "prostgles-types";
import {
  alertQuerySchema,
  getReminderDaysError,
  type AlertQueryDefinition,
} from "@common/alertQuerySchema";
import { parseDetailedFilter } from "@common/detailedFilterSchema";
import { getFinalFilter } from "@common/filterUtils";
import type { AlertContext, AlertMessage } from "./AlertTypes";
import { renderEmailText } from "../Emails/renderEmailText";
import { getAlertDeduplicationMs } from "./deduplicateAlertRows";
import { getAlertRecordSelection } from "./getAlertRecordSelection";

export const prepareQueryAlert = async (
  rule: JSONB.GetType<typeof alertQuerySchema>,
  { clientDb, recipientId, localDate, signal }: AlertContext,
  filterRows: (
    rows: Record<string, unknown>[],
  ) => Promise<Record<string, unknown>[]>,
  {
    recordTable,
    reminderColumns,
  }: {
    recordTable: DBSchemaTable | undefined;
    reminderColumns: ColumnInfo[] | undefined;
  },
): Promise<AlertMessage | null> => {
  const { table, filter, having, reminder, ...selectParams } =
    validateAlertQuery(rule, () => reminderColumns);
  const inputs = { recipientId, localDate };
  signal.throwIfAborted();
  const handler = Object.hasOwn(clientDb, table) ? clientDb[table] : undefined;
  if (!handler?.find) {
    throw new Error(`Alert query cannot read ${table}`);
  }
  const records =
    recordTable && !having && !selectParams.groupBy ?
      getAlertRecordSelection(recordTable, selectParams.select)
    : undefined;
  const where = getFinalFilter(filter);
  /* Only find is exposed. Permission checks also cover joined tables and selected fields. */
  const queryRows = await handler.find(
    reminder ?
      { $and: [where ?? {}, getReminderFilter(reminder, localDate)] }
    : where,
    {
      limit: null,
      ...(selectParams as SelectParams),
      ...(records?.select && { select: records.select }),
      ...(having && { having: getFinalFilter(having) }),
    },
  );
  signal.throwIfAborted();
  const rows = await filterRows(
    records ? queryRows.map(records.project) : queryRows,
  );
  if (!rows.length) {
    return null;
  }
  const data = Object.fromEntries(
    Object.entries(rule.template.data).map(([name, binding]) => [
      name,
      rows
        .map((row) =>
          renderEmailText(binding.text, row, false, binding.nullText),
        )
        .join(binding.separator),
    ]),
  );
  const values = { ...inputs, rows, data };
  return {
    title: renderEmailText(rule.template.title, values),
    body: renderEmailText(rule.template.body, values),
    ...(records && { records: { table, keys: rows.map(records.getKey) } }),
  };
};

export const validateAlertQuery = (
  value: unknown,
  getColumns?: (
    table: string,
  ) => Pick<ColumnInfo, "name" | "udt_name">[] | undefined,
) => {
  const { data: rule, error } = getJSONBSchemaValidationError(
    alertQuerySchema,
    value,
  );
  if (!rule) {
    throw new Error(`Invalid alert rule: ${error}`);
  }
  const { reminder, table } = rule.query;
  if (reminder) {
    const { dateColumn, daysBefore } = reminder;
    const daysError = getReminderDaysError(daysBefore);
    if (daysError) {
      throw new Error(`Invalid reminder daysBefore. ${daysError}`);
    }
    if (
      getColumns &&
      !getColumns(table)?.some(
        (column) => column.name === dateColumn && column.udt_name === "date",
      )
    ) {
      throw new Error(
        `Reminder requires a date column: ${table}.${dateColumn}`,
      );
    }
  }
  if (rule.deduplicate) {
    getAlertDeduplicationMs(rule.deduplicate);
  }
  return {
    ...rule.query,
    filter: parseDetailedFilter(rule.query.filter),
    having: rule.query.having && parseDetailedFilter(rule.query.having),
  };
};

const getReminderFilter = (
  {
    dateColumn,
    daysBefore,
    includeOverdue,
  }: NonNullable<AlertQueryDefinition["query"]["reminder"]>,
  localDate: string,
) => {
  /* Add calendar days to the scheduled local date, independent of DST. */
  const dates = daysBefore.map((days) => {
    const date = new Date(localDate);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  });
  /* A computed select alias can shadow the deadline column in ordinary filters. */
  const deadline = { $column: dateColumn };
  const milestones: ComplexFilter = { $filter: [deadline, "$in", dates] };
  if (!includeOverdue) {
    return milestones;
  }
  const overdue: ComplexFilter = { $filter: [deadline, "$lt", localDate] };
  return { $or: [milestones, overdue] };
};
