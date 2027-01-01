import type { DBSSchema } from "@common/publishUtils";
import { defineJoin } from "prostgles-types";
import type { DBS } from "..";
import {
  getAvailableMcpToolFilter,
  getMcpToolAccessFilter,
} from "./getMcpToolAccessFilter";

export const getChatMcpTools = async (
  dbs: DBS,
  chat: DBSSchema["llm_chats"],
) => {
  const toolAccessFilter = await getMcpToolAccessFilter(dbs, chat);
  const select = {
    "*": 1,
    chatGrants: defineJoin({
      $leftJoin: "llm_chats_allowed_mcp_tools",
      filter: { chat_id: chat.id },
      select: "*",
    }),
  } as const;
  if (!toolAccessFilter.grantFilter) {
    const tools = await dbs.mcp_server_tools.find(
      getAvailableMcpToolFilter(toolAccessFilter),
      { select },
    );
    return tools.map(({ chatGrants: [grant], ...tool }) => ({
      ...tool,
      grant,
    }));
  }
  /* A user can still request a tool if only its saved config was revoked. */
  const tools = await dbs.mcp_server_tools.find(
    {},
    {
      select: {
        ...select,
        permittedConfigs: defineJoin({
          $innerJoin: "access_control_mcp_tools",
          filter: toolAccessFilter.grantFilter,
          select: { server_config_id: 1 },
        }),
      },
    },
  );
  return tools.map(({ chatGrants: [grant], permittedConfigs, ...tool }) => ({
    ...tool,
    grant:
      (
        permittedConfigs.some(
          ({ server_config_id }) =>
            server_config_id === grant?.server_config_id,
        )
      ) ?
        grant
      : undefined,
  }));
};
