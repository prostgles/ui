import {
  getJSONBSchemaAsJSONSchema,
  isDefined,
  isEmpty,
  type FullFilter,
} from "prostgles-types";
import type { DBS } from "../..";

import { getJsonSchemaAsTs } from "@common/getJsonSchemaAsTs";
import type { uiMcpSchema } from "@common/mcp/ui.mcp.schema";
import {
  getMCPFullToolName,
  getMCPToolNameParts,
  getProstglesMCPFullToolName,
  type AllowedChatTool,
} from "@common/mcpUtils";
import type { DBSSchema } from "@common/publishUtils";
import { getAgentGoalTools } from "./agentConstants";
import { getMCPServerTools } from "./prostglesLLMTools/getMCPServerTools";
import { getLLMToolInputSchema } from "./prostglesLLMTools/getLLMToolInputSchema";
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
  const { id: chatId } = chat;

  const isAgentChat =
    chat.agent_info && chat.agent_info.type !== "orchestrator";
  const llm_chats_allowed_mcp_tools =
    await dbs.llm_chats_allowed_mcp_tools.find({
      chat_id: chatId,
    });
  const allowedToolsFilter = (() => {
    const filter = {
      id: { $in: llm_chats_allowed_mcp_tools.map(({ tool_id }) => tool_id) },
      // $existsJoined: {
      //   llm_chats_allowed_mcp_tools: {
      //     chat_id: chatId,
      //   },
      // },
    } as const;
    if (isAgentChat) {
      const { serverName, toolName } = getMCPToolNameParts(
        getProstglesMCPFullToolName("prostgles-ui", "compact_context"),
      )!;
      return {
        $or: [filter, { name: toolName, server_name: serverName }],
      } as const satisfies FullFilter<DBSSchema["mcp_server_tools"], void>;
    }
    return filter;
  })();
  const { mcpTools: mcpToolsWithoutExtraInfo } = await getMCPServerTools(
    dbs,
    allowedToolsFilter,
  );
  const allowedMcpToolsWithInfo = mcpToolsWithoutExtraInfo
    .map(({ id, ...tool }) => {
      const info = llm_chats_allowed_mcp_tools.find(
        ({ tool_id }) => tool_id === id,
      );
      if (!info) return;
      return {
        ...tool,
        ...info,
        auto_approve: Boolean(info.auto_approve),
      } satisfies AllowedChatTool;
    })
    .filter(isDefined);

  const tools: Map<string, AllowedChatTool> = new Map();

  const { mcpTools } = await getMcpToolsWithDynamicDescription({
    dbs,
    allowedMcpToolsWithInfo,
  });

  /** Check for name collisions */
  [
    ...mcpTools.map((t) => {
      const toolNameParts = getMCPToolNameParts(t.name);
      if (!toolNameParts) {
        throw new Error(`Could not parse tool name parts for ${t.name}`);
      }
      return {
        ...t,
        tool_name: toolNameParts.toolName,
        server_name: toolNameParts.serverName,
      } satisfies AllowedChatTool;
    }),
  ].forEach((tool) => {
    const { name } = tool;
    if (tools.has(name)) {
      throw new Error(
        `Tool name collision: ${name} is used by both MCP tool and/or other function`,
      );
    }
    tools.set(name, tool);
  });

  if (chat.agent_info && chat.agent_info.type !== "orchestrator") {
    const agentGoalTools = getAgentGoalTools(chat.agent_info);
    agentGoalTools.forEach((agentGoalTool, index) => {
      tools.set(agentGoalTool.name, {
        ...agentGoalTool,
        auto_approve: true,
        mode: "auto-approved-user-actionable",
        server_name: "",
        tool_name: agentGoalTool.name,
        tool_id: -1 - index, // avoid collision with normal tools
      });
    });
  }

  return Array.from(tools.values());
};

export const getAdvertisedChatTools = (
  tools: AllowedChatTool[] | undefined,
  chat: Pick<DBSSchema["llm_chats"], "options">,
) => {
  if (!tools) return;
  const toolList = tools.map((tool) => ({
    ...tool,
    input_schema: getLLMToolInputSchema(
      tool.server_name,
      tool.tool_name,
      tool.input_schema,
    ),
  }));
  const { mcpToolSchemaMode } = chat.options ?? {};
  if (mcpToolSchemaMode) {
    return toolList.map((toolSchema) => {
      const { input_schema, description, ...toolInfo } = toolSchema;

      const nonHiddenSchemaToolNames = [
        "get_specific_tool_schemas",
        "ask_user_questions",
        "request_tool_access",
        "compact_context",
        "get_tool_list",
      ] as const satisfies (keyof typeof uiMcpSchema)[];
      if (
        nonHiddenSchemaToolNames.some(
          (toolName) =>
            toolInfo.name ===
            getProstglesMCPFullToolName("prostgles-ui", toolName),
        )
      ) {
        return toolSchema;
      }
      return {
        ...toolInfo,
        input_schema: {},
        description:
          mcpToolSchemaMode === "hide-schemas-and-descriptions" ?
            "Must use 'get_specific_tool_schemas' tool to see description and input schema for this tool"
          : isEmpty(input_schema) ? description
          : [
              description,
              `\nThe tool acceppts the following input (must be valid json) expressed in typescript types:`,
              "```typescript",
              getJsonSchemaAsTs(input_schema),
              "```",
            ].join("\n"),
      };
    });
  }
  return toolList;
};

export const getAllToolNames = async (dbs: DBS): Promise<string[]> => {
  const mcpTools = await dbs.mcp_server_tools.find();

  return mcpTools.map((t) => getMCPFullToolName(t.server_name, t.name));
};
