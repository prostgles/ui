import type { DBSSchema } from "@common/publishUtils";
import type { SelectTyped } from "prostgles-types";
import React, { useMemo, useState } from "react";
import type { DBS } from "../../../dashboard/Dashboard/DBS";
import type { FieldConfig } from "../../../dashboard/SmartCard/SmartCard";
import { MCPServerHeaderCheckbox } from "./MCPServerHeaderCheckbox";
import { MCPServerTools } from "./MCPServerTools/MCPServerTools";
import { useMCPChatAllowedTools } from "./useMCPChatAllowedTools";
import { isDefined } from "@common/filterUtils";

const toolFields = {
  name: 1,
  description: 1,
  annotations: 1,
} satisfies SelectTyped<DBSSchema["mcp_server_tools"]>;

export type MCPServerListTool = Pick<
  DBSSchema["mcp_server_tools"],
  keyof typeof toolFields
>;

export type MCPServerWithToolAndConfigs = DBSSchema["mcp_servers"] & {
  mcp_server_tools: MCPServerListTool[];
  mcp_server_configs: DBSSchema["mcp_server_configs"][];
  mcp_server_logs: DBSSchema["mcp_server_logs"][];
};

export const useMCPServersListProps = (
  chatId: number | undefined,
  dbs: DBS,
  focusedServer?: string,
) => {
  const [focusedServerName, setFocusedServerName] = useState(focusedServer);

  const { llm_chats_allowed_mcp_tools } = useMCPChatAllowedTools(dbs, chatId);
  const chatContext = useMemo(() => {
    if (isDefined(chatId) && llm_chats_allowed_mcp_tools) {
      return {
        chatId,
        llm_chats_allowed_mcp_tools,
      };
    }
    return undefined;
  }, [chatId, llm_chats_allowed_mcp_tools]);

  const filter = useMemo(() => {
    return !focusedServerName ? undefined : (
        {
          name: focusedServerName,
        }
      );
  }, [focusedServerName]);

  const fieldConfigs = useMemo(
    () =>
      [
        {
          name: "name",
          label: "",
          renderMode: "full",
          render: (_, mcpServer) => (
            <MCPServerHeaderCheckbox
              mcpServer={mcpServer}
              chatContext={chatContext}
              dbs={dbs}
            />
          ),
        },
        {
          name: "icon_bytes",
          hide: true,
        },
        {
          name: "mcp_server_configs",
          select: "*",
          hide: true,
        },
        {
          name: "mcp_server_logs",
          select: "*",
          hide: true,
        },
        {
          name: "mcp_server_tools",
          select: toolFields,
          renderMode: "valueNode",
          className: "o-unset",
          render: (tools: MCPServerListTool[], server) => {
            return (
              <MCPServerTools
                server={server}
                tools={tools}
                chatContext={chatContext}
                dbs={dbs}
              />
            );
          },
        },
        ...(
          [
            "installed",
            "config_schema",
            "enabled",
            "source",
            "command",
            "icon_path",
          ] as const
        ).map((name) => ({
          name,
          hide: true,
        })),
      ] satisfies FieldConfig<MCPServerWithToolAndConfigs>[],
    [chatContext, dbs],
  );

  return {
    focusedServerName,
    setFocusedServerName,
    filter,
    fieldConfigs,
    chatContext,
  };
};
