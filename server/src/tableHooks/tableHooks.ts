import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import {
  adminOnlyMcpServers,
  isAdminOnlyMcpServer,
} from "@common/mcp/mcpToolAccess";
import type { TableHooks } from "prostgles-server";
import { usersTableHooks } from "./users.tableHooks";
import { connectionsTableHooks } from "./connections.tableHooks";
import { databaseConfigsTableHooks } from "./database_configs.tableHooks";
import { llmChatsAllowedMcpToolsTableHooks } from "./llm_chats_allowed_mcp_tools.tableHooks";
import { llmChatsTableHooks } from "./llm_chats.tableHook";
import { mcpServerConfigsTableHooks } from "./mcp_server_configs.tableHooks";
import { llmCredentialsTableHooks } from "./llm_credentials.tableHooks";
import { accessControlTableHooks } from "./access_control.tableHooks";
import { accessControlUserTypesTableHooks } from "./access_control_user_types.tableHooks";
import { serverWithoutConfiguration } from "@src/McpHub/getMcpToolGrantFilter";

export const tableHooks = {
  ...accessControlTableHooks,
  ...accessControlUserTypesTableHooks,
  ...usersTableHooks,
  ...connectionsTableHooks,
  ...databaseConfigsTableHooks,
  ...llmChatsAllowedMcpToolsTableHooks,
  ...llmChatsTableHooks,
  ...mcpServerConfigsTableHooks,
  ...llmCredentialsTableHooks,
  access_control_mcp_tools: {
    afterEach: [
      {
        commands: { insert: 1, update: 1 },
        validate: async ({ row, dbx }) => {
          if (isAdminOnlyMcpServer(row.server_name)) {
            throw new Error(
              `${adminOnlyMcpServers[row.server_name]} and cannot be delegated`,
            );
          }
          /* Ensure config is specified if server requires it. */
          if (row.server_config_id !== null) {
            return;
          }
          const server = await dbx.mcp_servers.findOne(
            { name: row.server_name, ...serverWithoutConfiguration },
            { select: { name: 1 } },
          );
          if (!server) {
            throw new Error(
              "An MCP tool or configuration in this access rule is unavailable",
            );
          }
        },
      },
    ],
  },
} as const satisfies TableHooks<DBGeneratedSchema>;
