import { getSmartGroupFilter } from "@common/filterUtils";
import type { AnyObject, Select } from "prostgles-types";
import type { Prgl } from "src/App";
import { isEmpty } from "../../../utils/utils";
import type { DBSchemaTableWJoins } from "../../Dashboard/dashboardUtils";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import {
  getDesiredTimeChartBinSize,
  getTimeChartMinMax,
} from "../../W_TimeChart/fetchData/getTimeChartLayersWithBins";
import { getTimeChartSelectParams } from "../../W_TimeChart/fetchData/getTimeChartSelectParams";
import {
  getColumnFormat,
  getFormatColumnSelect,
} from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";
import { getParentTableJoinColumnNames } from "../ColumnMenu/ColumnDisplayFormat/getLinkedRecordsFilter";
import {
  MAX_NESTED_JOIN_DEPTH,
  type ColumnConfigNested,
} from "@common/ColumnConfig/ColumnConfig";
import type { ColumnConfigWithInfo } from "@common/ColumnConfig/ColumnConfig";
import {
  fetchChartRangeValues,
  type ChartValues,
  type ColumnChartRanges,
} from "./fetchChartRangeValues";
import { getColumnsWithInfoAndWidth } from "./getColumnsWithInfoAndWidth";
import { excludeFkeyActions } from "./excludeFkeyActions";
import { getComputedColumnSelect } from "./getComputedColumnSelect";
import { getTableRowIdentityColumns } from "../ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";

export { getComputedColumnSelect } from "./getComputedColumnSelect";

export const getTableSelect = async (
  w: Pick<WindowData<"table">, "columns" | "table_name"> &
    Partial<Pick<WindowData<"table">, "options">>,
  tables: DBSchemaTableWJoins[],
  db: Prgl["db"],
  filter: AnyObject,
  withoutData = false,
  methods: Prgl["methods"] = {},
  resolved?: { columns: ColumnConfigWithInfo[]; joinDepth: number },
): Promise<{ barchartVals: ChartValues; select: AnyObject }> => {
  const select: AnyObject = {};

  const barchartVals: ChartValues = new Map();
  const table = tables.find((t) => t.name === w.table_name);
  if (!table) throw "Table not found";
  const fullColumns = excludeFkeyActions(
    resolved?.columns ?? getColumnsWithInfoAndWidth(tables, w),
    table,
    methods,
  );
  const joinDepth = resolved?.joinDepth ?? 0;

  await Promise.all(
    fullColumns.map(async (c) => {
      if (!c.show) {
        return;
      }

      if (c.computedConfig) {
        select[c.name] = getComputedColumnSelect(c.computedConfig);
      } else if (c.nested) {
        const nestedSel = await getNestedColumnSelect(
          { ...c, nested: c.nested },
          db,
          tables,
          withoutData,
          methods,
          joinDepth + 1,
        );
        if (nestedSel) {
          if (nestedSel.chartRanges)
            barchartVals.set(c.name, nestedSel.chartRanges);
          select[c.name] = nestedSel.select;
        }
      } else if (
        c.format?.type !== "Action" &&
        c.format?.type !== "ActionColumns"
      ) {
        select[c.name] = 1;
      }
    }),
  );

  Object.entries(
    getRequiredTableSelect(fullColumns, table, tables, {
      methods,
      viewAs: w.options?.viewAs,
      allowJoins: joinDepth < MAX_NESTED_JOIN_DEPTH,
    }),
  ).forEach(([columnName, requiredColumnSelect]) => {
    /* A raw dependency must not replace an existing computed expression. */
    if (requiredColumnSelect === 1 && select[columnName]) return;
    select[columnName] = requiredColumnSelect;
  });

  await Promise.all(
    fullColumns.map(async (c) => {
      const { findOne } = db[w.table_name] ?? {};
      if (!findOne || (joinDepth && !c.nested)) {
        return;
      }
      const chartValues = await fetchChartRangeValues({
        findOne,
        column: c,
        select,
        filter,
        withoutData,
      });
      if (!chartValues) return;
      const nestedRanges = barchartVals.get(c.name);
      if (nestedRanges?.type === "nested" && chartValues.type === "nested") {
        chartValues.children.forEach((range, key) =>
          nestedRanges.children.set(key, range),
        );
      } else {
        barchartVals.set(c.name, chartValues);
      }
    }),
  );

  return { barchartVals, select };
};

export const getRequiredTableSelect = (
  columns: ColumnConfigWithInfo[],
  table: DBSchemaTableWJoins,
  tables: DBSchemaTableWJoins[],
  {
    methods = {},
    viewAs,
    allowJoins = true,
  }: {
    methods?: Prgl["methods"];
    viewAs?: NonNullable<WindowData<"table">["options"]>["viewAs"];
    allowJoins?: boolean;
  } = {},
): Select => {
  const select: AnyObject = {};
  const shownColumns = columns.filter((column) => column.show);
  const hasAggregates = shownColumns.some(
    (column) => column.computedConfig?.funcDef.isAggregate,
  );
  const selectableColumnNames = new Set(
    table.columns
      .filter((column) => column.select)
      .map((column) => column.name),
  );
  const addColumn = (columnName: string | undefined) => {
    if (columnName && selectableColumnNames.has(columnName)) {
      select[columnName] ??= 1;
    }
  };

  /* Row editing needs stable keys even when they are hidden. */
  if (!hasAggregates) {
    getTableRowIdentityColumns(
      table,
      columns.map((column) => ({ ...column, show: true })),
    ).forEach(({ name }) => addColumn(name));
    if (viewAs?.type === "card") {
      addColumn(viewAs.cardGroupBy);
      addColumn(viewAs.cardOrderBy);
    }
  }

  shownColumns.forEach((column) => {
    const format = getColumnFormat(column);
    if (
      hasAggregates &&
      // Computed-column dependencies must not introduce extra grouping keys.
      (column.computedConfig ||
        format?.type === "Action" ||
        format?.type === "ActionColumns" ||
        (format?.type === "Internal" &&
          format.params.component === "ActionColumns"))
    )
      return;
    if (!column.nested) {
      Object.assign(
        select,
        getFormatColumnSelect({ column, table, tables, methods, allowJoins }),
      );
      addColumn(
        column.style?.type === "Conditional" ? column.style.column : undefined,
      );
      if (
        column.style?.type === "Barchart" &&
        column.style.range &&
        !hasAggregates
      ) {
        for (const bound of Object.values(column.style.range)) {
          if (typeof bound !== "number") addColumn(bound.column);
        }
      }
    }
    addColumn(column.nested?.fallbackColumn);
    getParentTableJoinColumnNames(column, table).forEach(addColumn);
  });

  return select;
};

const getNestedColumnSelect = async (
  parentColumn: Pick<
    ColumnConfigNested<ColumnConfigWithInfo>,
    "nested" | "style" | "width"
  >,
  db: Prgl["db"],
  tables: DBSchemaTableWJoins[],
  withoutData: boolean,
  methods: Prgl["methods"],
  joinDepth: number,
): Promise<
  { select: AnyObject; chartRanges: ColumnChartRanges | undefined } | undefined
> => {
  let nestedSelect: AnyObject = {};
  let chartRanges: ColumnChartRanges | undefined;
  const display = parentColumn.nested.display;

  const nestedTable = tables.find(
    (table) => table.name === parentColumn.nested.path.at(-1)?.table,
  );
  if (!nestedTable) throw "Nested table not found";

  const filter = getSmartGroupFilter(
    parentColumn.nested.detailedFilter,
    undefined,
    "and",
  );

  if (display?.type === "timechart") {
    const targetTableHandler = db[nestedTable.name]!;
    const dateExtent =
      withoutData ?
        { min: new Date(), max: new Date() }
      : await getTimeChartMinMax(targetTableHandler, {}, display.dateCol);

    chartRanges = {
      type: "date",
      range: { min: +dateExtent.min, max: +dateExtent.max },
    };
    const { bin } =
      withoutData ?
        { bin: "day" as const }
      : getDesiredTimeChartBinSize({
          dataExtent: {
            minDate: dateExtent.min,
            maxDate: dateExtent.max,
          },
          manualBinSize: undefined,
          pxPerPoint: 5,
          viewPortExtent: undefined,
          width: parentColumn.width ?? 100,
        });
    nestedSelect = getTimeChartSelectParams({
      bin,
      dateColumn: display.dateCol,
      groupByColumn: undefined,
      statType:
        !display.yAxis.isCountAll ?
          {
            funcName: display.yAxis.funcName,
            numericColumn: display.yAxis.colName,
          }
        : undefined,
    }).select;
  } else {
    const childQuery = await getTableSelect(
      { columns: parentColumn.nested.columns, table_name: nestedTable.name },
      tables,
      db,
      filter,
      withoutData,
      methods,
      { columns: parentColumn.nested.columns, joinDepth },
    );
    nestedSelect = childQuery.select;
    if (childQuery.barchartVals.size)
      chartRanges = { type: "nested", children: childQuery.barchartVals };
  }

  const conditionColumn =
    parentColumn.style?.type === "Conditional" && parentColumn.style.column;
  if (
    display?.type === "drillable-records" &&
    conditionColumn &&
    nestedTable.columns.some(
      (column) => column.name === conditionColumn && column.select,
    )
  ) {
    nestedSelect[conditionColumn] ??= 1;
  }
  if (isEmpty(nestedSelect)) return undefined;

  const limit =
    (
      display?.type === "drillable-records" &&
      parentColumn.nested.limit !== undefined
    ) ?
      parentColumn.nested.limit + 1
    : parentColumn.nested.limit;

  const having = getSmartGroupFilter(
    parentColumn.nested.detailedHaving,
    undefined,
    "and",
  );
  return {
    chartRanges,
    select: {
      [parentColumn.nested.joinType === "inner" ? "$innerJoin" : "$leftJoin"]:
        parentColumn.nested.path,
      limit,
      select: nestedSelect,
      orderBy: parentColumn.nested.sort && [parentColumn.nested.sort],
      filter,
      having,
    },
  };
};
