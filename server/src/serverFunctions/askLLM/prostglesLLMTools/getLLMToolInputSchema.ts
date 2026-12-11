import type { ProstglesDbTools } from "@common/mcpUtils";
import type { JSONSchema7 } from "json-schema";
import { getProperty } from "prostgles-types";

/* Some models stringify selections and sort orders when the schema also allows strings. */
export const getLLMToolInputSchema = (
  serverName: string,
  toolName: string,
  inputSchema: Record<string, unknown> & Pick<JSONSchema7, "properties">,
): Record<string, unknown> => {
  if (serverName !== "db") return inputSchema;
  const argumentNames = getProperty(structuredDbArguments, toolName);
  if (!argumentNames) return inputSchema;

  const properties = { ...inputSchema.properties };
  for (const name of argumentNames) {
    const argument = properties[name];
    if (typeof argument !== "object" || !argument.oneOf) continue;
    properties[name] = {
      ...argument,
      oneOf: argument.oneOf.filter(
        (member) => typeof member !== "object" || member.type !== "string",
      ),
    };
  }
  return { ...inputSchema, properties };
};

const structuredDbArguments = {
  find: ["select", "orderBy"],
  count: ["select", "orderBy"],
  insert: ["returning"],
  insertMany: ["returning"],
  update: ["returning"],
  delete: ["returning"],
} satisfies {
  [
    Tool in keyof ProstglesDbTools
  ]?: (keyof ProstglesDbTools[Tool]["schema"]["type"])[];
};
