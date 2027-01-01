import type { WorkspaceTable } from "./loadGeneratedWorkspaces";
import { CHIP_COLOR_NAMES } from "@common/ColumnConfig/chipColors";
import type {
  TableColumn,
  TableWindowInsertModel,
} from "@common/DashboardTypes";
import { type DBSSchemaForInsert } from "@common/publishUtils";
import { MINI_BARCHART_COLOR } from "@common/ColumnConfig/COLOR_PALETTE";
import { isDefined, pickKeys } from "prostgles-types";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import {
  MAX_NESTED_JOIN_DEPTH,
  type ColumnConfig,
} from "@common/ColumnConfig/ColumnConfig";

export const loadGeneratedTable = (
  generatedWindow: Omit<TableWindowInsertModel, "id">,
  tables: WorkspaceTable[],
) => {
  const columns = generatedWindow.columns?.map((column) =>
    parseColumn(column, tables, generatedWindow.table_name),
  );
  const {
    sort,
    filter,
    filterOperand,
    quickFilterGroups,
    table_name,
    title,
    viewAs,
    showFilters,
  } = generatedWindow;
  const hasOptions =
    viewAs ||
    filterOperand !== undefined ||
    quickFilterGroups !== undefined ||
    showFilters !== undefined;
  return {
    type: "table",
    title,
    columns,
    filter,
    ...(hasOptions && {
      options: {
        ...(viewAs && { viewAs }),
        showFilters,
        filterOperand,
        quickFilterGroups,
      } satisfies WindowData<"table">["options"],
    }),
    sort: sort
      ?.map((s) => {
        const nestedCol = columns?.find((c) => c.name === s.key && c.nested);
        if (nestedCol) {
          return {
            ...s,
            key: `${s.key}.value`,
          };
        }
        return s;
      })
      .filter(isDefined),
    table_name,
  } satisfies Omit<DBSSchemaForInsert["windows"], "last_updated" | "user_id">;
};

const parseColumn = (
  column: TableColumn,
  tables: WorkspaceTable[],
  tableName: string,
  remainingJoinDepth = MAX_NESTED_JOIN_DEPTH,
): ColumnConfig => {
  const { computedConfig, nested } = column;
  if (nested && !remainingJoinDepth)
    throw new Error(
      `Nested column "${column.name}" exceeds the maximum join depth of ${MAX_NESTED_JOIN_DEPTH}`,
    );
  return {
    ...column,
    format:
      column.format?.type === "Media" ?
        { params: {}, ...column.format }
      : column.format,
    nested: nested && {
      path: nested.path,
      joinType: nested.joinType,
      fallbackColumn: nested.fallbackColumn,
      ...("limit" in nested && { limit: nested.limit }),

      display:
        "chart" in nested ?
          {
            dateCol: nested.chart.dateCol,
            type: "timechart",
            yAxis: nested.chart.yAxis,
            renderStyle: "smooth-line",
          }
        : nested.display,
      columns:
        "columns" in nested ?
          nested.columns.map((child) =>
            parseColumn(
              child,
              tables,
              nested.path.at(-1)!.table,
              remainingJoinDepth - 1,
            ),
          )
        : [],
    },
    computedConfig:
      computedConfig && parseComputedConfig(computedConfig, tables, tableName),
    show: column.show ?? true,
    style: parseColumnStyle(column.styling),
  };
};

const parseComputedConfig = (
  computedConfig: NonNullable<
    TableColumn["computedConfig"] | ColumnConfig["computedConfig"]
  >,
  tables: WorkspaceTable[],
  table_name: string,
) => {
  if ("funcDef" in computedConfig) return computedConfig;
  const table = tables.find((t) => t.name === table_name);
  const computedConfigColumn =
    computedConfig.aggregation !== "countAll" ?
      table?.columns.find((col) => col.name === computedConfig.column)
    : undefined;
  const colTypes = pickKeys(
    computedConfigColumn ??
      ({
        tsDataType: "string",
        udt_name: "int8",
      } as const),
    ["tsDataType", "udt_name"],
  );
  return {
    column: computedConfigColumn?.name,
    ...colTypes,
    funcDef: {
      key: "$" + computedConfig.aggregation,
      outType: colTypes,
      name: computedConfig.aggregation,
      label: computedConfig.aggregation.toUpperCase(),
      subLabel: "",
      isAggregate: true,
      isAllowedForColumn: true,
    },
  };
};

const parseColumnStyle = (
  styling: TableColumn["styling"],
): ColumnConfig["style"] => {
  if (styling?.type === "Barchart") {
    return {
      ...styling,
      barColor: styling.barColor ?? MINI_BARCHART_COLOR,
      textColor: styling.textColor ?? "var(--text-1)",
    };
  }
  if (styling?.type === "Scale") {
    return {
      ...styling,
      type: "Scale",
      minColor: styling.minColor ?? "var(--light-blue)",
      maxColor: styling.maxColor ?? "var(--blue)",
      textColor: styling.textColor ?? "var(--text-0)",
    };
  }
  if (styling?.type !== "conditional") return styling;
  return {
    type: "Conditional",
    column: styling.column,
    buttonVariant: styling.buttonVariant,
    fontWeight: styling.fontWeight,
    conditions: styling.conditions.map((condition) => {
      const style = CHIP_COLOR_NAMES[condition.chipColor];
      return {
        condition: condition.value,
        operator: condition.operator,
        textColor: style.textColor,
        chipColor: style.color,
      };
    }),
  };
};
