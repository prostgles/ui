import type { AnyObject, JSONB } from "prostgles-types";
import {
  getTableFilterFromDetailedGroupFilter,
  type GroupedDetailedFilter,
} from "./filterUtils";
import { getKeys, parsedJoinPathSchema } from "prostgles-types";

export const ACTION_VARIANTS = [
  "text",
  "icon",
  "faded",
  "filled",
  "outline",
] as const;
export const ACTION_COLORS = [
  "default",
  "action",
  "danger",
  "warn",
  "green",
  "indigo",
  "inherit",
  "transparent",
  "white",
] as const;
export const actionButtonStateSchema = {
  text: { type: "string", optional: true },
  icon: { type: "string", optional: true },
  variant: { enum: ACTION_VARIANTS, optional: true },
  color: { enum: ACTION_COLORS, optional: true },
  disabledInfo: { type: "string", optional: true },
  isLoading: { type: "boolean", optional: true },
} as const;

export const actionDisplayStateSchema = {
  ...actionButtonStateSchema,
  cardPlacement: {
    enum: ["header", "body"],
    optional: true,
    description: "Place the action button in the card header or body.",
  },
} as const;

export type ActionButtonState = JSONB.GetObjectType<
  typeof actionDisplayStateSchema
>;
export type ActionProperty = keyof ActionButtonState;
export const ACTION_PROPERTIES = getKeys(actionDisplayStateSchema);

export const actionExecutionSchema = {
  runImmediately: {
    type: "boolean",
    optional: true,
    description:
      "Run a regular action without a popup when no additional inputs are needed.",
  },
  mustConfirm: {
    type: "boolean",
    optional: true,
    description:
      "Ask for confirmation before running a jobs-table control that has no input form.",
  },
} as const;
export type ActionExecutionOption = keyof typeof actionExecutionSchema;

export const actionColumnParamsSchema = {
  methodName: "string",
  argName: { type: "string", optional: true },
  ...actionExecutionSchema,
  joinPath: {
    optional: true,
    arrayOf: parsedJoinPathSchema,
  },
  conditions: {
    optional: true,
    arrayOf: {
      type: {
        filter: {
          oneOfType: [
            { $and: { arrayOf: { record: { values: "any" } } } },
            { $or: { arrayOf: { record: { values: "any" } } } },
          ],
        },
        value: { type: actionDisplayStateSchema },
      },
    },
  },
  defaultValue: { type: actionDisplayStateSchema, optional: true },
} as const;

export const actionColumnsParamsSchema = {
  actions: {
    arrayOf: {
      oneOfType: [
        { columnName: "string" },
        { methodsForJobColumn: "string" },
        actionColumnParamsSchema,
      ],
    },
  },
} as const;

export type ActionColumnsParams = JSONB.GetObjectType<
  typeof actionColumnsParamsSchema
>;

export type ActionColumnParams = JSONB.GetObjectType<
  typeof actionColumnParamsSchema
>;
export type ActionCaseValue = Pick<
  ActionColumnParams,
  "conditions" | "defaultValue" | "joinPath"
>;

export const getActionValueKey = (columnName: string) => `${columnName}__state`;

export const getActionCaseSelect = (
  value: ActionCaseValue,
): AnyObject | undefined => {
  const branches = (value.conditions ?? []).flatMap(
    ({ filter, value: result }) => {
      const condition = getTableFilterFromDetailedGroupFilter(
        filter as GroupedDetailedFilter,
      );
      if (!Object.keys(condition).length) return [];
      return [
        [
          value.joinPath?.length ?
            { $existsJoined: { path: value.joinPath, filter: condition } }
          : condition,
          JSON.stringify(result),
        ],
      ];
    },
  );
  // A default-only state does not need a database expression.
  if (!branches.length) return;
  return { $case: branches, $else: JSON.stringify(value.defaultValue ?? {}) };
};
