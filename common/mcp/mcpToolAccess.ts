import type { JSONB } from "prostgles-types";
import type { DBSSchema } from "../publishUtils";

export type McpToolGrant = Omit<
  DBSSchema["access_control_mcp_tools"],
  "access_control_id"
>;

export const chatMcpToolKey = [
  "chat_id",
  "server_name",
  "tool_name",
] satisfies (keyof DBSSchema["llm_chats_allowed_mcp_tools"])[];

export const mcpToolGrantSchema = {
  server_name: "string",
  tool_name: "string",
  server_config_id: { type: "integer", nullable: true },
} as const satisfies Record<keyof McpToolGrant, JSONB.FieldType>;

export type McpToolOption = McpToolGrant & {
  requiresConfiguration?: true;
};

export const getMcpToolKey = (serverName: string, toolName: string) =>
  JSON.stringify([serverName, toolName]);

export const getMcpToolGrantKey = ({
  server_name,
  tool_name,
  server_config_id,
}: McpToolGrant) => JSON.stringify([server_name, tool_name, server_config_id]);
