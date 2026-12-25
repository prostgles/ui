import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import type { DBS } from "@src/index";
import { getValidatedMcpServerToolsAllowed } from "../definitionValidation/getValidatedMcpServerToolsAllowed";

export const setupOrchestrationToolPermissions = async ({
  chatId,
  dbs,
  userId,
  orchestrationToolsWithInfo,
  connectionId,
  dbDataPermissions,
  autoApproveAllTools,
  messageId,
  workflowRunId,
}: {
  dbs: DBS;
  chatId: number | undefined;
  workflowRunId: number | undefined;
  messageId: DBSSchema["llm_messages"]["id"] | undefined;
  userId: string;
  orchestrationToolsWithInfo: Awaited<
    ReturnType<typeof getValidatedMcpServerToolsAllowed> | undefined
  >;
  connectionId: string;
  dbDataPermissions: DBSSchema["llm_chats"]["db_data_permissions"];
  autoApproveAllTools: boolean;
}) => {
  /**
   * Holds the orchestrator tool and db permissions
   */
  const workflowToolsChat = await dbs.llm_chats.insert(
    {
      name: "Workflow Orchestrator Tools Chat",
      agent_info: { type: "orchestrator" },
      user_id: userId,
      connection_id: connectionId,
      parent_chat_id: chatId,
      parent_agentic_workflow_run_id: workflowRunId,
      parent_chat_message_id: messageId,
      db_data_permissions: dbDataPermissions,
    } satisfies DBSSchemaForInsert["llm_chats"],
    { returning: "*" },
  );

  if (orchestrationToolsWithInfo?.length) {
    await dbs.llm_chats_allowed_mcp_tools.insertMany(
      orchestrationToolsWithInfo.map(({ grant }) => ({
        ...grant,
        chat_id: workflowToolsChat.id,
        auto_approve: autoApproveAllTools,
      })) satisfies DBSSchemaForInsert["llm_chats_allowed_mcp_tools"][],
    );
  }

  return workflowToolsChat;
};
