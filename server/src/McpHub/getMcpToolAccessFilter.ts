import {
  canManageBusinessAccess,
  USER_TYPES,
} from "@common/authTypesAndConstants";
import type { McpToolGrant } from "@common/mcp/mcpToolAccess";
import type { DBSSchema } from "@common/publishUtils";
import { getAllowedConnectionsFilter } from "@src/publish/getAllowedConnectionsFilter";
import type { DBS } from "..";
import { enabledServer, getMcpToolGrantFilter } from "./getMcpToolGrantFilter";

export type McpToolAccess = ReturnType<typeof getMcpToolGrantFilter> | null;

export const getMcpToolAccessFilter = async (
  dbs: DBS,
  context: Pick<DBSSchema["llm_chats"], "connection_id"> &
    ({ user_id: string } | { userType: DBSSchema["users"]["type"] }),
): Promise<McpToolAccess> => {
  const { connection_id } = context;
  const noAccessFilter = { access_control_id: { $in: [] } };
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
    return noAccessFilter;
  }

  const fullAccessFilter = null;
  if (userType === USER_TYPES.ADMIN) {
    return fullAccessFilter;
  }

  /* Connection admins get the full catalogue only on business connections. */
  if (canManageBusinessAccess(userType)) {
    const connection = await dbs.connections.findOne(
      {
        $and: [
          { id: connection_id },
          getAllowedConnectionsFilter(userType, []),
        ],
      },
      { select: { id: 1 } },
    );
    return connection ? fullAccessFilter : noAccessFilter;
  }

  return getMcpToolGrantFilter(userType, connection_id);
};

export const getAvailableMcpToolFilter = (access: McpToolAccess) =>
  access ?
    { $existsJoined: { access_control_mcp_tools: access } }
  : { $existsJoined: { mcp_servers: enabledServer } };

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
        ...getAvailableMcpToolFilter(
          access && { $and: [access, { server_config_id }] },
        ),
      },
      { select: { name: 1 } },
    ),
  );
