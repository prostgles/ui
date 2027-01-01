import type { McpToolOption } from "@common/mcp/mcpToolAccess";
import type { DBS } from "..";
import type { McpToolAccess } from "./getMcpToolAccessFilter";
import { nonAdminServers } from "./getMcpToolGrantFilter";

export const getMcpToolOptions = async (
  dbs: DBS,
  access: McpToolAccess,
): Promise<McpToolOption[]> => {
  if (access.grantFilter) {
    return dbs.access_control_mcp_tools.find(access.grantFilter, {
      select: { server_name: 1, tool_name: 1, server_config_id: 1 },
    });
  }

  const servers = await dbs.mcp_servers.find(
    access.isAdmin ? {} : nonAdminServers,
    {
      select: {
        name: 1,
        enabled: 1,
        command: 1,
        config_schema: 1,
        mcp_server_configs: { id: 1 },
        mcp_server_tools: { name: 1 },
      },
    },
  );
  /* List each config separately and flag tools that still need setup. */
  return servers.flatMap((server) => {
    const configIds = server.mcp_server_configs.map(({ id }) => id);
    const requiresConfiguration =
      !configIds.length &&
      (Boolean(server.config_schema) || server.command === "streamable-http");
    if (!server.enabled && !requiresConfiguration) {
      return [];
    }
    const optionConfigIds = configIds.length ? configIds : [null];
    return server.mcp_server_tools.flatMap(({ name: tool_name }) =>
      optionConfigIds.map(
        (server_config_id) =>
          ({
            server_config_id,
            server_name: server.name,
            tool_name,
            ...(requiresConfiguration && { requiresConfiguration: true }),
          }) satisfies McpToolOption,
      ),
    );
  });
};
