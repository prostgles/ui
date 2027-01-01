import type { DBSSchema } from "@common/publishUtils";
import {
  canManageBusinessAccess,
  USER_TYPES,
} from "@common/authTypesAndConstants";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { getBestLLMChatModel } from "@src/serverFunctions/askLLM/askLLM";
import { getAgenticWorkflowAccessFilter } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getConfiguredWorkflow";
import { getChatCredentialAccess } from "@src/serverFunctions/askLLM/getChatCredentialAccess";
import type { Publish } from "prostgles-server/dist/PublishParser/publishTypesAndUtils";

export const getPublishLlmChats = (
  user_id: string,
  userType: DBSSchema["users"]["type"],
) => {
  const isAdmin = userType === USER_TYPES.ADMIN;
  const forcedData = { user_id };
  const forcedFilter = { user_id };

  return {
    llm_chats: {
      select: {
        fields: "*",
        forcedFilter,
      },
      delete: isAdmin && "*",
      insert: {
        fields: isAdmin ? "*" : { agent_info: 0 },
        forcedData,
        preValidate: async ({ row, dbx }) => {
          if (!row.connection_id) {
            throw new Error("Chat connection required");
          }
          const { credentialFilter } = await getChatCredentialAccess(
            dbx,
            userType,
            row,
          );
          if (row.model) return row;
          const preferredChatModel = await getBestLLMChatModel(
            dbx,
            credentialFilter,
          );
          return {
            ...row,
            model: preferredChatModel.id,
          };
        },
      },
      update: {
        fields: {
          created: 0,
          user_id: 0,
          connection_id: 0,
          ...(!isAdmin && { agent_info: 0 as const }),
        },
        forcedData,
        forcedFilter,
      },
    },
    agentic_workflows: {
      select: {
        fields: "*",
        forcedFilter: getAgenticWorkflowAccessFilter(user_id, isAdmin),
      },
      insert: canManageBusinessAccess(userType) && {
        fields: { source_key: 0 },
        forcedData,
      },
      update: {
        fields: { source_key: 0 },
        forcedData,
        forcedFilter: { ...forcedFilter, source_key: null },
      },
      delete: {
        forcedFilter: { ...forcedFilter, source_key: null },
        filterFields: "*",
      },
    },
    agentic_workflow_runs: {
      select: {
        fields: "*",
        forcedFilter,
      },
      insert: {
        fields: "*",
        forcedData,
      },
      update: {
        fields: "*",
        forcedData,
        forcedFilter,
      },
      delete: { forcedFilter, filterFields: "*" },
    },
  } satisfies Publish<DBGeneratedSchema>;
};
