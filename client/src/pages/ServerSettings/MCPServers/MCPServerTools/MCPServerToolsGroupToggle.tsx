import { useOnErrorAlert } from "@components/AlertProvider";
import { Checkbox } from "@components/Checkbox";
import { FlexRow } from "@components/Flex";
import React from "react";
import type { MCPChatAllowedTools } from "../useMCPChatAllowedTools";
import type { useMCPServerEnable } from "../MCPServerConfig/useMCPServerEnable";
import type { MCPServerListTool } from "../useMCPServersListProps";

export const MCPServerToolsGroupToggle = ({
  tools,
  allowedTools,
  onToggleTools,
}: {
  tools: MCPServerListTool[];
  allowedTools: MCPChatAllowedTools | undefined;
  onToggleTools: ReturnType<typeof useMCPServerEnable>["onToggleTools"];
}) => {
  const { onErrorAlert } = useOnErrorAlert();
  const read = tools.filter((tool) => tool.annotations?.readOnlyHint === true);
  const write = tools.filter(
    (tool) => tool.annotations?.readOnlyHint === false,
  );

  return (
    <FlexRow>
      {[
        { label: "Read", tools: read },
        { label: "Write", tools: write },
      ].map(({ label, tools }) => {
        if (!tools.length) {
          return null;
        }
        const names = tools.map((tool) => tool.name);
        return (
          <Checkbox
            key={label}
            label={label}
            style={{ fontWeight: 300 }}
            checked={
              !!allowedTools?.some(({ tool_name }) => names.includes(tool_name))
            }
            variant="micro"
            onChange={({ currentTarget: { checked } }) => {
              void onErrorAlert(() =>
                onToggleTools(names, checked ? "approve" : "remove"),
              );
            }}
          />
        );
      })}
    </FlexRow>
  );
};
