import type { JSONB } from "prostgles-types";
import type { PROSTGLES_MCP_SERVERS_AND_TOOLS } from "../prostglesMcp";
import type { DBSSchema } from "../publishUtils";

export const WEBDEV_SERVER_NAME = "webdev";

export const adminOnlyMcpServers = {
  [WEBDEV_SERVER_NAME]: "WebDev requires an admin",
} satisfies Partial<
  Record<keyof typeof PROSTGLES_MCP_SERVERS_AND_TOOLS, string>
>;

export const isAdminOnlyMcpServer = (
  serverName: string,
): serverName is keyof typeof adminOnlyMcpServers =>
  Object.hasOwn(adminOnlyMcpServers, serverName);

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
