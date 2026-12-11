import { getUserInputFieldSchema } from "@common/mcp/getUserInputFieldSchema";
import type { UserInputDefinition } from "@common/mcp/userInputSchema";
import type { TableSchema } from "prostgles-server/dist/DboBuilder/DboBuilder";
import { assertTablesExistInFutureSchema } from "./assertTablesExistInFutureSchema";

export const validateUserInputDefinitions = (
  tablesOrViews: TableSchema[],
  userInput: UserInputDefinition,
) => {
  for (const [inputName, definition] of Object.entries(userInput)) {
    const schema = getUserInputFieldSchema(definition);
    const tableName =
      "type" in definition && definition.type === "table-filter" ?
        definition.tableName
      : schema.type === "ValueLookup" || schema.type === "ValueLookup[]" ?
        schema.table
      : schema.type === "ColumnLookup" || schema.type === "ColumnLookup[]" ?
        schema.filter?.table
      : undefined;
    if (!tableName) continue;
    assertTablesExistInFutureSchema(
      tablesOrViews,
      [tableName],
      `Validation error for userInput definition ${inputName}:`,
    );
    if (schema.type === "ValueLookup" || schema.type === "ValueLookup[]") {
      const table = tablesOrViews.find(({ name }) => name === tableName)!;
      if (!table.columns.some(({ name }) => name === schema.column)) {
        throw `Validation error for userInput definition ${inputName}: the column name ${schema.column} does not exist in table ${tableName}`;
      }
    }
  }
};
