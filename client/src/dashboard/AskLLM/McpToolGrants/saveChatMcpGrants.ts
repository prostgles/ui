import { chatMcpToolKey, type McpToolGrant } from "@common/mcp/mcpToolAccess";
import type { DBSSchemaForInsert } from "@common/publishUtils";
import type { DBS } from "src/dashboard/Dashboard/DBS";

/* Switching configs replaces the chat's existing grant for that tool. */
export const saveChatMcpGrants = (
  dbs: DBS,
  chatId: number,
  grants: McpToolGrant[],
  autoApprove: boolean,
) =>
  dbs.llm_chats_allowed_mcp_tools.insertMany(
    grants.map(
      (grant) =>
        ({
          ...grant,
          chat_id: chatId,
          auto_approve: autoApprove,
        }) satisfies DBSSchemaForInsert["llm_chats_allowed_mcp_tools"],
    ),
    {
      onConflict: {
        action: "DoUpdate",
        conflictColumns: chatMcpToolKey,
      },
    },
  );
