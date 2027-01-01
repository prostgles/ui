import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import { getFinishedAgentMessage } from "@common/llmUtils";
import {
  getJSONBObjectSchemaValidationError,
  getSerialisableError,
  tryCatchV2,
} from "prostgles-types";
import type { DBS } from "..";
import { startMcpHub } from "./AnthropicMcpHub/startMcpHub";
import { getProstglesMCPServer } from "./ProstglesMcpHub/ProstglesMCPServers";
import { getProstglesMcpHub } from "./ProstglesMcpHub/ProstglesMcpHub";
import type { AuthClientRequest } from "prostgles-server/dist/Auth/AuthTypes";
import type { McpToolCallResponse } from "./AnthropicMcpHub/McpHub";
import { getMCPFullToolName } from "@common/mcpUtils";
import { getWorkflowJobRunId } from "./ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/startAgenticWorkflow";
import { getAllowedChatMcpTool } from "./getAllowedChatMcpTool";

export const callMCPServerTool = async ({
  dbs,
  chat_id,
  clientReq,
  serverName,
  toolArguments,
  toolName,
  user,
  toolUseId,
  signal,
  isReRun,
  mcp_tool_approval_requests_id,
  expectedConfigId,
  messageId,
  called_at = new Date(),
  jobRunId,
}: {
  user: Pick<DBSSchema["users"], "id">;
  chat_id: number;
  dbs: DBS;
  serverName: string;
  toolName: string;
  toolArguments: Record<string, unknown> | undefined;
  clientReq?: AuthClientRequest;
  toolUseId: string | undefined;
  signal?: AbortSignal;
  mcp_tool_approval_requests_id: number | undefined;
  messageId: DBSSchema["llm_messages"]["id"] | undefined;
  called_at?: Date;
  jobRunId: string | undefined;
} & (
  | { isReRun: true; expectedConfigId?: never }
  | { isReRun?: false; expectedConfigId: number | null }
)): Promise<McpToolCallResponse> => {
  const argErrors = getJSONBObjectSchemaValidationError(
    {
      serverName: "string",
      toolName: "string",
      chat_id: "integer",
    },
    {
      serverName,
      toolName,
      chat_id,
    },
    undefined,
    false,
  );
  if (argErrors.error) {
    throw new Error(argErrors.error);
  }

  const toolCall = await dbs.mcp_server_tool_calls.insert(
    {
      mcp_full_tool_name: getMCPFullToolName(serverName, toolName),
      called_at: called_at.toISOString(),
      mcp_server_name: serverName,
      mcp_tool_name: toolName,
      tool_use_id: toolUseId,
      input: toolArguments,
      chat_id,
      user_id: user.id,
      mcp_tool_approval_requests_id,
    } satisfies DBSSchemaForInsert["mcp_server_tool_calls"],
    { onConflict: isReRun ? "DoUpdate" : undefined, returning: { id: 1 } },
  );

  const result = await tryCatchV2(async () => {
    const chat = await dbs.llm_chats.findOne({ id: chat_id, user_id: user.id });
    if (!chat) {
      throw new Error("Chat not found");
    }
    const finishedMessage = getFinishedAgentMessage(chat);
    if (!isReRun && finishedMessage) throw new Error(finishedMessage);
    /* Approval requests resume outside the original workflow's async context. */
    const workflowJobRunId = getWorkflowJobRunId(chat);
    /* Recheck the grant before execution. Reruns use the current config. */
    const allowedTool = await getAllowedChatMcpTool(
      dbs,
      chat,
      serverName,
      toolName,
    );
    if (!allowedTool) {
      throw new Error("Tool invalid or not allowed for this chat");
    }
    if (!isReRun && expectedConfigId !== allowedTool.server_config_id) {
      throw new Error("MCP tool configuration changed before execution");
    }

    const prostglesMcp = getProstglesMCPServer(serverName);
    if (prostglesMcp) {
      const prglMcpHub = await getProstglesMcpHub(dbs);
      signal?.throwIfAborted();
      return prglMcpHub.callTool(serverName, toolName, toolArguments, {
        chat,
        connection_id: chat.connection_id,
        user_id: user.id,
        clientReq,
        dbs,
        toolUseId,
        messageId,
        server_config_id: allowedTool.server_config_id,
        jobRunId: workflowJobRunId ?? jobRunId,
      });
    }

    const mcpHub = await startMcpHub(dbs);
    signal?.throwIfAborted();
    const res = await mcpHub.callTool(
      [serverName, allowedTool.server_config_id].filter(Boolean).join("_"),
      toolName,
      toolArguments,
    );
    return res;
  });

  await dbs.mcp_server_tool_calls.update(
    { id: toolCall.id },
    {
      output: result.data,
      error:
        result.data?.isError ?
          (result.data.structuredContent ?? result.data.content)
        : getSerialisableError(result.error) || null,
      finished_at: new Date().toISOString(),
    },
  );

  if (result.hasError) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text:
            result.error instanceof Error ?
              result.error.message
            : JSON.stringify(result.error),
        },
      ],
      structuredContent: getSerialisableError(result.error) || null,
    };
  }

  return result.data;
};
