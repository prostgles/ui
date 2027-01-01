import { PROSTGLES_MCP_SERVERS_AND_TOOLS } from "@common/prostglesMcp";
import { USER_TYPES } from "@common/authTypesAndConstants";
import {
  getMcpToolGrantKey,
  getMcpToolKey,
  type McpToolGrant,
} from "@common/mcp/mcpToolAccess";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol } from "@components/Flex";
import { FooterButtons } from "@components/Popup/FooterButtons";
import { mdiCheck, mdiCheckAll } from "@mdi/js";
import { usePrgl } from "@pages/ProjectConnection/PrglContextProvider";
import React, { useState } from "react";
import { RequestedMcpToolGrantSelect } from "src/dashboard/AskLLM/McpToolGrants/RequestedMcpToolGrantSelect";
import { saveChatMcpGrants } from "src/dashboard/AskLLM/McpToolGrants/saveChatMcpGrants";
import { useMcpToolGrantOptions } from "src/dashboard/AskLLM/McpToolGrants/useMcpToolGrantOptions";
import { DatabaseAccessEditor } from "src/dashboard/DatabaseAccessEditor/DatabaseAccessEditor";
import type { ProstglesMCPToolsProps } from "../ProstglesToolUseMessage";
import { McpToolAccess } from "./AgenticWorkflow/McpToolAccess";
import { useJSONBParsedData } from "./common/useJSONBParsedData";
import { useSendToolUseResult } from "./common/useSendToolUseResult";
import { useTypedToolUseResultDataV2 } from "./common/useTypedToolUseResultData";

export const RequestToolAccess = ({
  toolUseContent,
  resultContent,
  chatId,
}: ProstglesMCPToolsProps) => {
  const { dbs, connectionId, user } = usePrgl();
  const isAdmin = user?.type === USER_TYPES.ADMIN;
  const [serverConfigs, setServerConfigs] = useState<Record<string, number>>(
    {},
  );
  const [selectedGrants, setSelectedGrants] = useState<
    Record<string, McpToolGrant>
  >({});
  const { schema, outputSchema } =
    PROSTGLES_MCP_SERVERS_AND_TOOLS["prostgles-ui"]["request_tool_access"];
  const input = useJSONBParsedData(toolUseContent.input, schema);
  const result = useTypedToolUseResultDataV2(resultContent, outputSchema);
  /* Old numeric references are display-only. */
  const legacyResult = useTypedToolUseResultDataV2(
    result?.error ? resultContent : undefined,
    {
      type: {
        status: outputSchema.type.status,
        validatedTools: {
          arrayOfType: { id: "number", server_name: "string" },
        },
      },
    } as const,
  )?.data;
  const { databaseAccess: dbAccess, mcpServerTools } = input.data ?? {};
  const status = result?.data?.status ?? legacyResult?.status;
  const validatedTools = result?.data?.validatedTools ?? [];
  const needsGrantOptions = !isAdmin && !status && !!validatedTools.length;
  const options = useMcpToolGrantOptions(
    needsGrantOptions ? connectionId : null,
    [],
    "chat",
  );
  /* Admins pick a config per server. Other users pick one per tool. */
  const grants = validatedTools.map(
    (grant) =>
      selectedGrants[getMcpToolKey(grant.server_name, grant.tool_name)] ?? {
        ...grant,
        server_config_id:
          serverConfigs[grant.server_name] ?? grant.server_config_id,
      },
  );
  /* A grant may have been revoked since the assistant requested it. */
  const disabledInfo =
    !needsGrantOptions ? undefined
    : !options ? "Loading MCP tools…"
    : (
      grants.some(
        (grant) =>
          !options.some(({ key }) => key === getMcpToolGrantKey(grant)),
      )
    ) ?
      "Select an available configuration for each requested tool"
    : undefined;

  const { sendToolUseResult } = useSendToolUseResult();
  const onAddTools = async (state: "approved" | "auto_approve" | "deny") => {
    if (state !== "deny") {
      if (grants.length) {
        await saveChatMcpGrants(dbs, chatId, grants, state === "auto_approve");
      }
      if (dbAccess) {
        await dbs.llm_chats.update(
          { id: chatId },
          { db_data_permissions: dbAccess },
        );
      }
    }
    /* Keep the reviewed configurations in the chat even on denial. */
    await sendToolUseResult({
      chatId,
      toolName: toolUseContent.name,
      toolUseId: toolUseContent.id,
      type: "tool-use-result-confirmation",
      content: [
        {
          type: "text",
          text: JSON.stringify({
            status: state === "deny" ? "denied" : "approved",
            validatedTools: grants,
          } satisfies NonNullable<typeof result>["data"]),
        },
      ],
    });
  };

  return (
    <FlexCol
      data-command="RequestToolAccess"
      className="rounded b b-color shadow"
    >
      <FlexCol className="p-1">
        <div className="font-medium text-lg">
          {status === "approved" ?
            "Added tool access"
          : status === "denied" ?
            "Denied tool access"
          : "Requesting tool access"}
        </div>
        {legacyResult && !status && (
          <div>
            This request has expired. Ask the assistant to request access again.
          </div>
        )}
        {!legacyResult && !status && (
          <div className="text-0p5">
            The assistant is requesting access to{" "}
            {mcpServerTools ?
              <strong>mcp tools</strong>
            : null}
            {mcpServerTools && dbAccess ? " and " : " "}
            {dbAccess ?
              <strong>database</strong>
            : null}
            . Please review the request and grant or deny access.
          </div>
        )}
        {input.data?.reason && (
          <div>
            <strong>Reason:</strong>&nbsp;{input.data.reason}
          </div>
        )}
        {dbAccess && (
          <DatabaseAccessEditor
            newTables={[]}
            onChange={undefined}
            value={dbAccess}
          />
        )}

        {mcpServerTools &&
          (needsGrantOptions ?
            grants.map((grant) => {
              const toolKey = getMcpToolKey(grant.server_name, grant.tool_name);
              return (
                <RequestedMcpToolGrantSelect
                  key={toolKey}
                  grant={grant}
                  options={options}
                  onChange={(selected) =>
                    setSelectedGrants((current) => ({
                      ...current,
                      [toolKey]: selected,
                    }))
                  }
                />
              );
            })
          : <McpToolAccess
              title="MCP tools"
              value={mcpServerTools}
              configs={Object.fromEntries(
                grants.flatMap(({ server_name, server_config_id }) =>
                  server_config_id === null ?
                    []
                  : [[server_name, { configId: server_config_id }]],
                ),
              )}
              onConfigChange={
                !isAdmin || status || legacyResult ?
                  undefined
                : (serverName, configId) =>
                    setServerConfigs((current) => ({
                      ...current,
                      [serverName]: configId,
                    }))
              }
            />)}

        <ErrorComponent
          error={
            resultContent?.is_error ? resultContent.content
            : legacyResult ?
              undefined
            : (result?.error ?? input.error)
          }
        />
      </FlexCol>
      {result?.data && input.data && !status && (
        <FooterButtons
          footerButtons={[
            {
              label: "Deny",
              size: "small",
              onClickPromise: () => onAddTools("deny"),
            },
            {
              label: "Add tools",
              disabledInfo,
              title: "Add tools to chat",
              color: "action",
              variant: "filled",
              size: "small",
              "data-command": "RequestToolAccess.Approve",
              iconPath: mdiCheck,
              onClickPromise: () => onAddTools("approved"),
            },
            {
              label: "Add and auto-approve",
              disabledInfo,
              title: "Add tools to chat and auto-approve",
              color: "action",
              variant: "filled",
              size: "small",
              iconPath: mdiCheckAll,
              "data-command": "RequestToolAccess.AutoApprove",
              onClickPromise: () => onAddTools("auto_approve"),
            },
          ]}
        />
      )}
    </FlexCol>
  );
};
