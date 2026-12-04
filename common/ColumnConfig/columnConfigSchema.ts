import { parsedJoinPathSchema, type JSONB } from "prostgles-types";
import { columnDisplayFormatSchema } from "../columnDisplayFormat.schema";
import {
  COLUMN_BUTTON_VARIANTS,
  type BarchartRange,
  type TableColumn,
} from "../DashboardTypes";
import { COLUMN_COLOR_DESCRIPTION } from "./chipColors";
import { MAX_NESTED_JOIN_DEPTH } from "./ColumnConfig";

const FontStyle = {
  fontWeight: { enum: ["normal", "bold"], optional: true },
  buttonVariant: {
    enum: COLUMN_BUTTON_VARIANTS,
    optional: true,
  },
} as const;

const ChipStyle = {
  textColor: { type: "string", optional: true },
  chipColor: { type: "string", optional: true },
  cellColor: { type: "string", optional: true },
  borderColor: { type: "string", optional: true },
} as const;

const BasicConditionFilter = {
  type: {
    operator: {
      enum: ["contains", "=", ">", ">=", "<", "<=", "!=", "not null", "null"],
    },
    condition: "any",
    ...ChipStyle,
  },
} as const;

const InConditionFilter = {
  type: {
    operator: { enum: ["in", "not in"] },
    condition: "any[]",
    ...ChipStyle,
  },
} as const;

const ConditionFilter = {
  oneOf: [BasicConditionFilter, InConditionFilter],
} as const;

const ConditionalStyle = {
  type: {
    type: { enum: ["Conditional"] },
    ...FontStyle,
    column: { type: "string", optional: true },
    conditions: {
      arrayOf: ConditionFilter,
    },
    defaultStyle: {
      optional: true,
      type: ChipStyle,
    },
  },
} as const;

const ScaleStyle = {
  type: {
    type: { enum: ["Scale"] },
    ...FontStyle,
    textColor: "string",
    minColor: "string",
    maxColor: "string",
  },
} as const;

const rangeBound = {
  oneOf: ["number", { type: { column: "string" } }],
} as const;

const barchartStyleSchema = {
  type: {
    type: { enum: ["Barchart"] },
    ...FontStyle,
    barColor: "string",
    textColor: "string",
    showTotal: { type: "boolean", optional: true },
    range: {
      optional: true,
      description:
        "Numeric bounds for this row. Omit to use the observed range.",
      type: { min: rangeBound, max: rangeBound },
    },
  },
} as const satisfies {
  type: Record<
    keyof Extract<TableColumn["styling"], { type: "Barchart" }>,
    unknown
  >;
};

export type BarchartStyle = JSONB.GetSchemaType<typeof barchartStyleSchema>;

/* DashboardTypes ships standalone, so check its range against the stored schema in both directions. */
({}) as NonNullable<BarchartStyle["range"]> satisfies BarchartRange;

const sortSchema = {
  key: "string",
  asc: { type: "boolean", optional: true, nullable: true },
  nulls: { enum: ["first", "last"], optional: true, nullable: true },
  nullEmpty: { type: "boolean", optional: true },
} as const;

const dataTypes = [
  "string",
  "number",
  "boolean",
  "any",
  "string[]",
  "number[]",
  "boolean[]",
  "any[]",
] as const;

const columnFields = {
  idx: { type: "integer", optional: true },
  label: { type: "string", optional: true },
  show: { type: "boolean", optional: true },
  width: { type: "number", optional: true },
  format: { ...columnDisplayFormatSchema, optional: true },
  display: { enum: ["drillable-records"], optional: true },
  style: {
    optional: true,
    description: COLUMN_COLOR_DESCRIPTION,
    oneOf: [
      { type: { type: { enum: ["None"], optional: true }, ...FontStyle } },
      {
        type: {
          type: { enum: ["Icons"] },
          size: { type: "number", optional: true },
          valueToIconMap: { record: { values: "string" } },
          ...FontStyle,
        },
      },
      {
        type: {
          type: { enum: ["Fixed"] },
          ...FontStyle,
          ...ChipStyle,
        },
      },
      ConditionalStyle,
      ScaleStyle,
      barchartStyleSchema,
    ],
  },
  computedConfig: {
    optional: true,
    type: {
      isColumn: { type: "boolean", optional: true },
      column: { type: "string", optional: true },
      tsDataType: { enum: dataTypes },
      udt_name: "string",
      funcDef: {
        type: {
          key: "string",
          label: "string",
          subLabel: "string",
          isAggregate: { type: "boolean", optional: true },
          requiresArg: {
            enum: ["$duration", "$string_agg", "$template_string"],
            optional: true,
          },
          tsDataTypeCol: {
            oneOf: [{ enum: ["any"] }, { arrayOf: { enum: dataTypes } }],
            optional: true,
          },
          udtDataTypeCol: {
            oneOf: [{ enum: ["any"] }, "string[]"],
            optional: true,
          },
        },
      },
      args: {
        optional: true,
        type: {
          $duration: { type: { otherColumn: "string" }, optional: true },
          $string_agg: { type: { separator: "string" }, optional: true },
          $template_string: { type: "string", optional: true },
        },
      },
      aggregateOptions: {
        optional: true,
        type: {
          filter: { type: "any", optional: true },
          orderBy: { type: sortSchema, optional: true },
        },
      },
    },
  },
} as const;

const getColumnConfigFields = (
  remainingJoinDepth: number,
): JSONB.ObjectType["type"] => ({
  ...columnFields,
  nested: {
    optional: true,
    type: {
      path: { arrayOf: parsedJoinPathSchema },
      columns: {
        arrayOfType: {
          name: "string",
          ...(remainingJoinDepth > 1 ?
            getColumnConfigFields(remainingJoinDepth - 1)
          : columnFields),
        },
      },
      fallbackColumn: { type: "string", optional: true },
      fallbackOnEmpty: { type: "boolean", optional: true },
      joinType: { enum: ["inner", "left"], optional: true },
      limit: { type: "integer", optional: true },
      sort: { type: sortSchema, optional: true },
      detailedFilter: { type: "any[]", optional: true },
      detailedHaving: { type: "any[]", optional: true },
      display: {
        optional: true,
        oneOfType: [
          {
            type: { enum: ["values"] },
            labels: {
              enum: ["auto", "none", "inline", "above"],
              optional: true,
            },
          },
          {
            type: { enum: ["drillable-records"] },
            useFallbackAsLabel: {
              type: "boolean",
              optional: true,
              description:
                "Use the parent fallback column to label each linked record.",
            },
          },
          {
            type: { enum: ["timechart"] },
            dateCol: "string",
            renderStyle: {
              enum: ["scatter plot", "line", "smooth", "bars", "smooth-line"],
            },
            yAxis: {
              oneOfType: [
                { isCountAll: { enum: [true] } },
                {
                  isCountAll: { enum: [false] },
                  colName: "string",
                  funcName: {
                    enum: [
                      "$countAll",
                      "$count",
                      "$min",
                      "$max",
                      "$sum",
                      "$avg",
                    ],
                  },
                },
              ],
            },
          },
        ],
      },
    },
  },
});

export const tableColumnConfigFields = getColumnConfigFields(
  MAX_NESTED_JOIN_DEPTH,
);
