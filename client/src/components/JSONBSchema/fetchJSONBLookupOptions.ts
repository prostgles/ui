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
  subLabelColumns,
  value,
  term,
}: Pick<Prgl, "db"> & {
  table: DBSchemaTableWJoins | undefined;
  schema: JSONB.RowLookup | JSONB.ValueLookup;
  subLabelColumns: readonly string[];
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
  const getRowOption = (
    row: AnyObject,
    fallbackLabel?: string,
  ): LookupOption => {
    const getColumnText = (columns: readonly string[]) =>
      columns
        .map((column) => row[column])
        .filter(isDefined)
        .join(", ") || undefined;
    const label = getColumnText(displayColumns);
    const subLabel = getColumnText(subLabelColumns);
    return {
      key: getKey(row),
      label:
        label ||
        subLabel ||
        fallbackLabel ||
        Object.values(row)
          .find(
            (value) => typeof value === "string" || typeof value === "number",
          )
          ?.toString(),
      subLabel: label ? subLabel : undefined,
      row,
    };
  };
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
    return rows.map((row) => getRowOption(row));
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
    if (optionsByKey.has(key)) return;
    const fallbackLabel = key?.toString();
    optionsByKey.set(
      key,
      isObject(selectedValue) ?
        getRowOption(selectedValue, fallbackLabel)
      : { key, label: fallbackLabel, row: undefined },
    );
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
