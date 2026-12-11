import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import {
  getAllowedLlmIds,
  getUserAccessControlRuleFilter,
} from "@src/ConnectionManager/fetchUserAccessControlRules";
import type { DBS } from "../..";

export const getChatCredentialAccess = async (
  dbs: DBS,
  userType: DBSSchema["users"]["type"],
  chat: Pick<
    DBSSchemaForInsert["llm_chats"],
    "connection_id" | "llm_prompt_id" | "agent_info"
  >,
) => {
  if (userType === USER_TYPES.ADMIN) {
    return { credentialFilter: {}, budgets: [] };
  }
  if (!chat.connection_id) throw new Error("Chat connection required");
  const rules = await dbs.access_control.find(
    getUserAccessControlRuleFilter(userType, chat.connection_id),
    {
      select: {
        allowed_credential_ids: 1,
        allowed_prompt_ids: 1,
        llm_budget: 1,
      },
    },
  );
  const { credentialIds, promptIds } = getAllowedLlmIds(rules);
  if (!credentialIds.length) throw new Error("No permitted LLM credentials");
  if (
    chat.agent_info?.type !== "agent" &&
    (!chat.llm_prompt_id || !promptIds.includes(chat.llm_prompt_id))
  ) {
    throw new Error("LLM prompt not allowed");
  }
  return {
    credentialFilter: { id: { $in: credentialIds } },
    budgets: rules.flatMap((rule) =>
      rule.llm_budget ? [rule.llm_budget] : [],
    ),
  };
};
