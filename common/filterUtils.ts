import {
  CORE_FILTER_TYPES,
  DATE_FILTER_TYPES,
  FTS_FILTER_TYPES,
  NUMERIC_FILTER_TYPES,
  TEXT_FILTER_TYPES,
} from "./filterOperators";
import {
  JOINED_FILTER_TYPES,
  type BaseFilter,
  type DetailedFilter as DashboardFilter,
  type DetailedFilterField,
  type DetailedFilterGroup,
  type FilterSearchColumn,
  type DetailedJoinedFilter as JoinedFilter,
} from "./DashboardTypes";
import {
  type ContextDataObject,
  type ContextValue,
  isObject,
} from "./publishUtils";
import type { SelectFunction } from "prostgles-types";

type AnyObject = Record<string, any>;

export const isDefined = <T>(v: T | undefined | void): v is T =>
  v !== undefined && v !== null;

export {
  CORE_FILTER_TYPES,
  DATE_FILTER_TYPES,
  FTS_FILTER_TYPES,
  GEO_FILTER_TYPES,
  NUMERIC_FILTER_TYPES,
  TEXT_FILTER_TYPES,
} from "./filterOperators";
export type { FilterType } from "./DashboardTypes";
export type { BaseFilter };
export { JOINED_FILTER_TYPES };
export type DetailedFilterBase = DetailedFilterField<SelectFunction>;
export type DetailedJoinedFilter = JoinedFilter<SelectFunction>;
export type DetailedFilter = DashboardFilter<SelectFunction>;
export type TermSearchColumn = FilterSearchColumn<SelectFunction>;
export type DetailedGroupFilter =
  { $and: DetailedFilter[] } | { $or: DetailedFilter[] };

export type ContextValueMapper = (contextValue: ContextValue) => unknown;

export const identityContextValue: ContextValueMapper = (contextValue) =>
  contextValue;

export const getContextValueMapper =
  (
    context: Record<string, Record<string, unknown> | undefined>,
  ): ContextValueMapper =>
  ({ objectName, objectPropertyName }) => {
    const value = context[objectName]?.[objectPropertyName];
    if (value === undefined) {
      throw new Error(
        `No context value available for ${objectName}.${objectPropertyName}`,
      );
    }
    return value;
  };

export const isJoinedFilter = (f: DetailedFilter): f is DetailedJoinedFilter =>
  Boolean(f.type && JOINED_FILTER_TYPES.includes(f.type as any));
export const isDetailedFilter = (f: DetailedFilter): f is DetailedFilterBase =>
  !isJoinedFilter(f);

type InfoType = "pg";
export const getFinalFilterInfo = (
  fullFilter?: GroupedDetailedFilter | DetailedFilter,
  context?: ContextDataObject,
  depth = 0,
  opts?: { for: InfoType },
): string => {
  const forPg = opts?.for === "pg";
  const filterToString = (filter: DetailedFilter): string | undefined => {
    if (filter.disabled || !Object.keys(filter).length) {
      return undefined;
    }
    if (filter.type === "$ST_DWithin") {
      const v = filter.value;
      if (forPg) {
        return `ST_DWithin(${filter.fieldName}, 'SRID=4326;POINT(${v.lng} ${v.lat})', ${v.distance})`;
      }
      return `${(v.distance / 1000).toFixed(3)}Km of ${v?.name ?? [v.lat, v.lng].join(", ")}`;
    }

    if (isJoinedFilter(filter)) {
      const path = filter.path
        .map((p) => (typeof p === "string" ? p : p.table))
        .join(" -> ");
      return `${filter.type === "$existsJoined" ? "Exists" : "Does not exist"} in ${path} where ${getFinalFilterInfo(filter.filter, context, depth + 2, opts)}`;
    }

    const dateOperator = DATE_FILTER_TYPES.find(
      ({ key }) => key === filter.type,
    );
    if (!forPg && dateOperator && filter.complexFilter?.type === "controlled") {
      const { comparator, otherField, argsLeftToRight } = filter.complexFilter;
      const reference =
        otherField ?
          ` ${argsLeftToRight ? "since" : "up to"} ${otherField}`
        : "";
      const value = String(getContextualValue(filter, { forInfoOnly: true }));
      return `${filter.fieldName} ${dateOperator.label}${reference} ${comparator} ${value}`;
    }

    const f = getFinalFilter(filter, {
      forInfoOnly: opts?.for ?? true,
    });
    if (!f) return undefined;

    const fieldNameAndOperator = Object.keys(f)[0];
    if (!fieldNameAndOperator) return undefined;
    if (fieldNameAndOperator === "$term_highlight") {
      const [fields, value, args] = f[fieldNameAndOperator];
      const { matchCase } = args;
      if (forPg) {
        return `(${fields.map((f: string) => `${f} ${matchCase ? "LIKE" : "ILIKE"} '%${value}%'`).join(" OR ")})`;
      }
      return `${fields} contain ${matchCase ? "(case sensitive)" : ""} ${value}`;
    }
    const filterOperator = [
      ...CORE_FILTER_TYPES,
      ...NUMERIC_FILTER_TYPES,
      ...TEXT_FILTER_TYPES,
      ...FTS_FILTER_TYPES,
    ].find(({ key }) => fieldNameAndOperator.endsWith(`.${key}`));
    const fieldName =
      filterOperator ?
        fieldNameAndOperator.slice(0, -filterOperator.key.length - 1)
      : fieldNameAndOperator;
    const operator = filterOperator?.label ?? "=";
    const value = f[fieldNameAndOperator];
    if ("fieldName" in filter && filter.contextValue?.objectName === "user") {
      return `${fieldName}::TEXT ${operator} ${value}`;
    }
    const valueStr =
      ["number", "boolean"].includes(typeof value) ? value
      : value === null ? `null`
      : value === undefined ? ``
      : typeof value === "string" ? `'${value}'`
      : JSON.stringify(value);
    return `${fieldName} ${operator} ${valueStr}`;
  };

  const result = "";
  if (fullFilter) {
    const isAnd = "$and" in fullFilter;
    if (isAnd || "$or" in fullFilter) {
      // @ts-ignore
      const finalFilters = fullFilter[isAnd ? "$and" : "$or"]
        .map((f: any) => getFinalFilterInfo(f, context, depth + 1, opts))
        .filter(isDefined)
        .filter((v: string) => v.trim().length);
      const finalFilterStr = finalFilters.join(isAnd ? " AND " : " OR ");
      return finalFilters.length > 1 && depth > 0 ?
          `( ${finalFilterStr} )`
        : finalFilterStr;
    }

    return filterToString(fullFilter) ?? "";
  }

  return result;
};

export const getContextualValue = (
  f: DetailedFilterBase,
  { forInfoOnly, contextValueMapper }: GetFinalFilterOpts = {},
): any => {
  if (f.contextValue) {
    if (forInfoOnly) {
      const { objectName, objectPropertyName } = f.contextValue;
      const objPath = `${objectName}.${objectPropertyName}`;
      // if (forInfoOnly === "pg") {
      //   if (objectName === "user") {
      //     return `prostgles.user('${objectPropertyName}')`;
      //   }
      //   return `current_setting('${objPath}')`;
      // }
      return `{{${objPath}}}`;
    }
    return (contextValueMapper ?? identityContextValue)(f.contextValue);
  }

  return { ...f }.value;
};

type GetFinalFilterOpts = {
  forInfoOnly?: boolean | InfoType;
  columns?: string[];
  contextValueMapper?: ContextValueMapper;
};
export const getFinalFilter = (
  detailedFilter: DetailedFilter | GroupedDetailedFilter,
  opts?: GetFinalFilterOpts,
): AnyObject | undefined => {
  const { forInfoOnly = false } = opts ?? {};

  if ("$and" in detailedFilter || "$or" in detailedFilter) {
    const filter = flattenGroupedFilter(detailedFilter);
    const isAnd = "$and" in filter;
    const filters = isAnd ? filter.$and : filter.$or;
    return {
      [isAnd ? "$and" : "$or"]: filters
        .map((filter) => getFinalFilter(filter, opts))
        .filter(isDefined),
    };
  }

  if (detailedFilter.disabled) return undefined;

  if ("path" in detailedFilter) {
    const filter = getFinalFilter(detailedFilter.filter, {
      ...opts,
      columns: undefined,
    });
    if (!filter) return undefined;
    return {
      [detailedFilter.type]: { path: detailedFilter.path, filter },
    };
  }

  const checkFieldname = (f: string, columns?: string[]) => {
    if (columns?.length && !columns.includes(f)) {
      throw new Error(
        `${f} is not a valid field name. \nExpecting one of: ${columns.join(", ")}`,
      );
    }

    return f;
  };

  const getFilter = (
    f: DetailedFilterBase,
    columns?: string[],
  ): Record<string, any> | undefined => {
    const parsedContextValue = getContextualValue(f, opts);
    const fieldName = checkFieldname(f.fieldName, columns);

    if (
      (f.type === "$in" || f.type === "$nin") &&
      parsedContextValue === undefined
    ) {
      return undefined;
    }

    if (
      FTS_FILTER_TYPES.some((fts) => fts.key === f.type) &&
      "fieldName" in f
    ) {
      const fieldName = checkFieldname(f.fieldName, opts?.columns);
      const { ftsFilterOptions } = f;
      return {
        [`${fieldName}.${f.type}`]: [
          ...(ftsFilterOptions ? [ftsFilterOptions.lang] : []),
          getContextualValue(f, opts),
        ],
      };
    } else if (f.type === "$term_highlight") {
      const { matchCase = false } = f;
      if (f.searchColumns) {
        return {
          $or: f.searchColumns.map((column) => {
            const { name, path, filter, expression, mappedKeys } = column;
            const columnFilter: DetailedFilterBase = {
              ...f,
              fieldName: name,
              searchColumns: undefined,
              ...(expression && {
                type: matchCase ? "$like" : "$ilike",
                value: `%${parsedContextValue}%`,
                complexFilter: { type: "$filter", leftExpression: expression },
              }),
            };
            const match: DetailedFilterBase | GroupedDetailedFilter =
              mappedKeys?.length ?
                {
                  $or: [
                    columnFilter,
                    { fieldName: name, type: "$in", value: mappedKeys },
                  ],
                }
              : columnFilter;
            return getFinalFilter(
              path ?
                {
                  type: "$existsJoined",
                  path,
                  filter: { $and: [...(filter ?? []), match] },
                }
              : match,
              opts,
            );
          }),
        };
      }
      const fieldName =
        f.fieldName ? checkFieldname(f.fieldName, opts?.columns) : "*";
      return {
        $term_highlight: [
          [fieldName],
          getContextualValue(f, opts),
          { matchCase, edgeTruncate: 30, returnType: "boolean" },
        ],
      };
    } else if (f.type == "$ST_DWithin") {
      return {
        $filter: [{ $ST_DWithin: [fieldName, { ...parsedContextValue }] }],
      };
    } else if (
      f.complexFilter ||
      f.type?.startsWith("$age") ||
      f.type === "$duration"
    ) {
      const isAgeOrDuration =
        f.type?.startsWith("$age") || f.type === "$duration";
      if (isAgeOrDuration) {
        if (f.complexFilter && f.complexFilter.type !== "controlled") {
          throw new Error(
            "Only controlled complex filters are allowed for age and duration filters",
          );
        }
        const {
          comparator,
          argsLeftToRight = true,
          otherField,
        } = f.complexFilter ?? {};

        const filterArgs =
          f.type === "$age" ?
            [fieldName]
          : [fieldName, otherField].filter(isDefined);

        if (!argsLeftToRight) filterArgs.reverse();
        return {
          $filter: [
            { [f.type === "$ageNow" ? "$ageNow" : "$age"]: filterArgs },
            comparator,
            parsedContextValue,
          ],
        };
      } else if (f.complexFilter) {
        if (f.complexFilter.type !== "$filter") {
          throw new Error("Unexpected complex filter");
        }

        return {
          $filter: [f.complexFilter.leftExpression, f.type, parsedContextValue],
        };
      }
    }
    if (f.type === "not null") {
      return {
        [fieldName + ".<>"]: null,
      };
    }
    if (f.type === "null") {
      return {
        [fieldName]: null,
      };
    }
    return {
      [[fieldName, f.type === "=" ? null : f.type].filter((v) => v).join(".")]:
        parsedContextValue,
    };
  };

  return getFilter(detailedFilter, opts?.columns);
};

export const simplifyFilter = (f: AnyObject | undefined) => {
  let result = f;
  if (result) {
    while (
      (result &&
        "$and" in result &&
        Array.isArray(result.$and) &&
        result.$and.length < 2) ||
      (result &&
        "$or" in result &&
        Array.isArray(result.$or) &&
        result.$or.length < 2)
    ) {
      if (result.$and) result = result.$and?.[0] ?? {};
      else if (result.$or) result = result.$or?.[0] ?? {};
    }
    result ??= {};
  }

  return result;
};

export const getSmartGroupFilter = (
  detailedFilter: (DetailedFilter | GroupedDetailedFilter)[] = [],
  extraFilters?: { detailed?: DetailedFilter[]; filters?: AnyObject[] },
  operand?: "and" | "or",
): AnyObject => {
  const filterItems = detailedFilter
    .concat(extraFilters?.detailed ?? [])
    .map((f) => getFinalFilter(f))
    .concat(extraFilters?.filters ?? []);

  const result = simplifyFilter({
    [`$${operand || "and"}`]: filterItems.filter(isDefined),
  });

  return result ?? {};
};

export const getTableFilterFromDetailedGroupFilter = (
  filter: DetailedFilter | GroupedDetailedFilter,
): AnyObject => {
  const detailedGroupFilter =
    "$and" in filter || "$or" in filter ? flattenGroupedFilter(filter) : filter;
  const [operand, filterItems] =
    "$and" in detailedGroupFilter ? ["and" as const, detailedGroupFilter.$and]
    : "$or" in detailedGroupFilter ? ["or" as const, detailedGroupFilter.$or]
    : ["and" as const, [detailedGroupFilter] as DetailedFilter[]];
  return getSmartGroupFilter(filterItems, undefined, operand);
};

export type GroupedDetailedFilter = DetailedFilterGroup<SelectFunction>;

export const flattenGroupedFilter = (
  filter: GroupedDetailedFilter,
): GroupedDetailedFilter => {
  const isAnd = "$and" in filter;
  const conditions = isAnd ? filter.$and : filter.$or;
  const filters = conditions.flatMap(
    (condition): (DetailedFilter | GroupedDetailedFilter)[] => {
      if (!("$and" in condition || "$or" in condition)) return [condition];
      const group = flattenGroupedFilter(condition);
      if (isAnd && "$and" in group) return group.$and;
      if (!isAnd && "$or" in group) return group.$or;
      return [group];
    },
  );
  return isAnd ? { $and: filters } : { $or: filters };
};

const getDetailedFilterFromTableFilter = (
  tableFilter: AnyObject,
): DetailedFilter | GroupedDetailedFilter => {
  if (!isObject(tableFilter)) throw new Error("Expected a filter object");
  const filters = Object.entries(tableFilter).flatMap(
    ([key, value]): (DetailedFilter | GroupedDetailedFilter)[] => {
      if ((key === "$and" || key === "$or") && Array.isArray(value)) {
        const filters = value.map(getDetailedFilterFromTableFilter);
        return [key === "$and" ? { $and: filters } : { $or: filters }];
      }
      if (key === "$filter" && Array.isArray(value) && value.length === 3) {
        const ageFilter = getDetailedAgeFilter(value);
        if (ageFilter) {
          return [ageFilter];
        }
      }
      if (
        (key === "$existsJoined" || key === "$notExistsJoined") &&
        isObject(value)
      ) {
        if (
          Array.isArray(value.path) &&
          value.path.every(isJoinStep) &&
          isObject(value.filter)
        ) {
          const filter = getDetailedFilterFromTableFilter(value.filter);
          return [
            {
              type: key,
              path: value.path,
              filter: "path" in filter ? { $and: [filter] } : filter,
            },
          ];
        }
        return Object.entries(value).map(([tableName, filter]) => ({
          type: key,
          path: [tableName],
          filter: getDetailedGroupFilterFromTableFilter(filter),
        }));
      }
      if (key.startsWith("$")) throw new Error(`Unsupported filter: ${key}`);
      const operators = [
        ...CORE_FILTER_TYPES,
        ...TEXT_FILTER_TYPES,
        ...NUMERIC_FILTER_TYPES,
      ];
      const suffix = operators.find(({ key: operator }) =>
        key.endsWith(`.${operator}`),
      );
      if (suffix) {
        return [
          {
            fieldName: key.slice(0, -suffix.key.length - 1),
            type: suffix.key,
            value,
          },
        ];
      }
      if (isObject(value)) {
        if (!Object.keys(value).length)
          throw new Error("Empty filter operator");
        return Object.entries(value).map(([operator, operand]) => {
          const type = operators.find(({ key }) => key === operator)?.key;
          if (!type)
            throw new Error(`Unsupported filter operator: ${operator}`);
          return { fieldName: key, type, value: operand };
        });
      }
      return [{ fieldName: key, type: "=", value }];
    },
  );
  const [firstFilter] = filters;
  return filters.length === 1 && firstFilter ? firstFilter : { $and: filters };
};
export const getDetailedGroupFilterFromTableFilter = (
  tableFilter: AnyObject,
): GroupedDetailedFilter => {
  const filter = getDetailedFilterFromTableFilter(tableFilter);
  return "$and" in filter || "$or" in filter ? filter : { $and: [filter] };
};

const isJoinStep = (
  step: unknown,
): step is DetailedJoinedFilter["path"][number] =>
  typeof step === "string" ||
  (isObject(step) && typeof step.table === "string");

const getDetailedAgeFilter = ([expression, comparator, value]: unknown[]):
  DetailedFilterBase | undefined => {
  if (
    !isObject(expression) ||
    typeof comparator !== "string" ||
    typeof value !== "string"
  ) {
    return;
  }
  const [type, ...others] = Object.keys(expression);
  if (others.length || (type !== "$age" && type !== "$ageNow")) {
    return;
  }
  const args: unknown = expression[type];
  if (
    !Array.isArray(args) ||
    args.length !== 1 ||
    typeof args[0] !== "string"
  ) {
    return;
  }
  return {
    fieldName: args[0],
    type,
    value,
    complexFilter: {
      type: "controlled",
      funcName: type,
      argsLeftToRight: true,
      comparator,
    },
  };
};
