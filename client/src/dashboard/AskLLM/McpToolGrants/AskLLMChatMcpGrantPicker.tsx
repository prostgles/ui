import { getMcpToolGrantKey } from "@common/mcp/mcpToolAccess";
import type { DBSSchema } from "@common/publishUtils";
import ErrorComponent from "@components/ErrorComponent";
import { SearchList } from "@components/SearchList/SearchList";
import { useMCPChatAllowedTools } from "@pages/ServerSettings/MCPServers/useMCPChatAllowedTools";
import React, { useState } from "react";
import { usePrglCore } from "src/useAppState/PrglCoreContextProvider";
import { saveChatMcpGrants } from "./saveChatMcpGrants";
import { useMcpToolGrantOptions } from "./useMcpToolGrantOptions";

export const AskLLMChatMcpGrantPicker = ({
  chat,
}: {
  chat: DBSSchema["llm_chats"];
}) => {
  const { dbs } = usePrglCore();
  const { llm_chats_allowed_mcp_tools: grants } = useMCPChatAllowedTools(
    dbs,
    chat.id,
  );
  const options = useMcpToolGrantOptions(chat.connection_id, grants, "chat");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>();
  if (!options) {
    return <div>Loading MCP tools…</div>;
  }
  if (!options.length) {
    return <div>No MCP tools available</div>;
  }

  const selectedKeys = new Set(grants?.map(getMcpToolGrantKey));
  return (
    <>
      <SearchList
        label="Selecting another configuration replaces the current one."
        checkboxVariant="micro"
        items={options.map(({ grant, ...option }) => ({
          ...option,
          checked: selectedKeys.has(option.key),
          disabledInfo: saving ? "Saving changes" : undefined,
          onPress: async () => {
            if (saving) {
              return;
            }
            setSaving(true);
            setError(undefined);
            try {
              if (selectedKeys.has(option.key)) {
                await dbs.llm_chats_allowed_mcp_tools.delete({
                  chat_id: chat.id,
                  ...grant,
                });
              } else {
                await saveChatMcpGrants(dbs, chat.id, [grant], false);
              }
            } catch (error) {
              setError(error);
            } finally {
              setSaving(false);
            }
          },
        }))}
      />
      {Boolean(error) && <ErrorComponent error={error} />}
    </>
  );
};
