import type { DBSSchemaForInsert } from "@common/publishUtils";
import { pickKeys } from "prostgles-types";
import { DBS } from "..";
import type { McpHub } from "./AnthropicMcpHub/McpHub";
import { startMcpHub } from "./AnthropicMcpHub/startMcpHub";
import { getProstglesMCPServer } from "./ProstglesMcpHub/ProstglesMCPServers";
import { getBuiltInMcpTools } from "./getBuiltInMcpTools";

export const updateMcpServerTools = async (
  dbs: DBS,
  serverName: string,
  mcpHub: McpHub,
  ignoreIfNotConnected = false,
) => {
  const tools = await (async () => {
    const prostglesMCP = getProstglesMCPServer(serverName);
    if (prostglesMCP) {
      return getBuiltInMcpTools(prostglesMCP.definition.tools);
    }
    const handlers = mcpHub.getClientHandlers(serverName);
    if (!handlers) {
      if (ignoreIfNotConnected) {
        return [];
      }
      throw new Error(
        `No connection found for MCP server: ${serverName}. Make sure it is enabled`,
      );
    }
    return (await handlers.fetchToolsList()).map((tool) => ({
      ...pickKeys(tool, ["name", "description", "inputSchema"]),
      outputSchema: tool.outputSchema ?? null,
      annotations: tool.annotations ?? null,
      icons: tool.icons ?? null,
      mode: null,
    }));
  })();

  if (!tools.length && ignoreIfNotConnected) {
    return 0;
  }

  await dbs.tx(async (tx) => {
    await tx.mcp_server_tools.delete({
      server_name: serverName,
      name: { $nin: tools.map((t) => t.name) },
    });
    // .catch((e) => {
    //   console.error(
    //     `Error deleting MCP server tools for server ${serverName}:`,
    //     e,
    //   );
    // });
    if (tools.length) {
      await tx.mcp_server_tools.insertMany(
        tools.map(
          (tool): DBSSchemaForInsert["mcp_server_tools"] => ({
            ...tool,
            server_name: serverName,
          }),
        ),
        {
          onConflict: "DoUpdate",
        },
      );
    }
  });
  return tools.length;
};

export const reloadMcpServerTools = async (dbs: DBS, serverName: string) => {
  const mcpHub = await startMcpHub(dbs);
  return updateMcpServerTools(dbs, serverName, mcpHub);
};
