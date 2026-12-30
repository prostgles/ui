import type { DBSSchema } from "@common/publishUtils";
import type { DBS } from "..";
import {
  getMcpToolAccessFilter,
  isMcpToolAllowed,
} from "./getMcpToolAccessFilter";

export const getAllowedChatMcpTool = async (
  dbs: DBS,
  chat: DBSSchema["llm_chats"],
  server_name: string,
  tool_name: string,
) => {
  const grant = await dbs.llm_chats_allowed_mcp_tools.findOne({
    chat_id: chat.id,
    server_name,
    tool_name,
  });
  if (!grant) {
    return;
  }
  const access = await getMcpToolAccessFilter(dbs, chat);
  /* The hub reports server availability directly to unrestricted callers. */
  if (access.isAdmin || (await isMcpToolAllowed(dbs, access, grant))) {
    return grant;
  }
};
