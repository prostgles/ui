import {
  getActionCaseSelect,
  getActionValueKey,
  type ActionColumnsParams,
} from "@common/actionColumn";
import type {
  ComputedColumnConfig,
  ColumnConfigWithInfo,
} from "@common/ColumnConfig/ColumnConfig";
import { isJobTableAction } from "@common/functionOptions";
import { resolveActionColumns } from "@common/resolveActionColumns";
import type { ClientTableOptions } from "@common/managedTableSchema";
import {
  getActionStateSelect,
  getTableActionSelect,
} from "../../../ActionPopup/getTableActionSelect";
import type { DBSchemaTableWJoins } from "../../../Dashboard/dashboardUtils";
import { FILE_TABLE_SELECT } from "@components/MediaViewer/managedTableUtils";
import { ROW_ACTIONS_COLUMN } from "prostgles-client";
import {
  jobsTableIdColumn,
  type AnyObject,
  type DBSchemaTable,
  type JobRecord,
  type ServerFunctionHandler,
} from "prostgles-types";
import { FILE_ANNOTATION_SELECT } from "../../ManagedColumn/fileAnnotation";
import { getReferenceJoinPath } from "../../tableUtils/getReferenceJoinPath";
import { getComputedColumnSelect } from "../../tableUtils/getComputedColumnSelect";
import type { ColumnFormat } from "./columnFormatUtils";

type FormatColumn = Pick<
  ColumnConfigWithInfo,
  "format" | "info" | "name" | "defaultRenderAs" | "computedConfig"
>;

const jobActionColumns = [
  jobsTableIdColumn,
  "status",
] satisfies (keyof JobRecord)[];

export const getColumnFormat = (
  column: FormatColumn,
): ColumnFormat | undefined =>
  column.format ?? column.defaultRenderAs ?? column.info?.defaultRenderAs;

const columnAlias = { key: "$column", subLabel: "" } as const;

export const getMappedValueColumn = (
  column: Pick<FormatColumn, "name" | "computedConfig">,
  format: Extract<ColumnFormat, { type: "Mapped" }>,
) =>
  (
    column.computedConfig?.funcDef.key === columnAlias.key &&
    column.computedConfig.column === format.params.column
  ) ?
    column.name
  : (format.params.column ?? column.name);

export const getMappedColumnAlias = (
  column: Pick<FormatColumn, "name" | "format" | "computedConfig">,
  table: DBSchemaTableWJoins,
): ComputedColumnConfig | undefined => {
  const defaultFormat = table.columnConfigs?.[column.name]?.format;
  const name =
    (column.format?.type === "Mapped" ?
      column.format.params.column
    : undefined) ??
    (defaultFormat?.type === "Mapped" ?
      defaultFormat.params.column
    : undefined);
  if (
    !name ||
    column.computedConfig ||
    table.columns.some((c) => c.name === column.name)
  )
    return;
  const source = table.columns.find((c) => c.select && c.name === name);
  return (
    source && {
      column: source.name,
      tsDataType: source.tsDataType,
      udt_name: source.udt_name,
      funcDef: { ...columnAlias, label: source.label },
    }
  );
};

export const getFormatColumnSelect = ({
  column,
  table,
  tables,
  methods,
  allowJoins = true,
}: {
  column: FormatColumn;
  table: DBSchemaTableWJoins;
  tables: DBSchemaTableWJoins[];
  methods: ServerFunctionHandler;
  allowJoins?: boolean;
}): AnyObject => {
  const format = getColumnFormat(column);
  const selectableColumns = table.columns
    .filter((c) => c.select)
    .map((c) => c.name);
  if (format?.type === "Mapped") {
    const name = getMappedValueColumn(column, format);
    return name !== column.name && selectableColumns.includes(name) ?
        { [name]: 1 }
      : {};
  }
  const actionConfig = getActionColumnConfig(column);
  if (actionConfig) {
    const { params, dataKey } = actionConfig;
    const actions = resolveActionColumns(
      "actions" in params ? params.actions : [params],
      methods,
      table,
    );
    const onlyJobControls =
      actions.length > 0 &&
      selectableColumns.includes(jobsTableIdColumn) &&
      actions.every((action) => isJobTableAction(action, methods, table.name));
    const select: AnyObject = {
      [dataKey]: {
        $jsonb_build_object:
          onlyJobControls ?
            jobActionColumns.filter((name) => selectableColumns.includes(name))
          : selectableColumns,
      },
      [ROW_ACTIONS_COLUMN]: 1,
    };
    if (
      !onlyJobControls &&
      actions.some(
        (action) =>
          "columnName" in action || methods[action.methodName]?.jobControl,
      )
    ) {
      Object.assign(
        select,
        getTableActionSelect(methods, table, tables, allowJoins),
      );
    }
    actions.forEach((action, index) => {
      if ("columnName" in action) return;
      const stateKey = "actions" in params ? `${dataKey}_${index}` : dataKey;
      Object.assign(
        select,
        getActionStateSelect(
          methods[action.methodName],
          stateKey,
          table,
          tables,
        ),
      );
      const expression = getActionCaseSelect(action);
      if (expression) select[getActionValueKey(stateKey)] = expression;
    });
    return select;
  }
  if (format?.type === "JSON Diff" || format?.type === "Text Diff") {
    const snapshotColumns = [format.params.oldColumn, format.params.newColumn];
    const select: AnyObject = Object.fromEntries(
      snapshotColumns
        .filter((name) => selectableColumns.includes(name))
        .map((name) => [name, 1]),
    );
    const computedConfig = getJSONDiffComputedConfig(column, table);
    if (computedConfig) {
      select[getJSONDiffDataKey(column.name)] =
        getComputedColumnSelect(computedConfig);
    }
    return select;
  }

  if (format?.type === "Stopwatch") {
    return Object.fromEntries(
      [format.params.startColumn, format.params.endColumn]
        .filter((name) => selectableColumns.includes(name))
        .map((name) => [name, 1]),
    );
  }

  if (format?.type === "Media") {
    const { contentType, titleColumn } = format.params;
    const contentTypeColumn =
      contentType?.mode === "From column" ?
        contentType.contentTypeColumnName
      : undefined;
    return Object.fromEntries(
      [titleColumn, contentTypeColumn]
        .filter(
          (name): name is string => !!name && selectableColumns.includes(name),
        )
        .map((name) => [name, 1]),
    );
  }

  if (format?.type === "URL") {
    const urlColumn = format.params?.urlColumn;
    return urlColumn && selectableColumns.includes(urlColumn) ?
        { [urlColumn]: 1 }
      : {};
  }

  if (format?.type === "Avatar") {
    return Object.fromEntries(
      [format.params?.firstNameColumn, format.params?.lastNameColumn]
        .filter(
          (name): name is string => !!name && selectableColumns.includes(name),
        )
        .map((name) => [name, 1]),
    );
  }

  if (format?.type !== "Internal") {
    return {};
  }

  const { params } = format;
  if (format.selectColumns) {
    return Object.fromEntries(
      format.selectColumns
        .filter((name) => selectableColumns.includes(name))
        .map((name) => [name, 1]),
    );
  }
  if (!allowJoins) {
    return {};
  }

  if (params.component === "File") {
    const { fileTableName } = table;
    const query = getNestedJoinSelect(
      column,
      fileTableName!,
      FILE_TABLE_SELECT,
    );
    return { [params.dataKey]: query };
  }

  if (params.component !== "FileAnnotation") return {};
  const { dataKey, tableName } = params;
  const query = getNestedJoinSelect(column, tableName, FILE_ANNOTATION_SELECT);
  return { [dataKey]: query };
};

export const getJSONDiffComputedConfig = (
  column: FormatColumn,
  table: DBSchemaTable<ClientTableOptions>,
): ComputedColumnConfig | undefined => {
  const format = getColumnFormat(column);
  if (format?.type !== "JSON Diff" || table.managedTableType !== "audit")
    return;
  const { oldColumn, newColumn } = format.params;
  if (
    ![oldColumn, newColumn].every((name) =>
      table.columns.some(
        (column) =>
          column.name === name && column.select && column.udt_name === "jsonb",
      ),
    )
  )
    return;
  return {
    column: newColumn,
    funcDef: { key: "$jsonb_diff", label: "JSON diff", subLabel: "" },
    args: { $jsonb_diff: { oldColumn, newColumn } },
    udt_name: "jsonb",
    tsDataType: "any",
  };
};

export const getJSONDiffDataKey = (columnName: string) => `${columnName}__diff`;

export const getColumnActions = (
  column: FormatColumn | undefined,
): ActionColumnsParams["actions"] | undefined => {
  const config = column && getActionColumnConfig(column);
  if (config)
    return "actions" in config.params ? config.params.actions : [config.params];
};

export const getActionColumnConfig = (column: FormatColumn) => {
  const format = getColumnFormat(column);
  if (format?.type === "Action" || format?.type === "ActionColumns") {
    return { dataKey: column.name, params: format.params };
  }
  if (
    format?.type === "Internal" &&
    format.params.component === "ActionColumns"
  ) {
    return { dataKey: format.params.dataKey, params: format.params };
  }
};

const getNestedJoinSelect = (
  column: FormatColumn,
  nestedTable: string,
  select: AnyObject,
) => {
  const reference = column.info?.references?.find(
    ({ ftable }) => ftable === nestedTable,
  );
  if (!reference) {
    throw new Error(`No reference found for nested table: ${nestedTable}`);
  }

  return {
    $leftJoin: [getReferenceJoinPath(reference)],
    select,
  };
};
