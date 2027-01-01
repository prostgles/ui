import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { adminOnlyMcpServers } from "@common/mcp/mcpToolAccess";
import type { DBSSchema } from "@common/publishUtils";
import { getUserAccessControlRuleFilter } from "@src/ConnectionManager/fetchUserAccessControlRules";
import { getKeys, type FullFilter } from "prostgles-types";

export const getMcpToolGrantFilter = (
  userType: DBSSchema["users"]["type"],
  connectionId?: string,
): FullFilter<DBSSchema["access_control_mcp_tools"], DBGeneratedSchema> => ({
  $and: [
    {
      $existsJoined: {
        path: ["mcp_server_tools", "mcp_servers"],
        filter: enabledNonAdminServer,
      },
    },
    {
      $existsJoined: {
        access_control: getUserAccessControlRuleFilter(userType, connectionId),
      },
    },
    /* Ignore grants with a NULL config once the server has a configuration. */
    {
      $or: [
        { server_config_id: { $ne: null } },
        {
          $existsJoined: {
            path: ["mcp_server_tools", "mcp_servers"],
            filter: serverWithoutConfiguration,
          },
        },
      ],
    },
  ],
});

export const nonAdminServers = {
  name: { $nin: getKeys(adminOnlyMcpServers) },
} as const satisfies FullFilter<DBSSchema["mcp_servers"], DBGeneratedSchema>;

export const enabledNonAdminServer = {
  enabled: true,
  ...nonAdminServers,
} as const satisfies FullFilter<DBSSchema["mcp_servers"], DBGeneratedSchema>;

export const serverWithoutConfiguration = {
  config_schema: null,
  command: { $ne: "streamable-http" },
  $notExistsJoined: { mcp_server_configs: {} },
} as const satisfies FullFilter<DBSSchema["mcp_servers"], DBGeneratedSchema>;
