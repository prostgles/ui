import { getMCPFullToolName, type AllowedChatTool } from "@common/mcpUtils";
import type { DBSSchema } from "@common/publishUtils";
import { getChatMcpTools } from "@src/McpHub/getChatMcpTools";
import {
  getAvailableMcpToolFilter,
  getMcpToolAccessFilter,
} from "@src/McpHub/getMcpToolAccessFilter";
import type { getJSONBSchemaAsJSONSchema } from "prostgles-types";
import type { DBS } from "../..";
import { getAgentGoalTools } from "./agentConstants";
import { getMcpToolsWithDynamicDescription } from "./prostglesLLMTools/getMcpToolsWithDynamicDescription";

export type GetLLMToolsArgs = {
  chat: DBSSchema["llm_chats"];
  dbs: DBS;
};

export type MCPToolSchema = {
  name: string;
  description: string;
  input_schema: ReturnType<typeof getJSONBSchemaAsJSONSchema>;
};

export const getLLMToolsAllowedInThisChat = async ({
  dbs,
  chat,
}: GetLLMToolsArgs): Promise<undefined | AllowedChatTool[]> => {
  const mcpTools = await getChatMcpTools(dbs, chat);
  const tools = new Map<string, AllowedChatTool>();
  if (mcpTools.some(({ grant }) => grant)) {
    for (const tool of await getMcpToolsWithDynamicDescription(dbs, mcpTools)) {
      if (tools.has(tool.name)) {
        throw new Error(`Tool name collision: ${tool.name}`);
      }
      tools.set(tool.name, tool);
    }
  }

  if (chat.agent_info && chat.agent_info.type !== "orchestrator") {
    const agentGoalTools = getAgentGoalTools(chat.agent_info);
    agentGoalTools.forEach((agentGoalTool) => {
      tools.set(agentGoalTool.name, {
        ...agentGoalTool,
        auto_approve: true,
        mode: "auto-approved-user-actionable",
        server_name: "",
        tool_name: agentGoalTool.name,
        server_config_id: null,
      });
    });
  }

  return Array.from(tools.values());
};

export const getAvailableToolNames = async ({ dbs, chat }: GetLLMToolsArgs) => {
  const access = await getMcpToolAccessFilter(dbs, chat);
  const mcpTools = await dbs.mcp_server_tools.find(
    getAvailableMcpToolFilter(access),
    {
      select: { server_name: 1, name: 1 },
    },
  );

  return mcpTools.map((t) => getMCPFullToolName(t.server_name, t.name));
};
