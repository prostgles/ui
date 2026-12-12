import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBHandlerServer } from "prostgles-server";
import type { User } from "./ConnectionManager";
import { nonStateDbAccessRuleFilter } from "../publish/getAllowedConnectionsFilter";

export const fetchUserAccessControlRules = async (
  dbs: DBHandlerServer<DBGeneratedSchema>,
  user: Pick<User, "type">,
) =>
  dbs.access_control.find(getUserAccessControlRuleFilter(user.type), {
    select: {
      dbsPermissions: 1,
      ...llmCredentialAndPromptSelect,
    },
  });

export const llmCredentialAndPromptSelect = {
  access_control_llm_credentials: { credential_id: 1 },
  access_control_llm_prompts: { prompt_id: 1 },
} as const;

export const getUserAccessControlRuleFilter = (
  userType: User["type"],
  connectionId?: string,
) => ({
  $and: [
    nonStateDbAccessRuleFilter,
    { $existsJoined: { access_control_user_types: { user_type: userType } } },
    ...(connectionId ?
      [
        {
          $existsJoined: {
            access_control_connections: { connection_id: connectionId },
          },
        },
      ]
    : []),
  ],
});

export const getAllowedLlmIds = (
  rules: Pick<AccessRuleWithGrants, keyof typeof llmCredentialAndPromptSelect>[],
) => ({
  credentialIds: rules.flatMap(({ access_control_llm_credentials }) =>
    access_control_llm_credentials.map(({ credential_id }) => credential_id),
  ),
  promptIds: rules.flatMap(({ access_control_llm_prompts }) =>
    access_control_llm_prompts.map(({ prompt_id }) => prompt_id),
  ),
});

type AccessRuleWithGrants = Awaited<
  ReturnType<typeof fetchUserAccessControlRules>
>[number];
