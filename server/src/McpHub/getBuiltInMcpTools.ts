import type { MCPServerInfo } from "@common/mcpUtils";
import { getEntries } from "@common/utils";
import { getJSONBSchemaAsJSONSchema, type JSONB } from "prostgles-types";
import type { ProstglesMcpServerDefinition } from "./ProstglesMcpHub/ProstglesMCPServerTypes";

export const getBuiltInMcpTools = (
  tools: ProstglesMcpServerDefinition["tools"],
): NonNullable<MCPServerInfo["mcp_server_tools"]> =>
  getEntries(tools).map(([name, { schema, outputSchema, ...metadata }]) => ({
    name,
    ...metadata,
    annotations: metadata.annotations ?? null,
    mode: metadata.mode ?? null,
    inputSchema: getToolSchema(schema),
    outputSchema: outputSchema ? getToolSchema(outputSchema) : null,
  }));

const getToolSchema = (schema: JSONB.FieldType) => ({
  ...getJSONBSchemaAsJSONSchema(
    "",
    "",
    typeof schema === "string" ? { type: schema } : schema,
  ),
});
