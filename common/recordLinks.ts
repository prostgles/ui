import type { DBGeneratedSchema, DBSchema } from "./DBGeneratedSchema";
import type { FullFilter } from "prostgles-types";
import { dbReadTools } from "./mcp/db.mcp.schema";
import { getProstglesMCPFullToolName } from "./mcpUtils";

export const recordReferenceTools = dbReadTools.map((name) =>
  getProstglesMCPFullToolName("db", name),
);
export const recordHrefKey = "recordHref";

export const getRecordReferenceCallFilter = (chatId: number) =>
  ({
    chat_id: chatId,
    mcp_full_tool_name: { $in: recordReferenceTools },
    tool_use_id: { $ne: "" },
    output: { $ne: null },
    error: null,
  }) satisfies FullFilter<DBSchema["mcp_server_tool_calls"], DBGeneratedSchema>;
