import {
  alertQuerySchema,
  getReminderDaysError,
  type AlertQueryDefinition,
} from "@common/alertQuerySchema";
import FormField from "@components/FormField/FormField";
import React from "react";
import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";

type Reminder = AlertQueryDefinition["query"]["reminder"];
const reminderFields = alertQuerySchema.type.query.type.reminder.type;

export const AlertReminderEditor = ({
  table,
  reminder,
  onChange,
}: {
  table: DBSchemaTableWJoins | undefined;
  reminder: Reminder;
  onChange: (reminder: Reminder) => void;
}) => {
  const dateColumns = (table?.columns ?? [])
    .filter((column) => column.filter && column.udt_name === "date")
    .map(({ name, label }) => ({ key: name, label: label || name }));
  if (!dateColumns.length && !reminder) {
    return null;
  }
  return (
    <>
      <FormField
        label="Reminder date"
        value={reminder?.dateColumn ?? ""}
        fullOptions={[{ key: "", label: "No reminder" }, ...dateColumns]}
        onChange={(dateColumn: string) =>
          onChange(
            dateColumn ?
              {
                dateColumn,
                daysBefore: reminder?.daysBefore ?? [14, 7, 1, 0],
                includeOverdue: reminder?.includeOverdue ?? false,
              }
            : undefined,
          )
        }
      />
      {reminder && (
        <>
          <ReminderDaysField
            daysBefore={reminder.daysBefore}
            onChange={(daysBefore) => onChange({ ...reminder, daysBefore })}
          />
          <FormField
            type="checkbox"
            label="Include overdue"
            hint={reminderFields.includeOverdue.description}
            value={reminder.includeOverdue}
            onChange={(includeOverdue) =>
              onChange({ ...reminder, includeOverdue })
            }
          />
        </>
      )}
    </>
  );
};

const ReminderDaysField = ({
  daysBefore,
  onChange,
}: {
  daysBefore: number[];
  onChange: (daysBefore: number[]) => void;
}) => {
  const [draftDays, setDraftDays] = React.useState<(string | number)[]>();
  const [pasteError, setPasteError] = React.useState<string>();
  /* A draft from the JSON tab may still be incomplete. */
  const days = Array.isArray(daysBefore) ? daysBefore : [];
  return (
    <FormField
      label="Days before"
      hint={reminderFields.daysBefore.description}
      value={draftDays ?? days}
      arrayType={{ tsDataType: "number", udt_name: "int4" }}
      error={pasteError ?? getReminderDaysError(days)}
      onChange={(values: unknown[]) => {
        /* The chip editor accepts arbitrary JSON arrays from the clipboard. */
        if (!values.every(isDayInput)) {
          setPasteError("Paste only numbers for reminder days");
          return;
        }
        setPasteError(undefined);
        /* Keep blank chips in place while editing, but only save numbers. */
        setDraftDays(values.includes("") ? values : undefined);
        onChange(values.filter((day) => day !== "").map(Number));
      }}
    />
  );
};

const isDayInput = (value: unknown): value is string | number =>
  typeof value === "number" ||
  value === "" ||
  (typeof value === "string" &&
    !!value.trim() &&
    Number.isFinite(Number(value)));
