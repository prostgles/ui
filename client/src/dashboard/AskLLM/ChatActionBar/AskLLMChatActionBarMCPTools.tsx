import type { DBSSchema } from "@common/publishUtils";
import Popup from "@components/Popup/Popup";
import React, { useState } from "react";
import { usePrglCore } from "src/useAppState/PrglCoreContextProvider";
import { MCPServers } from "../../../pages/ServerSettings/MCPServers/MCPServers";
import { USER_TYPES } from "@common/authTypesAndConstants";
import { AskLLMChatMcpGrantPicker } from "../McpToolGrants/AskLLMChatMcpGrantPicker";
import { AskLLMChatActionBarMCPToolsBtn } from "./AskLLMChatActionBarMCPToolsBtn";
import Btn from "@components/Btn";
import { useMcpServerIcons } from "@pages/ServerSettings/MCPServers/MCPServerTools/useMcpServerIcons";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";
import { SvgIcon } from "@components/SvgIcon";
import { ChatActionBarBtnStyleProps } from "./AskLLMChatActionBar";

export const AskLLMChatActionBarMCPTools = ({
  activeChat,
}: {
  activeChat: DBSSchema["llm_chats"];
}) => {
  const { user } = usePrglCore();
  const isAdmin = user?.type === USER_TYPES.ADMIN;
  const [show, setShow] = useState<boolean | string>(false);

  return (
    <>
      <AskLLMChatActionBarMCPToolsBtn
        activeChat={activeChat}
        isAdmin={isAdmin}
        onClick={() => setShow(true)}
        data-command={show ? undefined : "LLMChatOptions.MCPTools"}
      />
      {isAdmin && <EnabledServers chatId={activeChat.id} onSelect={setShow} />}
      {show && (
        <Popup
          positioning="center"
          title="Allowed MCP Tools"
          contentClassName="py-1"
          clickCatchStyle={{ opacity: 1 }}
          onClickClose={false}
          data-command="LLMChatOptions.MCPTools"
          onClose={() => setShow(false)}
        >
          {isAdmin ?
            <MCPServers
              focusedServer={typeof show === "string" ? show : undefined}
              chatId={activeChat.id}
            />
          : <AskLLMChatMcpGrantPicker chat={activeChat} />}
        </Popup>
      )}
    </>
  );
};

const EnabledServers = ({
  chatId,
  onSelect,
}: {
  chatId: number;
  onSelect: (serverName: string) => void;
}) => {
  const { dbs } = usePrglCore();
  const { data: enabledServers = [] } = dbs.mcp_servers.useSubscribe(
    {
      enabled: true,
      $existsJoined: {
        llm_chats_allowed_mcp_tools: { chat_id: chatId },
      },
    },
    { select: { name: 1 } },
  );

  const { getIcon } = useMcpServerIcons();
  if (!enabledServers.length) {
    return null;
  }
  return (
    <ScrollFade className="oy-auto flex-row ">
      {enabledServers
        .filter((s) => {
          return (
            /** Is shown and configured through another button */
            s.name !== "db" &&
            /** Has tools that should rarely need changing */
            s.name !== "prostgles-ui" &&
            /** Has no config and no security implications */
            s.name !== "documents"
          );
        })
        .map((server) => {
          return (
            <Btn
              key={server.name}
              title={server.name}
              color="action"
              {...ChatActionBarBtnStyleProps}
              onClick={() => {
                onSelect(server.name);
              }}
              data-key={server.name}
              data-command="LLMChatOptions.EnabledMcpServer"
              iconNode={
                <SvgIcon size={18} icon={getIcon(server.name) ?? "Cog"} />
              }
            />
          );
        })}
    </ScrollFade>
  );
};
