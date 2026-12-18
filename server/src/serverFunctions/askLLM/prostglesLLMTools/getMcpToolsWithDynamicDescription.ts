import { getMCPFullToolName, type AllowedChatTool } from "@common/mcpUtils";
import type { getChatMcpTools } from "@src/McpHub/getChatMcpTools";
import type { DBS } from "@src/index";
import { getProstglesMcpHub } from "@src/McpHub/ProstglesMcpHub/ProstglesMcpHub";

export const getMcpToolsWithDynamicDescription = async (
  dbs: DBS,
  mcpTools: Awaited<ReturnType<typeof getChatMcpTools>>,
) => {
  /* Build schemas from all available tools, then expose only granted tools. */
  const toolsAllowed = mcpTools.filter(({ grant }) => grant);
  const hub = await getProstglesMcpHub(dbs);
  const dynamicTools = new Map(
    await Promise.all(
      hub
        .getServers()
        .map(
          async ([name, { fetchTools }]) =>
            [name, await fetchTools(dbs, { mcpTools, toolsAllowed })] as const,
        ),
    ),
  );

  return mcpTools.flatMap((tool) => {
    const { grant } = tool;
    if (!grant) {
      return [];
    }
    const server = dynamicTools.get(tool.server_name);
    const dynamicTool = server?.[tool.name];
    const name = getMCPFullToolName(tool.server_name, tool.name);
    if (server && !dynamicTool) {
      throw new Error(
        `Tool ${name} not found in ${tool.server_name} server tools`,
      );
    }
    return {
      ...grant,
      name,
      mode: tool.mode,
      description: dynamicTool?.description ?? tool.description,
      input_schema: dynamicTool?.inputSchema ?? tool.inputSchema,
      auto_approve: Boolean(grant.auto_approve),
    } satisfies AllowedChatTool;
  });
};
