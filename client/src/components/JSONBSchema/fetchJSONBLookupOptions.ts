import {
  getKeys,
  isDefined,
  isObject,
  pickKeys,
  type AnyObject,
  type JSONB,
} from "prostgles-types";
import type { Prgl } from "../../App";
import type { DBSchemaTableWJoins } from "../../dashboard/Dashboard/dashboardUtils";
import {
  fetchSearchResults,
  getBestTextColumns,
  getLookupSearchFilter,
  OPTIONS_LIMIT,
} from "../../dashboard/SmartForm/SmartFormField/fetchForeignKeyOptions";
import { getTableRowIdentityColumns } from "../../dashboard/W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import type { FullOption, OptionKey } from "../Select/Select";
import type { LookupOptions } from "../Select/LookupSelect";

type LookupOption = FullOption<OptionKey> & { row: AnyObject | undefined };

export const fetchJSONBLookupOptions = async ({
  db,
  table,
  schema,
  value,
  term,
}: Pick<Prgl, "db"> & {
  table: DBSchemaTableWJoins | undefined;
  schema: JSONB.RowLookup | JSONB.ValueLookup;
  value: unknown;
  term: string;
}): Promise<LookupOptions<LookupOption>> => {
  const valueColumn = "column" in schema ? schema.column : undefined;
  const getKey = (lookupValue: unknown) =>
    getJSONBLookupKey(lookupValue, table);
  const selectedValues = (Array.isArray(value) ? value : [value])
    .filter(isDefined)
    .filter((selectedValue) => selectedValue !== null);
  const tableHandler = db[schema.table];
  if (!table || !tableHandler?.find) return { options: [], canAutofill: false };
  const [bestTextColumn] = getBestTextColumns(table, []);
  const hasUniqueValue = table.uniqueColumnGroups?.some(
    (columns) => columns.length === 1 && columns[0] === valueColumn,
  );
  const textColumn =
    (!valueColumn || hasUniqueValue) && bestTextColumn?.name !== valueColumn ?
      bestTextColumn?.name
    : undefined;
  const displayColumns =
    "displayColumns" in schema && schema.displayColumns?.length ?
      schema.displayColumns
    : textColumn ? [textColumn]
    : [];
  const searchColumns =
    schema.searchColumns?.length ? schema.searchColumns : undefined;
  const fetchOptions = async (
    term: string,
    filter: AnyObject | undefined,
    limit: number,
  ): Promise<LookupOption[]> => {
    if (valueColumn) {
      const valueOptions = await fetchSearchResults({
        db,
        table,
        mainColumn: valueColumn,
        textColumn,
        searchColumns,
        term,
        filter,
        limit,
      });
      return valueOptions.map((option) => ({ ...option, row: undefined }));
    }
    const termColumns =
      searchColumns ??
      table.columns
        .filter(
          (column) =>
            column.select && column.filter && column.udt_name !== "bytea",
        )
        .map((column) => column.name);
    const rows = await tableHandler.find!(
      getLookupSearchFilter(term, termColumns, filter),
      { limit },
    );
    return rows.map((row) => ({
      key: getKey(row),
      label:
        (displayColumns.length ?
          displayColumns
            .map((column) => row[column])
            .filter(isDefined)
            .join(", ")
        : undefined) ||
        Object.values(row)
          .find(
            (columnValue) =>
              typeof columnValue === "string" ||
              typeof columnValue === "number",
          )
          ?.toString(),
      row,
    }));
  };
  const searchOptions = await fetchOptions(term, schema.filter, OPTIONS_LIMIT);
  const optionsByKey = new Map(
    searchOptions.map((option) => [option.key, option]),
  );
  const missingSelectedValues = selectedValues.filter(
    (selectedValue) => !optionsByKey.has(getKey(selectedValue)),
  );
  if (missingSelectedValues.length) {
    const selectedFilter =
      valueColumn ?
        { [valueColumn]: { $in: missingSelectedValues } }
      : {
          $or: missingSelectedValues
            .filter(isObject)
            .map((row) => getLookupRowIdentity(row, table)),
        };
    const selectedOptions = await fetchOptions(
      "",
      { $and: [schema.filter, selectedFilter].filter(isDefined) },
      missingSelectedValues.length,
    );
    selectedOptions.forEach((option) => optionsByKey.set(option.key, option));
  }
  missingSelectedValues.forEach((selectedValue) => {
    const key = getKey(selectedValue);
    if (!optionsByKey.has(key)) {
      optionsByKey.set(key, {
        key,
        label:
          isObject(selectedValue) ?
            displayColumns
              .map((column) => selectedValue[column])
              .filter(isDefined)
              .join(", ") || key?.toString()
          : key?.toString(),
        row: isObject(selectedValue) ? selectedValue : undefined,
      });
    }
  });
  return {
    options: [...optionsByKey.values()],
    canAutofill: searchOptions.length < OPTIONS_LIMIT,
  };
};

export const getJSONBLookupKey = (
  value: unknown,
  table: DBSchemaTableWJoins | undefined,
): OptionKey => {
  if (!isObject(value)) return value as OptionKey;
  return JSON.stringify(getLookupRowIdentity(value, table));
};

const getLookupRowIdentity = (
  row: AnyObject,
  table: DBSchemaTableWJoins | undefined,
) => {
  const identityColumns =
    table ? getTableRowIdentityColumns(table).map(({ name }) => name) : [];
  return pickKeys(
    row,
    (
      identityColumns.length &&
        identityColumns.every((name) => row[name] != null)
    ) ?
      identityColumns
    : getKeys(row).sort(),
  );
};
