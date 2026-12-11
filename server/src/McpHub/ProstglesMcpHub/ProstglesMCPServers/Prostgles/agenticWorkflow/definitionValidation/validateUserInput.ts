import { envNames } from "@common/envNames";
import { workflowInputsDisabled } from "@common/mcp/userInputSchema";
import { getElectronConfig } from "@src/electronConfig";
import {
  getUserInputFieldSchema,
  getUserInputJSONBValue,
} from "@common/mcp/getUserInputFieldSchema";
import type { UserInputDefinition } from "@common/mcp/userInputSchema";
import { connectionManager } from "@src/index";
import { getJSONBSchemaValidationErrorAsync } from "prostgles-types";

export const validateUserInput = async (
  userInputValue: Record<string, unknown>,
  userInputDefinition: UserInputDefinition,
  { connectionId, userId }: { connectionId: string; userId: string },
) => {
  const { clientDb } = await connectionManager
    .getActiveConnection(connectionId)
    .prgl.getClientDBHandlers({ userId }, undefined);
  const db = new Map(Object.entries(clientDb));
  const resultWithDefaults: Record<string, unknown> = {};
  for (const [key, definition] of Object.entries(userInputDefinition)) {
    const schema = getUserInputFieldSchema(definition);
    const value =
      userInputValue[key] === undefined ?
        schema.defaultValue
      : userInputValue[key];
    if (value === undefined && !schema.optional) {
      return {
        isValid: false,
        error: `Missing required user input: ${JSON.stringify(definition.title || key)}`,
        inputKey: key,
      } as const;
    }
    if (
      "accessMode" in definition &&
      value !== undefined &&
      !getElectronConfig() &&
      !process.env[envNames.workflowInputRoot]
    ) {
      return {
        isValid: false,
        error: workflowInputsDisabled,
        inputKey: key,
      } as const;
    }
    const { error } = await getJSONBSchemaValidationErrorAsync(
      schema,
      getUserInputJSONBValue(definition, value),
      db,
    );
    if (error) {
      return {
        isValid: false,
        error: `${definition.title || key}: ${error}`,
        inputKey: key,
      } as const;
    }
    resultWithDefaults[key] = value;
  }
  return { isValid: true, value: resultWithDefaults } as const;
};
