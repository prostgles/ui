import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { webMcpConfigSchema } from "@common/mcp/web.mcp.schema";
import { createWebAccessPolicy } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServers/Web/checkConfigAccess";
import { testMCPServerConfig } from "@src/McpHub/testMCPServerConfig";
import type { TableHooks } from "prostgles-server";
import { getJSONBObjectSchemaValidationError } from "prostgles-types";

export const mcpServerConfigsTableHooks: TableHooks<DBGeneratedSchema> = {
  mcp_server_configs: {
    afterEach: [
      {
        commands: { insert: 1, update: 1 },
        validate: async ({ dbx, row, command }) => {
          if (row.server_name === "web" && row.config.type === "local") {
            const { data, error } = getJSONBObjectSchemaValidationError(
              webMcpConfigSchema,
              row.config.value,
              "Web MCP configuration",
            );
            if (error !== undefined) throw new Error(error);
            createWebAccessPolicy(data);
            return;
          }
          if (command === "update" && !row.oauth) {
            await testMCPServerConfig(dbx, row);
          }
        },
      },
    ],
    afterAll: [
      {
        commands: { delete: 1 },
        validate: async (args) => {
          await args.dbx.mcp_servers.update(
            {
              $and: [
                {
                  $or: [
                    { command: "streamable-http" },
                    { config_schema: { $ne: null } },
                  ],
                },
                {
                  $notExistsJoined: {
                    mcp_server_configs: {},
                  },
                },
              ],
            },
            { enabled: false },
          );
        },
      },
    ],
  },
};
