import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import type { DBHandlerServer } from "prostgles-server";
import type { User } from "./ConnectionManager";
import { nonStateDbAccessRuleFilter } from "../publish/getAllowedConnectionsFilter";

export const fetchUserAccessControlRules = async (
  dbs: DBHandlerServer<DBGeneratedSchema>,
  user: Pick<User, "id" | "type">,
): Promise<DBSSchema["access_control"][]> =>
  dbs.access_control.find(getUserAccessControlRuleFilter(user.type));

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
  rules: Pick<
    DBSSchema["access_control"],
    "allowed_credential_ids" | "allowed_prompt_ids"
  >[],
) => ({
  credentialIds: rules.flatMap((rule) => rule.allowed_credential_ids),
  promptIds: rules.flatMap((rule) => rule.allowed_prompt_ids),
});
