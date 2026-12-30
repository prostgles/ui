import {
  actionColumnParamsSchema,
  actionColumnsParamsSchema,
  getActionCaseSelect,
} from "@common/actionColumn";
import { actionColumnValueSchema } from "@common/createActionColumn";
import type { TableColumn } from "@common/DashboardTypes";
import { functionOptionsSchema, hasJobOutput } from "@common/functionOptions";
import {
  resolveActionFunction,
  resolveRelatedAction,
} from "@common/resolveActionFunction";
import type { UserColumnFormat } from "@common/columnDisplayFormat.schema";
import type { TableOptions } from "@common/managedTableSchema";
import { isDeepStrictEqual } from "node:util";
import type { FunctionDefinitionWithDisplay } from "../cli/overrides/defineFunction";
import type { CreateContextParams } from "prostgles-server/dist/initProstgles";
import {
  getCommonFunctionInputFields,
  getJSONBObjectSchemaValidationError,
} from "prostgles-types";
import type { SchemaConfig } from "../schemaConfig";
import type { HotReloadConfigOptions } from "./getHotReloadConfigs";

/** Fail config startup before publishing invalid action bindings or CASE expressions. */
export const validateSchemaConfigActions = async ({
  config,
  functions,
  jobs,
  tables,
  dbo,
}: Pick<CreateContextParams<void>, "tables" | "dbo"> &
  Pick<HotReloadConfigOptions, "functions" | "jobs"> & {
    config: SchemaConfig;
  }) => {
  const methods = Object.fromEntries(
    Object.values(functions ?? {}).flatMap((group) =>
      Object.entries(group.functions),
    ),
  );
  const actionTables = tables.map((table) => ({
    name: table.name,
    columns: table.columns.map(({ name, references }) => ({
      name,
      references,
      select: true,
    })),
  }));
  const validateFormat = async (
    format: TableColumn["format"] | UserColumnFormat,
    tableName: string,
    location: string,
  ) => {
    if (format?.type !== "Action" && format?.type !== "ActionColumns") return;
    const table = actionTables.find((table) => table.name === tableName);
    if (!table)
      throw new Error(
        `${location}: action table "${tableName}" does not exist`,
      );
    const { error } = getJSONBObjectSchemaValidationError(
      format.type === "Action" ?
        actionColumnParamsSchema
      : actionColumnsParamsSchema,
      format.params,
      location,
    );
    if (error) throw new Error(`${location}: ${error}`);
    const actions =
      format.type === "Action" ? [format.params] : format.params.actions;
    for (const action of actions) {
      if ("methodsForJobColumn" in action) {
        if (
          !table.columns.some(
            (column) => column.name === action.methodsForJobColumn,
          )
        ) {
          throw new Error(
            `${location}: job column "${action.methodsForJobColumn}" does not exist`,
          );
        }
        continue;
      }
      if ("columnName" in action) {
        if (
          !table.columns.some((column) => column.name === action.columnName)
        ) {
          throw new Error(
            `${location}: stored action column "${action.columnName}" does not exist`,
          );
        }
        continue;
      }
      const { error } = resolveActionFunction(methods, table, action);
      if (error) throw new Error(`${location}: ${error}`);
      try {
        const expression = getActionCaseSelect(action);
        if (expression) {
          await dbo[tableName]!.find!(
            {},
            {
              select: { action_state: expression },
              limit: 0,
              returnType: "statement",
            },
          );
        }
      } catch (error) {
        throw new Error(`${location}: invalid action conditions`, {
          cause: error,
        });
      }
    }
  };
  const validateFunctionOptions = async (
    methodName: string,
    { display, inputSchema, jobControl }: FunctionDefinitionWithDisplay,
    location: string,
  ) => {
    if (!display) {
      return;
    }
    const { error } = getJSONBObjectSchemaValidationError(
      functionOptionsSchema,
      display,
      location,
    );
    if (error) {
      throw new Error(`${location}: ${error}`);
    }
    if (!jobs && hasJobOutput(display)) {
      throw new Error(`${location}: jobId output requires configured jobs`);
    }
    if (display.action?.job && !jobControl) {
      throw new Error(`${location}: job labels require a job control function`);
    }
    for (const placement of display.showOnRelatedRows ?? []) {
      if (!resolveRelatedAction(actionTables, methods, methodName, placement)) {
        throw new Error(
          `${location}.showOnRelatedRows: expected one direct foreign key from "${placement.table}" to a single lookup of "${methodName}". Specify via to select the foreign key.`,
        );
      }
    }
    for (const [argName, field] of Object.entries(
      getCommonFunctionInputFields(inputSchema ?? {}),
    )) {
      if (
        typeof field === "string" ||
        (field.type !== "RowLookup" && field.type !== "ValueLookup")
      ) {
        continue;
      }
      const { job: _job, ...action } = display.action ?? {};
      await validateFormat(
        { type: "Action", params: { methodName, argName, ...action } },
        field.table,
        location,
      );
    }
  };
  for (const [groupName, group] of Object.entries(config.functions ?? {})) {
    for (const [methodName, method] of Object.entries(group.functions)) {
      await validateFunctionOptions(
        methodName,
        method,
        `functions.${groupName}.functions.${methodName}.display`,
      );
    }
  }
  const validateColumns = async (
    columns: TableColumn[],
    tableName: string,
    location: string,
  ) => {
    for (const column of columns) {
      await validateFormat(
        column.format,
        tableName,
        `${location}.${column.name}`,
      );
      if (column.nested && "columns" in column.nested) {
        await validateColumns(
          column.nested.columns,
          column.nested.path.at(-1)!.table,
          `${location}.${column.name}`,
        );
      }
    }
  };
  for (const workspace of config.workspaces ?? []) {
    for (const window of workspace.windows) {
      if (window.type !== "table") continue;
      await validateColumns(
        window.columns ?? [],
        window.table_name,
        `Workspace "${workspace.name}" window "${window.id}"`,
      );
    }
  }
  const validateColumnOptions = async (
    columns: NonNullable<TableOptions["columns"]>,
    tableName: string,
    location: string,
  ) => {
    for (const [name, column] of Object.entries(columns)) {
      await validateFormat(
        column?.format ?? column?.renderAs,
        tableName,
        `${location}.${name}`,
      );
      if (column?.nested) {
        await validateColumnOptions(
          Object.fromEntries(
            column.nested.columns.map((column) => [column.name, column]),
          ),
          column.nested.path.at(-1)!.table,
          `${location}.${name}.nested.columns`,
        );
      }
    }
  };
  for (const [tableName, options] of Object.entries(
    config.connection?.table_options ?? {},
  )) {
    for (const column of options?.referenceDisplay?.columns ?? []) {
      await validateFormat(
        column.format,
        tableName,
        `table_options.${tableName}.referenceDisplay.columns.${column.name}`,
      );
    }
    await validateColumnOptions(
      options?.columns ?? {},
      tableName,
      `table_options.${tableName}.columns`,
    );
  }
  for (const [tableName, tableConfig] of Object.entries(
    config.tableConfig ?? {},
  )) {
    if (!("columns" in tableConfig) || !tableConfig.columns) continue;
    for (const [columnName, column] of Object.entries(tableConfig.columns)) {
      if (
        typeof column === "string" ||
        !isDeepStrictEqual(column.jsonbSchema?.type, actionColumnValueSchema)
      )
        continue;
      const initialState = column.jsonbSchema?.defaultValue;
      if (initialState == null) continue;
      const { error, data } = getJSONBObjectSchemaValidationError(
        actionColumnValueSchema,
        initialState,
        `${tableName}.${columnName}`,
      );
      if (!data) throw new Error(`${tableName}.${columnName}: ${error}`);
      if (!data.methodName) continue;
      const table = actionTables.find((table) => table.name === tableName);
      if (!table)
        throw new Error(`Stored action table "${tableName}" does not exist`);
      const resolved = resolveActionFunction(methods, table, data);
      if (resolved.error)
        throw new Error(`${tableName}.${columnName}: ${resolved.error}`);
    }
  }
};
