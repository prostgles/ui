import {
  getMcpToolGrantKey,
  isAdminOnlyMcpServer,
  type McpToolGrant,
  type McpToolOption,
} from "@common/mcp/mcpToolAccess";
import type { FullOption } from "@components/Select/Select";
import { useFetch } from "prostgles-client";
import { useCallback } from "react";
import { usePrglCore } from "src/useAppState/PrglCoreContextProvider";

export type McpToolGrantOption = FullOption & { grant: McpToolGrant };
type GrantTarget = "chat" | "rule";

export const useMcpToolGrantOptions = (
  connectionId: string | null,
  grants: readonly McpToolGrant[] | undefined,
  target: GrantTarget,
) => {
  const availableTools = useAvailableMcpTools(connectionId);
  if (!grants || !availableTools) {
    return;
  }
  return getMcpToolGrantOptions(availableTools, grants, target);
};

export const useAvailableMcpTools = (connectionId: string | null) => {
  const { dbsMethods } = usePrglCore();
  const fetchTools = useCallback(async () => {
    if (connectionId) {
      return dbsMethods.getMcpToolOptions?.({ connectionId });
    }
  }, [dbsMethods, connectionId]);
  return useFetch(fetchTools).data;
};

const getMcpToolGrantOptions = (
  availableTools: McpToolOption[],
  grants: readonly McpToolGrant[],
  target: GrantTarget,
) => {
  const options = new Map<string, McpToolGrantOption>();
  for (const { requiresConfiguration, ...grant } of availableTools) {
    if (target === "rule" && isAdminOnlyMcpServer(grant.server_name)) {
      continue;
    }
    if (requiresConfiguration && target === "chat") {
      continue;
    }
    const option = getOption(grant);
    if (requiresConfiguration) {
      option.subLabel = "Setup required";
      option.disabledInfo = "Add a server configuration in MCP server settings";
    }
    options.set(option.key, option);
  }

  /* Missing or disabled grants must still be removable. */
  for (const grant of grants) {
    const option = getOption(grant);
    const existing = options.get(option.key);
    if (existing && !existing.disabledInfo) {
      continue;
    }
    option.subLabel = [option.subLabel, `Unavailable · Remove from ${target}`]
      .filter(Boolean)
      .join(" · ");
    options.set(option.key, option);
  }
  return [...options.values()];
};

const getOption = (grant: McpToolGrant): McpToolGrantOption => ({
  grant,
  key: getMcpToolGrantKey(grant),
  label: `${grant.server_name} / ${grant.tool_name}`,
  subLabel:
    grant.server_config_id === null ?
      undefined
    : `Configuration #${grant.server_config_id}`,
});
