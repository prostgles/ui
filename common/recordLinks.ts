import type { DBGeneratedSchema, DBSchema } from "./DBGeneratedSchema";
import type { FullFilter } from "prostgles-types";
import { getProstglesMCPFullToolName } from "./mcpUtils";

export const recordReferenceTool = getProstglesMCPFullToolName("db", "find");
export const recordHrefKey = "recordHref";

export const getRecordReferenceCallFilter = (chatId: number) =>
  ({
    chat_id: chatId,
    mcp_full_tool_name: recordReferenceTool,
    tool_use_id: { $ne: "" },
    output: { $ne: null },
    error: null,
  }) satisfies FullFilter<DBSchema["mcp_server_tool_calls"], DBGeneratedSchema>;
