import {
  getMcpToolGrantKey,
  type McpToolGrant,
} from "@common/mcp/mcpToolAccess";
import { Select } from "@components/Select/Select";
import React from "react";
import type { McpToolGrantOption } from "./useMcpToolGrantOptions";

export const RequestedMcpToolGrantSelect = ({
  grant,
  options,
  onChange,
}: {
  grant: McpToolGrant;
  options: McpToolGrantOption[] | undefined;
  onChange: (grant: McpToolGrant) => void;
}) => {
  const toolOptions = options?.filter(
    (option) =>
      option.grant.server_name === grant.server_name &&
      option.grant.tool_name === grant.tool_name,
  );
  return (
    <Select
      size="small"
      showSelectedSublabel={true}
      placeholder={toolOptions ? "Tool unavailable" : "Loading MCP tools…"}
      value={getMcpToolGrantKey(grant)}
      fullOptions={toolOptions ?? []}
      onChange={(key) => {
        const selected = toolOptions?.find((option) => option.key === key);
        if (selected) {
          onChange(selected.grant);
        }
      }}
    />
  );
};
