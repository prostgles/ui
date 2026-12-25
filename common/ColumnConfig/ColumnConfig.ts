import type { UserColumnFormat } from "../columnDisplayFormat.schema";
import type { COLUMN_BUTTON_VARIANTS } from "../DashboardTypes";
import type { DetailedFilter, GroupedDetailedFilter } from "../filterUtils";
import type { InternalColumnFormat } from "../managedTableSchema";
import type { ParsedJoinPath, ValidatedColumnInfo } from "prostgles-types";
import type {
  ConditionalStyle,
  ConditionalStyleIcons,
  FixedStyle,
  ScaleStyle,
  BarchartStyle,
} from "./columnStyleTypes";
import type { FuncDef, FunctionArgs } from "./FUNCTIONS";
import type {
  TIMECHART_STAT_TYPES,
  TimechartRenderStyle,
} from "./timechartConstants";

export type ColumnConfigChart = {
  type: "timechart";
  dateCol: string;
  renderStyle: TimechartRenderStyle | "smooth-line";
  yAxis:
    | {
        isCountAll: false;
        colName: string;
        funcName: (typeof TIMECHART_STAT_TYPES)[number]["func"];
      }
    | {
        isCountAll: true;
      };
};
export type NestedColumn<C extends ColumnConfig | ColumnConfigWithInfo> = Omit<
  C,
  "nested"
> & { nested?: never };

export type ColumnConfigNested<C extends ColumnConfig = ColumnConfig> = C & {
  nested: NonNullable<C["nested"]>;
};

export type ColumnStyle = (
  | { type?: "None" }
  | ConditionalStyle
  | ConditionalStyleIcons
  | FixedStyle
  | ScaleStyle
  | BarchartStyle
) & {
  fontWeight?: "normal" | "bold";
  /** Colours come from the same fixed/conditional style as plain values. */
  buttonVariant?: (typeof COLUMN_BUTTON_VARIANTS)[number];
};

export type NestedDisplay =
  | { type: "values"; labels?: "auto" | "none" | "inline" | "above" }
  /** Each linked row is a button that opens its record. */
  | { type: "drillable-records"; useFallbackAsLabel?: boolean }
  | ColumnConfigChart;

/* Matches the Prostgles Server default for joined selects per branch. */
export const MAX_NESTED_JOIN_DEPTH = 4;

export type NestedColumnConfig = {
  path: ParsedJoinPath[];
  columns: ColumnConfig[];
  /** Parent-table column to display when the join returns no rows. */
  fallbackColumn?: string;
  /** Also use the fallback when all displayed values are null or empty strings. */
  fallbackOnEmpty?: boolean;
  joinType?: "inner" | "left";
  limit?: number;
  sort?: ColumnSort;
  detailedFilter?: DetailedFilter[];
  detailedHaving?: DetailedFilter[];
  /** Defaults to values, with labels omitted for a single shown column. */
  display?: NestedDisplay;
};

export type ColumnConfig = {
  idx?: number;
  name: string;
  show?: boolean;
  width?: number;
  label?: string;
  nested?: NestedColumnConfig;
  style?: ColumnStyle;
  format?: UserColumnFormat;
  /** Opens the records behind a nested value, or groups a linked row's drillable values. */
  display?: "drillable-records";
  computedConfig?: ComputedColumnConfig;
};

export type ComputedColumnConfig = Pick<
  ValidatedColumnInfo,
  "tsDataType" | "udt_name"
> & {
  /**
   * If true then this (name === computedConfig.column) represents an actual column and should not be removed
   */
  isColumn?: boolean;

  funcDef: Omit<FuncDef, "outType">;

  /**
   * Undefined for functions that don't need any columns
   */
  column: string | undefined;
  args?: FunctionArgs;
  aggregateOptions?: AggregateOptions;
};

export type ColumnSortSQL = {
  key: string | number;
  asc?: boolean | null;
  nulls?: "first" | "last" | null;
  nullEmpty?: boolean;
};
export type ColumnSort = Omit<ColumnSortSQL, "key"> & {
  key: string;
};

export type AggregateOptions = {
  filter?: GroupedDetailedFilter;
  orderBy?: ColumnSort;
};

export type ColumnConfigWithInfo = Omit<ColumnConfig, "nested"> & {
  defaultRenderAs?: InternalColumnFormat;
  /** Resolved table defaults, used to persist only dashboard overrides. */
  defaultConfig?: ColumnConfig;
  /** Defined for plain columns and for computed columns that target a specific table column */
  info?: ValidatedColumnInfo & {
    defaultRenderAs?: InternalColumnFormat;
  };
  /** Selectable parent field used for the linked column's fallback value. */
  fallbackColumn?: ColumnConfigWithInfo;
  nested?: Omit<NonNullable<ColumnConfig["nested"]>, "columns"> & {
    columns: ColumnConfigWithInfo[];
  };
} & Pick<ValidatedColumnInfo, "udt_name" | "tsDataType">;
