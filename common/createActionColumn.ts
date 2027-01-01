import type { JSONB } from "prostgles-types";
import { actionButtonStateSchema } from "./actionColumn";

/** A stored button state. Change methodName to expose stop/retry actions. */
export const actionColumnValueSchema = {
  methodName: { type: "string", optional: true },
  argName: { type: "string", optional: true },
  ...actionButtonStateSchema,
  details: {
    type: "string",
    optional: true,
    description: "Markdown progress or result details",
  },
} as const;

export type ActionColumnValue = JSONB.GetObjectType<
  typeof actionColumnValueSchema
>;

/**
 * Use in tableConfig.columns. The matching argument (or argName when specified)
 * receives the complete primary key for RowLookup or the column value for
 * ValueLookup.
 * The optional methodName is the fallback for subsequent stored states.
 * initialState supplies the initial button label, icon and other stored properties.
 */
export const createActionColumn = (
  methodName?: string,
  initialState: Omit<ActionColumnValue, "methodName"> = {},
) => {
  const defaultValue = { ...(methodName && { methodName }), ...initialState };
  return {
    nullable: true,
    defaultValue: JSON.stringify(defaultValue),
    jsonbSchema: {
      type: actionColumnValueSchema,
      defaultValue,
    },
  } as const;
};
