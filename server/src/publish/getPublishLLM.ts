import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import type { Publish } from "prostgles-server/dist/PublishParser/PublishParser";
import { getPublishLlmChats } from "./getPublishLlmChats";

export const getPublishLLM = (
  user_id: string,
  userType: string,
  accessRules: undefined | DBSSchema["access_control"][],
) => {
  const isAdmin = userType === USER_TYPES.ADMIN;
  const forcedData = { user_id };
  const forcedFilter = { user_id };

  const forcedFilterLLM = {
    $existsJoined: {
      access_control_allowed_llm: {
        access_control_id: { $in: accessRules?.map((ac) => ac.id) ?? [] },
      },
    },
  };

  const userOwnsRelatedChat = {
    $existsJoined: {
      llm_chats: {
        user_id,
      },
    },
  } as const;

  const result = {
    llm_providers: isAdmin && {
      select: "*",
      insert: {
        fields: "*",
        // requiredNestedInserts: [
        //   {
        //     ftable: "llm_models",
        //   },
        // ],
      },
      update: "*",
      delete: "*",
    },
    llm_models:
      isAdmin ?
        {
          select: "*",
          update: {
            fields: { name: 0, id: 0, provider_id: 0, model_created: 0 },
          },
          insert: "*",
          delete: "*",
        }
      : {
          select: {
            fields: "*",
          },
        },
    llm_credentials: {
      select: {
        fields: isAdmin ? { api_key: 0 } : { id: 1, name: 1, provider_id: 1 },
        forcedFilter: isAdmin ? undefined : forcedFilterLLM,
      },
      delete: isAdmin && "*",
      insert: isAdmin && {
        fields: { id: 0, created: 0 },
        forcedData,
      },
      update: isAdmin && {
        fields: { created: 0, provider_id: 0 },
      },
    },
    llm_prompts: {
      select:
        isAdmin ? "*" : (
          {
            fields: { id: 1, name: 1 },
            forcedFilter: forcedFilterLLM,
          }
        ),
      delete: isAdmin && "*",
      insert: isAdmin && {
        fields: "*",
        forcedData,
      },
      update: isAdmin && {
        fields: "*",
        forcedFilter,
        forcedData,
      },
    },
    ...getPublishLlmChats(user_id, userType),
    llm_messages: {
      select: {
        fields: "*",
        forcedFilter: userOwnsRelatedChat,
      },
      delete: isAdmin && "*",
      insert: {
        fields: "*",
        forcedData,
        checkFilter: userOwnsRelatedChat,
      },
      update: isAdmin && {
        fields: "*",
        forcedFilter: userOwnsRelatedChat,
      },
    },
    mcp_tool_approval_requests: {
      select: {
        fields: "*",
        forcedFilter,
      },
      update: {
        fields: "*",
        forcedFilter,
      },
    },
    mcp_servers:
      isAdmin ?
        {
          select: "*",
          update: {
            fields: {
              args: 1,
              env: 1,
              icon_path: 1,
              enabled: 1,
            },
          },
          insert: "*",
          delete: "*",
        }
      : {
          select: {
            fields: "*",
            forcedFilter: {
              $exists: {
                users: {
                  id: user_id,
                  type: USER_TYPES.ADMIN,
                },
              },
            },
          },
        },
    mcp_server_tools:
      isAdmin ? "*" : (
        {
          select: {
            fields: "*",
          },
        }
      ),
    mcp_server_configs: isAdmin && {
      insert: "*",
      update: "*",
      select: "*",
      delete: "*",
    },
    llm_chats_allowed_mcp_tools: {
      select: {
        fields: "*",
        forcedFilter: userOwnsRelatedChat,
      },
      insert: {
        fields: "*",
        checkFilter: userOwnsRelatedChat,
      },
      update: {
        fields: "*",
        forcedFilter: userOwnsRelatedChat,
        checkFilter: userOwnsRelatedChat,
      },
      delete: {
        filterFields: "*",
        forcedFilter: userOwnsRelatedChat,
      },
    },
    mcp_server_tool_calls: {
      select: {
        fields: "*",
        forcedFilter: userOwnsRelatedChat,
      },
    },
    llm_chats_allowed_functions:
      isAdmin ? "*" : (
        {
          select: {
            fields: "*",
            forcedFilter: userOwnsRelatedChat,
          },
          insert: {
            fields: "*",
            checkFilter: userOwnsRelatedChat,
          },
          delete: {
            filterFields: "*",
            forcedFilter: userOwnsRelatedChat,
          },
        }
      ),
  } satisfies Publish<DBGeneratedSchema>;

  return result;
};
