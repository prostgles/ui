import {
  PROSTGLES_MCP_SERVER_CONFIGS,
  PROSTGLES_MCP_SERVERS_AND_TOOLS,
} from "@common/prostglesMcp";
import { fromEntries, getEntries } from "@common/utils";
import type { McpTool } from "@src/McpHub/AnthropicMcpHub/McpTypes";
import { getServiceManager } from "@src/ServiceManager/getServiceManager";
import { getJSONBSchemaAsJSONSchema } from "prostgles-types";
import type {
  ProstglesMcpServerDefinition,
  ProstglesMcpServerHandler,
  ProstglesMcpServerHandlerTyped,
} from "../../ProstglesMCPServerTypes";
import { getSnapshotTool } from "./tools/getSnapshot.tool";
import { getDocumentTextTool } from "./tools/getDocumentText.tool";
import { fetchTool } from "./tools/fetch.tool";

const tools = PROSTGLES_MCP_SERVERS_AND_TOOLS["web"];

const definition = {
  icon_path: "Web",
  label: "Web Search",
  description: "Search the web for information",
  config_schema: PROSTGLES_MCP_SERVER_CONFIGS["web"],
  tools,
} as const satisfies ProstglesMcpServerDefinition;

export type WebMcpDefinition = typeof definition;

const handler = {
  start: () => {
    const serviceManager = getServiceManager();

    return {
      stop: () => {},
      tools: {
        fetch: fetchTool,
        websearch: async (toolArguments, { clientReq }) => {
          const clientIp =
            clientReq?.httpReq?.ip ||
            clientReq?.socket?.handshake.address ||
            "127.0.0.1";
          const webSearchService =
            await serviceManager.getServiceWithRetries("webSearchSearxng");
          const result = await webSearchService.endpoints["/search"](
            { ...toolArguments, format: "json" },
            {
              headers: {
                "X-Forwarded-For": clientIp,
                "X-Real-IP": clientIp,
              },
            },
          );

          return result.results;
        },
        get_snapshot: getSnapshotTool,
        get_document_text: getDocumentTextTool,
      },
      fetchTools: () => {
        return fromEntries(
          getEntries(tools).map(([name, { schema, description }]) => [
            name,
            {
              name,
              description,
              inputSchema: getJSONBSchemaAsJSONSchema(
                "",
                "",
                schema,
              ) as McpTool["inputSchema"],
            },
          ]),
        );
      },
    };
  },
} satisfies ProstglesMcpServerHandlerTyped<WebMcpDefinition>;

export const WebMCPServer = {
  definition,
  handler: handler as ProstglesMcpServerHandler,
};
