import { getSmartGroupFilter, type DetailedFilter } from "@common/filterUtils";
import { isObject } from "@common/publishUtils";
import {
  _PG_numbers,
  type AnyObject,
  type ValidatedColumnInfo,
} from "prostgles-types";
import { getValueAsText } from "@components/SearchList/SearchListContent";
import { getSearchHighlight } from "./getSearchHighlight";
import {
  getMappedMatches,
  type SmartSearchColumn,
} from "./getSmartSearchColumns";
import type { Prgl } from "src/App";
import type { DBSchemaTableWJoins } from "src/dashboard/Dashboard/dashboardUtils";
import type { ColumnConfig } from "@common/ColumnConfig/ColumnConfig";
import {
  getComputedColumnSelect,
  getTableSelect,
} from "../../W_Table/tableUtils/getTableSelect";

type Args = {
  searchColumn: SmartSearchColumn;
  term: string;
  matchCase: boolean;
  db: Prgl["db"];
  detailedFilter: DetailedFilter[];
  extraFilters: AnyObject[] | undefined;
  column?: string | ColumnConfig | undefined;
  selectedColumns: ColumnConfig[] | undefined;
  tables: DBSchemaTableWJoins[];
};
export type SmartSearchResultRows = (AnyObject & {
  prgl_term_highlight: Record<string, (string | string[])[]> | null;
})[];

export const getSmartSearchRows = async (
  args: Args,
): Promise<SmartSearchResultRows> => {
  const {
    db,
    searchColumn: { name, expression, mapping, tableName, info: columnInfo },
    matchCase,
    term,
    detailedFilter,
    extraFilters,
    column,
    selectedColumns,
    tables,
  } = args;
  const computedConfig = isObject(column) ? column.computedConfig : undefined;
  const computedExpression =
    expression ?? (computedConfig && getComputedColumnSelect(computedConfig));
  const isAggregate = !!computedConfig?.funcDef.isAggregate;
  const highlightLocally = Boolean(computedExpression || mapping);
  const skipRawSearch =
    (columnInfo.tsDataType === "number" && /[a-z]/i.test(term)) ||
    isFruitlessSearch(term, columnInfo);
  const { prefix, substring } = getMappedMatches(mapping, term, matchCase);
  if (skipRawSearch && !prefix.length && !substring.length) {
    return [];
  }

  let select: AnyObject =
    highlightLocally ?
      { [name]: computedExpression ?? 1 }
    : {
        prgl_term_highlight: {
          $term_highlight: [
            [name],
            term,
            { matchCase, edgeTruncate: 30, returnType: "object" },
          ],
        },
        ...(column && { [isObject(column) ? column.name : column]: 1 }),
      };
  if (computedConfig && selectedColumns) {
    const { select: fullSelect } = await getTableSelect(
      { table_name: tableName, columns: selectedColumns },
      tables,
      db,
      {},
      true,
    );
    select = { ...fullSelect, ...select };
  }

  const like = (pattern: string, exclude = false) => {
    const operator = `$${exclude ? "n" : ""}${matchCase ? "" : "i"}like`;
    return computedExpression ?
        { $filter: [computedExpression, operator, pattern] }
      : { [name]: { [operator]: pattern } };
  };
  const getSearchFilters = (matchStart: boolean, keys: string[]) => {
    if (!term) {
      return [];
    }
    if (isAggregate) {
      return [{ [name]: term }];
    }
    const mappedFilter = { [name]: { $in: keys } };
    if (skipRawSearch) {
      return [mappedFilter];
    }
    const rawFilter =
      matchStart ? like(`${term}%`)
      : highlightLocally ? like(`%${term}%`)
      : {
          $term_highlight: [
            [name],
            term,
            { matchCase, edgeTruncate: 30, returnType: "boolean" },
          ],
        };
    const match = keys.length ? { $or: [rawFilter, mappedFilter] } : rawFilter;
    if (matchStart) {
      return [match];
    }
    /* A title and its stored value can match in different passes. */
    return [
      match,
      like(`${term}%`, true),
      ...(prefix.length ? [{ [name]: { $nin: prefix } }] : []),
    ];
  };

  const filters = [
    ...(extraFilters ?? []),
    ...(detailedFilter.length ? [getSmartGroupFilter(detailedFilter)] : []),
  ];
  const getRows = async (
    matchStart: boolean,
    limit: number,
  ): Promise<AnyObject[]> => {
    const keys = matchStart ? prefix : substring;
    if (skipRawSearch && !keys.length) {
      return [];
    }
    const searchFilters = getSearchFilters(matchStart, keys);
    const filter = {
      $and: isAggregate ? filters : [...filters, ...searchFilters],
    };
    return (
      (await db[tableName]?.find?.(filter, {
        select,
        limit,
        having: isAggregate ? { $and: searchFilters } : undefined,
        groupBy: !columnInfo.is_pkey && columnInfo.udt_name !== "uuid",
      })) ?? []
    );
  };

  const limit = 3;
  const items = await getRows(true, limit);
  if (term && items.length < limit && !isAggregate) {
    items.push(...(await getRows(false, limit - items.length)));
  }
  return items.map((row) => {
    if (!highlightLocally) {
      return { ...row, prgl_term_highlight: row.prgl_term_highlight };
    }
    const value = getValueAsText(row[name]) ?? "";
    const title =
      mapping && Object.hasOwn(mapping, value) && mapping[value]?.title;
    const text = title && title !== value ? `${title} (${value})` : value;
    return {
      ...row,
      prgl_term_highlight: {
        [name]: getSearchHighlight(text, term, matchCase),
      },
    };
  });
};

/**
 * Check if search is pointless. For example if searching for a characters in a numeric column
 */
const isFruitlessSearch = (
  term: string,
  columnInfo: Pick<ValidatedColumnInfo, "udt_name"> | undefined,
) => {
  if (!columnInfo) return false;
  const isNumeric = _PG_numbers.some((v) => v === columnInfo.udt_name);
  if (isNumeric) {
    /** Is searching for negative numbers */
    if (term === "-") {
      return false;
    }
    const isInteger = ["int2", "int4", "int8"].includes(columnInfo.udt_name);
    const termAsNumber = Number(term);
    if (isInteger) {
      if (!Number.isInteger(termAsNumber)) {
        return true;
      }
    } else {
      /** Is searching for fractional numbers */
      if (term === ".") {
        return false;
      }
      if (!Number.isFinite(termAsNumber)) {
        return true;
      }
    }
  }

  const isDate =
    columnInfo.udt_name.startsWith("timestamp") ||
    columnInfo.udt_name === "date";
  if (isDate) {
    const containsOnlyNumbersOrSymbols = term
      .split("")
      .every((c) => !isNaN(Number(c)) || c === "-" || c === ":" || c === " ");
    if (containsOnlyNumbersOrSymbols) {
      return false;
    }
    const english = new Intl.DateTimeFormat("en", { weekday: "long" });
    const englishFormatter = {
      weekDay: new Intl.DateTimeFormat("en", { weekday: "long" }),
      month: new Intl.DateTimeFormat("en", { month: "long" }),
    };
    const clientFormatter = {
      weekDay: new Intl.DateTimeFormat(navigator.language, { weekday: "long" }),
      month: new Intl.DateTimeFormat(navigator.language, { month: "long" }),
    };
    const weekdays = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(2024, 0, i + 1);
      return [
        englishFormatter.weekDay.format(date),
        clientFormatter.weekDay.format(date),
      ];
    }).flat();
    const months = Array.from({ length: 12 }, (_, i) => {
      const date = new Date(2024, i, 1);
      return [
        englishFormatter.month.format(date),
        clientFormatter.month.format(date),
      ];
    }).flat();
    if (
      ![...weekdays, ...months].some((name) =>
        name.toLowerCase().includes(term.toLowerCase()),
      )
    ) {
      return true;
    }
  }
};
const testCases: {
  term: string;
  columnInfo: Pick<ValidatedColumnInfo, "udt_name">;
  expected: boolean;
}[] = [
  {
    term: "1",
    columnInfo: { udt_name: "int4" },
    expected: false,
  },
  {
    term: "1.1",
    columnInfo: { udt_name: "int4" },
    expected: true,
  },
  {
    term: "1.1",
    columnInfo: { udt_name: "float4" },
    expected: false,
  },
  {
    term: "jebruary",
    columnInfo: { udt_name: "date" },
    expected: true,
  },
  {
    term: "february",
    columnInfo: { udt_name: "date" },
    expected: false,
  },
];
testCases.forEach(({ term, columnInfo, expected }) => {
  const actual = isFruitlessSearch(term, columnInfo) ?? false;
  if (actual !== expected) {
    console.error("isFruitlessSearch failed", {
      term,
      columnInfo,
      expected,
      actual,
    });
    throw new Error("isFruitlessSearch failed");
  }
});
