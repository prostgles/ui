import {
  adminOnlyMcpServers,
  WEBDEV_SERVER_NAME,
} from "@common/mcp/mcpToolAccess";
import type { DBS } from "@src/index";
import { getMcpToolAccessFilter } from "@src/McpHub/getMcpToolAccessFilter";
import type { McpCallContext } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServerTypes";
import { getTemplatedWebAppConnection } from "@src/serverFunctions/adminServerFunctions/webApp/getTemplatedWebAppConnection";

export const getWebDevChatAndConnection = async (
  dbs: DBS,
  { chat, connection_id }: Pick<McpCallContext, "chat" | "connection_id">,
) => {
  const { isAdmin } = await getMcpToolAccessFilter(dbs, chat);
  if (!isAdmin) {
    throw new Error(adminOnlyMcpServers[WEBDEV_SERVER_NAME]);
  }
  const connection = await getTemplatedWebAppConnection(dbs, connection_id);
  const { web_app_directory } = connection;
  return { chat, connection, web_app_directory };
};
