import {
  canManageBusinessAccess,
  USER_TYPES,
} from "@common/authTypesAndConstants";
import type { McpToolGrant } from "@common/mcp/mcpToolAccess";
import type { DBSSchema } from "@common/publishUtils";
import { getAllowedConnectionsFilter } from "@src/publish/getAllowedConnectionsFilter";
import type { DBS } from "..";
import {
  enabledNonAdminServer,
  getMcpToolGrantFilter,
} from "./getMcpToolGrantFilter";

export type McpToolAccess = {
  isAdmin: boolean;
  grantFilter: ReturnType<typeof getMcpToolGrantFilter> | undefined;
};

export const getMcpToolAccessFilter = async (
  dbs: DBS,
  context: Pick<DBSSchema["llm_chats"], "connection_id"> &
    ({ user_id: string } | { userType: DBSSchema["users"]["type"] }),
): Promise<McpToolAccess> => {
  const { connection_id } = context;
  const noAccess: McpToolAccess = {
    isAdmin: false,
    grantFilter: { access_control_id: { $in: [] } },
  };
  const userType =
    "userType" in context ?
      context.userType
    : (
        await dbs.users.findOne(
          { id: context.user_id },
          { select: { type: 1 } },
        )
      )?.type;
  if (!userType) {
    return noAccess;
  }

  if (userType === USER_TYPES.CONNECTION_ADMIN) {
    const connection = await dbs.connections.findOne(
      {
        $and: [
          { id: connection_id },
          getAllowedConnectionsFilter(userType, []),
        ],
      },
      { select: { id: 1 } },
    );
    if (!connection) {
      return noAccess;
    }
  }

  return getMcpToolAccessForRole(userType, connection_id);
};

export const getMcpToolAccessForRole = (
  userType: DBSSchema["users"]["type"],
  connectionId?: string,
): McpToolAccess => ({
  isAdmin: userType === USER_TYPES.ADMIN,
  grantFilter:
    canManageBusinessAccess(userType) ? undefined : (
      getMcpToolGrantFilter(userType, connectionId)
    ),
});

export const getAvailableMcpToolFilter = (
  { isAdmin, grantFilter }: McpToolAccess,
  configId?: number | null,
) =>
  grantFilter ?
    {
      $existsJoined: {
        access_control_mcp_tools:
          configId === undefined ? grantFilter : (
            { $and: [grantFilter, { server_config_id: configId }] }
          ),
      },
    }
  : {
      $existsJoined: {
        mcp_servers: isAdmin ? { enabled: true } : enabledNonAdminServer,
      },
    };

export const isMcpToolAllowed = async (
  dbs: DBS,
  access: McpToolAccess,
  { server_name, tool_name, server_config_id }: McpToolGrant,
) =>
  Boolean(
    await dbs.mcp_server_tools.findOne(
      {
        server_name,
        name: tool_name,
        ...getAvailableMcpToolFilter(access, server_config_id),
      },
      { select: { name: 1 } },
    ),
  );
