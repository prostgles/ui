import React, { useMemo, useState } from "react";

import { isDefined } from "@common/filterUtils";
import { getMCPFullToolName } from "@common/mcpUtils";
import type { DBSSchema } from "@common/publishUtils";
import { getConnectionPaths, getEntries } from "@common/utils";
import Btn, { type BtnProps } from "@components/Btn";
import { Marked } from "@components/Chat/Marked";
import Chip from "@components/Chip";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRowWrap } from "@components/Flex";
import Popup from "@components/Popup/Popup";
import { NavLink } from "react-router";
import { CodeEditorWithSaveButton } from "src/dashboard/CodeEditor/CodeEditorWithSaveButton";
import type { LoadedSuggestions } from "src/dashboard/Dashboard/dashboardUtils";
import { isEmpty } from "../../../utils/utils";
import { ProstglesMCPToolsWithUI } from "../Chat/AskLLMChatMessages/ProstglesToolUseMessage/ProstglesToolUseMessage";
import type { AskLLMToolApproveState } from "./useAskLLMToolApprover";

export type AskLLMToolsProps = {
  workspaceId: string | undefined;
  loadedSuggestions: LoadedSuggestions | undefined;
  onOpenChat: (selectedChatId: number) => void;
  openedChatId: number | undefined;
  connectionId: string;
} & AskLLMToolApproveState;

export const AskLLMToolApprover = (props: AskLLMToolsProps) => {
  const {
    loadedSuggestions,
    workspaceId,
    onOpenChat,
    openedChatId,
    dbSchemaForPrompt,
    requests,
    respond,
    showRequestId,
    setShowRequestId,
    connectionId,
  } = props;

  const [ignoredRequestIds, setIgnoredRequestIds] = useState<number[]>([]);
  const nonIgnoredRequests = useMemo(
    () => requests?.filter((r) => !ignoredRequestIds.includes(r.id)),
    [requests, ignoredRequestIds],
  );
  const requestItem =
    showRequestId ?
      requests?.find(({ id }) => id == showRequestId)
    : nonIgnoredRequests?.[0];

  const toolUse = useMemo(() => {
    if (!requestItem) return;
    const { input, tool_use_id, source, llm_messages } = requestItem;
    const toolUseMessage = llm_messages[0];
    if (source.type === "proxy") {
      return { state: "ok", input } as const;
    }
    if (!toolUseMessage) {
      return { state: "error" } as const;
    }
    const inputFromMessage = toolUseMessage.message
      .map((content) =>
        content.type === "tool_use" && content.id === tool_use_id ?
          content
        : undefined,
      )
      .find(isDefined)?.input;

    return {
      state: "ok",
      input: inputFromMessage,
    } as const;
  }, [requestItem]);
  if (!requestItem || (openedChatId !== undefined && !showRequestId)) {
    return null;
  }

  const {
    chat_id,
    server_name,
    tool_name,
    input,
    tool_use_id,
    mcp_server_tools,
    source,
  } = requestItem;
  const { annotations } = mcp_server_tools[0] ?? {};
  const { title: toolTitle, ...hints } = annotations ?? {};
  const { connections } = requestItem;
  const description =
    requestItem.mcp_server_tools[0]?.description ??
    "Could not find tool description";
  const name = getMCPFullToolName(server_name, tool_name);
  const ToolUI = ProstglesMCPToolsWithUI[name];
  const differentConnection =
    requestItem.connection_id !== connectionId ?
      connections.find((c) => c.id === requestItem.connection_id)
    : undefined;

  const btnDestructiveToolHint: Pick<BtnProps, "title" | "color"> =
    annotations?.readOnlyHint === false ?
      {
        title:
          "Not read-only hint: This tool may perform actions that can modify data.",
        color: "warn",
      }
    : annotations?.destructiveHint ?
      {
        title:
          "Destructive hint: This tool may perform actions that can modify or delete data.",
        color: "danger",
      }
    : {
        color: "action",
        title: undefined,
      };

  if (toolUse?.state === "error" || !toolUse?.input) {
    return (
      <ErrorComponent error="Tool use message not found for this request" />
    );
  }

  return (
    <Popup
      title={
        <span className="ws-wrap" style={{ overflowWrap: "anywhere" }}>
          Allow {server_name}.{tool_name}?
        </span>
      }
      showFullscreenToggle={{}}
      onClose={() => {
        setIgnoredRequestIds((prev) => [...prev, requestItem.id]);
        if (showRequestId) {
          setShowRequestId(undefined);
        }
      }}
      clickCatchStyle={{ opacity: 1 }}
      rootStyle={{ width: "min(42rem, calc(100vw - 1rem))" }}
      contentStyle={{
        maxWidth: "min(800px, 100vw)",
        width: "100%",
      }}
      contentClassName="p-1 f-1 as-center ta-start"
      footerButtons={[
        {
          label: "Deny",
          color: "danger",
          variant: "faded",
          "data-command": "AskLLMToolApprover.Deny",
          className: "mr-auto",
          onClickPromise: async () => {
            await respond({
              id: requestItem.id,
              response: "deny",
              schema: dbSchemaForPrompt,
            });
          },
        },
        {
          label: "Allow once",
          variant: "filled",
          ...btnDestructiveToolHint,
          "data-command": "AskLLMToolApprover.AllowOnce",
          onClickPromise: async () => {
            await respond({
              id: requestItem.id,
              response: "approve",
              schema: dbSchemaForPrompt,
            });
          },
        },
        {
          label: "Allow always",
          variant: "faded",
          ...btnDestructiveToolHint,
          "data-command": "AskLLMToolApprover.AllowAlways",
          onClickPromise: async () => {
            await respond({
              id: requestItem.id,
              response: "auto-approve",
              schema: dbSchemaForPrompt,
            });
          },
        },
      ]}
    >
      <FlexCol className="f-1">
        {(differentConnection || source.type === "proxy") && (
          <FlexRowWrap className="gap-p5">
            {differentConnection && (
              <NavLink to={getConnectionPaths(differentConnection).dashboard}>
                {differentConnection.name}
              </NavLink>
            )}
            {source.type === "proxy" && (
              <Chip color="blue">Requested from container</Chip>
            )}
            <Btn
              size="small"
              color="action"
              data-command="AskLLMToolApprover.ShowChat"
              onClick={() => onOpenChat(chat_id)}
            >
              Show chat
            </Btn>
          </FlexRowWrap>
        )}
        {toolTitle && <strong>{toolTitle}</strong>}
        {!isEmpty(hints) && (
          <FlexRowWrap className="gap-p5">
            <span>Server-reported hints</span>
            {getEntries(annotationLabels).map(([key, labels]) => {
              const hint = hints[key];
              if (hint === undefined) return null;
              return (
                <Chip
                  key={key}
                  title={`Tool hint: ${key}`}
                  color={
                    key === "destructiveHint" && hint ? "red"
                    : (
                      (key === "openWorldHint" && hint) ||
                      (key === "readOnlyHint" && !hint)
                    ) ?
                      "orange"
                    : "blue"
                  }
                >
                  {hint ? labels.yes : labels.no}
                </Chip>
              );
            })}
          </FlexRowWrap>
        )}
        <Marked
          style={{ maxHeight: "200px" }}
          className="ta-start"
          content={description}
          codeHeader={undefined}
          loadedSuggestions={undefined}
          sqlHandler={undefined}
        />
        {!isEmpty(input) && (
          <>
            {ToolUI ?
              <ToolUI.component
                chatId={chat_id}
                toolUseContent={{
                  type: "tool_use",
                  id: tool_use_id,
                  name,
                  input: toolUse.input,
                }}
                resultContent={undefined}
                workspaceId={workspaceId}
                loadedSuggestions={loadedSuggestions}
                isShownInToolUseRequest={true}
              />
            : <CodeEditorWithSaveButton
                label="Input"
                value={JSON.stringify(input, null, 2)}
                language="json"
              />
            }
          </>
        )}
      </FlexCol>
    </Popup>
  );
};

const annotationLabels = {
  readOnlyHint: { yes: "Read-only", no: "May modify data" },
  destructiveHint: {
    yes: "May make destructive changes",
    no: "Additive changes only",
  },
  openWorldHint: { yes: "External access", no: "Closed environment" },
  idempotentHint: {
    yes: "Idempotent",
    no: "Repeated calls may have additional effects",
  },
} satisfies Record<
  Exclude<
    keyof NonNullable<DBSSchema["mcp_server_tools"]["annotations"]>,
    "title"
  >,
  { yes: string; no: string }
>;
