import type {
  ColumnConfig,
  ColumnConfigWithInfo,
} from "@common/ColumnConfig/ColumnConfig";
import type { DBSchemaTableWithRenderInfo } from "../../Dashboard/getTables";
import { getReferenceColumn } from "./getReferenceColumn";
import { getMappedColumnAlias } from "../ColumnMenu/ColumnDisplayFormat/getFormatColumnSelect";

/** Expand table defaults before columns are enriched, queried or rendered. */
export const resolveTableColumns = (
  table: DBSchemaTableWithRenderInfo,
  tables: DBSchemaTableWithRenderInfo[],
  configuredColumns: ColumnConfig[] | null | undefined,
  allowReferenceJoins: boolean,
  remainingJoinDepth: number,
  showAllColumns = false,
): (ColumnConfig & Pick<ColumnConfigWithInfo, "defaultConfig">)[] => {
  const defaults = new Map<string, ColumnConfig>();
  const columnOptions = table.columnConfigs;
  const selectedColumns = configuredColumns ?? [];
  const hasSelection = selectedColumns.length > 0;
  Object.entries(columnOptions ?? {}).forEach(([name, options]) => {
    const isPhysicalColumn = table.columns.some(
      (column) => column.name === name,
    );
    const { nested, ...config } = options;
    const availableNested =
      !isPhysicalColumn && nested ?
        getAvailableNested(nested, table, tables, remainingJoinDepth)
      : undefined;
    if (!isPhysicalColumn && nested && !availableNested) return;
    defaults.set(name, {
      ...config,
      name,
      ...(!isPhysicalColumn && { nested: availableNested }),
    });
  });
  const columns: ColumnConfig[] = [
    ...selectedColumns,
    ...Array.from(
      new Set([
        ...(!hasSelection ? (table.defaultColumns ?? []) : []),
        ...table.columns.map(({ name }) => name),
        ...(!hasSelection || showAllColumns ? defaults.keys() : []),
      ]),
    )
      .filter((name) => !selectedColumns.some((column) => column.name === name))
      .map((name) => ({
        name,
        show:
          !hasSelection &&
          (defaults.get(name)?.show ??
            (!table.defaultColumns || table.defaultColumns.includes(name))),
      })),
  ].map((column) => ({
    ...defaults.get(column.name),
    ...column,
    show: showAllColumns || (column.show ?? true),
  }));
  const reservedNames = new Set([
    ...table.columns.map(({ name }) => name),
    ...defaults.keys(),
  ]);
  table.columns.forEach(({ defaultRenderAs }) => {
    if (defaultRenderAs && "dataKey" in defaultRenderAs.params) {
      reservedNames.add(defaultRenderAs.params.dataKey);
    }
  });
  const hasAggregates = columns.some(
    (column) => column.show && column.computedConfig?.funcDef.isAggregate,
  );
  const expandedColumns = columns.flatMap((column) => {
    if (column.nested && !remainingJoinDepth) return [];
    const info = table.columns.find(({ name }) => name === column.name);
    if (!info?.select) return [column];
    const baseName = `__managed_${column.name}`;
    let name = baseName;
    let suffix = 1;
    while (reservedNames.has(name)) name = `${baseName}_${suffix++}`;
    const configuredReference = columns.find((column) => column.name === name);
    if (!column.show && !configuredReference) return [column];
    if (!allowReferenceJoins) {
      const format = column.format ?? info.renderAs ?? info.defaultRenderAs;
      /* File previews add a join of their own. At the limit show the raw key. */
      if (
        format?.type === "Internal" &&
        (format.params.component === "File" ||
          format.params.component === "FileAnnotation")
      )
        return [{ ...column, format: { type: "NONE" as const } }];
      return [column];
    }
    const defaultNested = columnOptions?.[column.name]?.nested;
    const nested =
      defaultNested &&
      !column.nested &&
      !column.computedConfig &&
      !column.format &&
      getAvailableNested(defaultNested, table, tables, remainingJoinDepth);
    const referenceColumn =
      hasAggregates ? undefined
      : nested ?
        {
          ...column,
          name,
          label: column.label ?? info.label,
          nested,
        }
      : getReferenceColumn(
          { ...column, format: column.format ?? info.renderAs, info },
          tables,
          name,
        );
    if (!referenceColumn) {
      /* Restore the source when its inherited display is no longer available. */
      return configuredReference?.show && !configuredReference.nested ?
          [{ ...column, show: true }]
        : [column];
    }
    reservedNames.add(name);
    defaults.set(name, referenceColumn);
    if (configuredReference) return [column];
    return [{ ...column, show: false }, referenceColumn];
  });
  return expandedColumns.map((column) => {
    const defaultConfig = defaults.get(column.name);
    const alias = !column.nested && getMappedColumnAlias(column, table);
    if (alias) {
      /* Keep the derived alias out of saved window overrides. */
      return {
        ...column,
        computedConfig: alias,
        defaultConfig: {
          ...defaultConfig,
          name: column.name,
          computedConfig: alias,
        },
      };
    }
    return defaultConfig ?
        { ...defaultConfig, ...column, defaultConfig }
      : column;
  });
};

const getAvailableNested = (
  nested: NonNullable<ColumnConfig["nested"]>,
  sourceTable: DBSchemaTableWithRenderInfo,
  tables: DBSchemaTableWithRenderInfo[],
  remainingJoinDepth: number,
): ColumnConfig["nested"] => {
  if (remainingJoinDepth <= 0) return;
  let source = sourceTable;
  for (const path of nested.path) {
    const target = tables.find((table) => table.name === path.table);
    if (
      !target ||
      !source.joinOptions.some(
        (join) =>
          join.table === path.table &&
          (typeof path.on !== "string" || join.on === path.on),
      )
    )
      return;
    source = target;
  }
  const columns = nested.columns.flatMap((column): ColumnConfig[] => {
    if (
      !column.nested &&
      (column.computedConfig ||
        column.format?.type === "Action" ||
        column.format?.type === "ActionColumns" ||
        getMappedColumnAlias(column, source) ||
        source.columns.some(
          ({ name, select }) => name === column.name && select,
        ))
    )
      return [column];
    const childJoin =
      column.nested ?? source.columnConfigs?.[column.name]?.nested;
    if (!childJoin) return [];
    const nested = getAvailableNested(
      childJoin,
      source,
      tables,
      remainingJoinDepth - 1,
    );
    return nested ? [{ ...column, nested }] : [];
  });
  if (!columns.some((column) => column.show !== false)) return;
  return { ...nested, columns };
};
