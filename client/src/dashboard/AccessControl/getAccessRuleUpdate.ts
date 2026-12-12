import type { GeneratedFunctionSchema } from "@common/DBGeneratedSchema";
import { getMcpToolGrantKey } from "@common/mcp/mcpToolAccess";
import { getKeys, pickKeys } from "prostgles-types";
import { areEqual } from "../../utils/utils";
import type { EditedAccessRule } from "./AccessControl";

export const getAccessRuleUpdate = (
  accessControlId: number,
  original: EditedAccessRule,
  edited: EditedAccessRule,
) => {
  const {
    access_control_user_types,
    access_control_methods,
    access_control_llm_credentials,
    access_control_llm_prompts,
    access_control_mcp_tools,
    ...fields
  } = edited;
  /* Send only edits so a stale form cannot restore a revoked grant. */
  const changedFields = getKeys(fields).filter(
    (key) => !areEqual(original, edited, [key]),
  );
  const changes = {
    rule: changedFields.length ? pickKeys(fields, changedFields) : undefined,
    userTypes: getGrantChanges(
      original.access_control_user_types,
      access_control_user_types,
      (grant) => grant.user_type,
    ),
    methods: getGrantChanges(
      original.access_control_methods,
      access_control_methods,
      (grant) => grant.published_method_id,
    ),
    credentials: getGrantChanges(
      original.access_control_llm_credentials,
      access_control_llm_credentials,
      (grant) => grant.credential_id,
    ),
    prompts: getGrantChanges(
      original.access_control_llm_prompts,
      access_control_llm_prompts,
      (grant) => grant.prompt_id,
    ),
    mcpTools: getGrantChanges(
      original.access_control_mcp_tools,
      access_control_mcp_tools,
      getMcpToolGrantKey,
    ),
  };
  if (!Object.values(changes).some(Boolean)) {
    return;
  }
  return { accessControlId, ...changes } satisfies Parameters<
    GeneratedFunctionSchema["updateAccessRule"]
  >[0];
};

const getGrantChanges = <Grant>(
  original: readonly Grant[],
  edited: readonly Grant[],
  getKey: (grant: Grant) => string | number,
) => {
  const originalKeys = new Set(original.map(getKey));
  const editedKeys = new Set(edited.map(getKey));
  const add = edited.filter((grant) => !originalKeys.has(getKey(grant)));
  const remove = original.filter((grant) => !editedKeys.has(getKey(grant)));
  return add.length || remove.length ? { add, remove } : undefined;
};
