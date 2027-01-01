import {
  getMcpToolGrantKey,
  type McpToolGrant,
} from "@common/mcp/mcpToolAccess";
import { Select } from "@components/Select/Select";
import React from "react";
import { useMcpToolGrantOptions } from "../McpToolGrants/useMcpToolGrantOptions";

export const McpToolGrantSelect = ({
  connectionId,
  grants,
  onChange,
}: {
  connectionId: string;
  grants: readonly McpToolGrant[];
  onChange: (grants: McpToolGrant[]) => void;
}) => {
  const options = useMcpToolGrantOptions(connectionId, grants, "rule");
  return (
    <Select
      data-command="AskLLMAccessControl.McpTools"
      label="Allowed MCP tools and configurations"
      multiSelect={true}
      value={grants.map(getMcpToolGrantKey)}
      disabledInfo={
        !options ? "Loading MCP tools…"
        : !options.length ?
          "No MCP tools available"
        : undefined
      }
      fullOptions={options ?? []}
      onChange={(keys) => {
        const selected = new Set(keys);
        onChange(
          options
            ?.filter(({ key }) => selected.has(key))
            .map(({ grant }) => grant) ?? [],
        );
      }}
    />
  );
};
