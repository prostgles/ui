import { getJsonSchemaAsTs } from "@common/getJsonSchemaAsTs";
import type { uiMcpSchema } from "@common/mcp/ui.mcp.schema";
import {
  getProstglesMCPFullToolName,
  type AllowedChatTool,
} from "@common/mcpUtils";
import type { DBSSchema } from "@common/publishUtils";
import { isEmpty } from "prostgles-types";
import { getLLMToolInputSchema } from "./prostglesLLMTools/getLLMToolInputSchema";

export const getAdvertisedChatTools = (
  tools: AllowedChatTool[] | undefined,
  chat: Pick<DBSSchema["llm_chats"], "options">,
) => {
  if (!tools) {
    return;
  }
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
              `\nThe tool accepts the following input (must be valid json) expressed in typescript types:`,
              "```typescript",
              getJsonSchemaAsTs(input_schema),
              "```",
            ].join("\n"),
      };
    });
  }
  return toolList;
};
