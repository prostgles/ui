import { USER_TYPES } from "@common/authTypesAndConstants";
import { useIsMounted, usePromise } from "prostgles-client";
import { isEmpty } from "prostgles-types";
import { useMemo, useState } from "react";
import type {
  ContextDataObject,
  DBSSchema,
  TableRulesErrors,
} from "@common/publishUtils";
import { getTableRulesErrors } from "@common/publishUtils";
import { quickClone } from "../../utils/utils";
import type { AccessControlAction, EditedAccessRule } from "./AccessControl";
import { getAccessRuleUpdate } from "./getAccessRuleUpdate";
import { getRuleForEditing } from "./AccessControl";
import type { PermissionEditProps } from "./AccessControlRuleEditor";
import {
  resolveWorkspaceAccess,
  type PublishedWorkspace,
} from "./resolveWorkspaceAccess";

type P = Pick<PermissionEditProps, "action" | "prgl"> & {
  assignedUserTypes: ReadonlySet<string>;
  workspaces: PublishedWorkspace[];
};

type TableErrors = Record<string, TableRulesErrors>;

const defaultRule: EditedAccessRule = {
  access_control_user_types: [],
  name: "",
  llm_budget: null,
  dbPermissions: {
    type: "All views/tables",
    allowAllTables: [],
  },
  dbsPermissions: {
    createWorkspaces: true,
  },
  access_control_llm_credentials: [],
  access_control_llm_prompts: [],
  access_control_mcp_tools: [],
  access_control_methods: [],
};

export type UserType = DBSSchema["user_types"]["id"];

export type ValidEditedAccessRuleState = (
  | (Extract<AccessControlAction, { type: "edit" }> & {
      rule: EditedAccessRule;
      newRule: EditedAccessRule;
      update: ReturnType<typeof getAccessRuleUpdate>;
    })
  | {
      type: "create";
      newRule: Partial<EditedAccessRule> | undefined;
      rule: undefined;
    }
  | {
      type: "create-complete";
      newRule: EditedAccessRule;
      rule: undefined;
    }
) & {
  tableErrors: TableErrors | undefined;
  contextData: ContextDataObject | undefined;
  onChange: (newRule: Partial<EditedAccessRule>) => void;
  userTypes: UserType[];
  ruleWasEdited: boolean;
  ruleErrorMessage: string | undefined;
  workspaceTableNames: ReadonlySet<string> | undefined;
  onWorkspaceChange: (
    change: NonNullable<EditedAccessRule["dbsPermissions"]>,
  ) => void;
};

export type EditedAccessRuleState =
  | ValidEditedAccessRuleState
  | {
      type: "edit-not-found";
    };

export const useEditedAccessRule = ({
  action,
  assignedUserTypes,
  workspaces,
  prgl,
}: P): EditedAccessRuleState | undefined => {
  const { dbs, tables } = prgl;
  const [newRule, setNewRule] = useState<Partial<EditedAccessRule>>();
  const userTypes = useMemo(
    () =>
      newRule?.access_control_user_types?.map(({ user_type }) => user_type) ??
      [],
    [newRule],
  );

  const getIsMounted = useIsMounted();
  const ruleData = usePromise(async () => {
    if (action.type === "edit") {
      const rule = await getRuleForEditing(dbs, action.selectedRuleId);
      if (!rule) {
        return "edit-not-found";
      }
      const userTypes = rule.access_control_user_types.map(
        ({ user_type }) => user_type,
      );
      const ruleUserFilter =
        userTypes.length ? { type: { $in: userTypes } } : {};
      let user = await dbs.users.findOne(ruleUserFilter);
      /** If no users for the give types then fake an existing one */
      if (!user) {
        user = await dbs.users.findOne({});
        if (user) {
          user.type = userTypes[0]!;
        }
      }
      if (!getIsMounted()) {
        return undefined;
      }
      setNewRule(quickClone(rule));
      return {
        ...action,
        rule,
        contextData: !user ? undefined : { user },
      };
    }
    const user = await dbs.users.findOne({ status: "active" });
    return {
      ...action,
      type: "create" as const,
      rule: undefined,
      contextData: !user ? undefined : { user },
    };
  }, [getIsMounted, action, dbs.access_control, dbs.users]);

  const tableErrors = usePromise(async () => {
    if (action.selectedRuleId && newRule) {
      return await getAccessRuleTableErrors({ prgl }, newRule, userTypes);
    }
    return undefined;
  }, [newRule, action.selectedRuleId, prgl, userTypes]);

  if (!ruleData) {
    return undefined;
  }

  if (ruleData === "edit-not-found") {
    return {
      type: ruleData,
    };
  }

  const workspaceAccess =
    newRule && resolveWorkspaceAccess(workspaces, tables, newRule);
  const shared = {
    userTypes,
    workspaceTableNames: workspaceAccess?.tableNames,
    onWorkspaceChange: (
      change: NonNullable<EditedAccessRule["dbsPermissions"]>,
    ) => {
      const dbsPermissions = { ...newRule?.dbsPermissions, ...change };
      const edited = { ...newRule, dbsPermissions };
      /* Apply defaults only on selection to preserve later manual edits. */
      if (change.viewPublishedWorkspaces) {
        const { dbPermissionsWithWorkspaceDefaults } = resolveWorkspaceAccess(
          workspaces,
          tables,
          edited,
        );
        if (dbPermissionsWithWorkspaceDefaults) {
          edited.dbPermissions = dbPermissionsWithWorkspaceDefaults;
        }
      }
      setNewRule(edited);
    },
    tableErrors,
    ruleErrorMessage:
      workspaceAccess?.error ??
      (newRule && getRuleErrorMessage(newRule, userTypes, assignedUserTypes)),
    onChange: (changes: Partial<EditedAccessRule>) =>
      setNewRule((current) => ({ ...current, ...changes })),
  };

  if (ruleData.type === "edit") {
    if (!newRule) {
      return;
    }
    const edited = { ...ruleData.rule, ...newRule };
    const update = getAccessRuleUpdate(
      ruleData.selectedRuleId,
      ruleData.rule,
      edited,
    );
    return {
      ...ruleData,
      ...shared,
      newRule: edited,
      update,
      ruleWasEdited: !!update,
    };
  }
  if (newRule?.access_control_user_types && newRule.dbPermissions) {
    return {
      ...ruleData,
      ...shared,
      type: "create-complete",
      newRule: { ...defaultRule, ...newRule },
      ruleWasEdited: true,
    };
  }
  return { ...ruleData, ...shared, newRule, ruleWasEdited: false };
};

const getRuleErrorMessage = (
  newRule: Partial<EditedAccessRule>,
  userTypes: UserType[],
  assignedUserTypes: ReadonlySet<string>,
) => {
  const overlapping = userTypes.filter((type) => assignedUserTypes.has(type));
  if (overlapping.length) {
    return `Each user type can have only one rule per connection. Already assigned: ${overlapping.join(", ")}`;
  }
  const { dbPermissions } = newRule;
  if (dbPermissions && dbPermissions.type !== "Run SQL") {
    const allowedTables =
      dbPermissions.type === "Custom" ?
        !!dbPermissions.customTables.filter(
          (t) => t.select || t.update || t.insert || t.delete,
        ).length
      : !!dbPermissions.allowAllTables.length;

    if (!allowedTables && !newRule.access_control_methods?.length) {
      return "Empty rule. Must allow at least one table or server function";
    }
  } else if (dbPermissions?.type === "Run SQL" && !dbPermissions.allowSQL) {
    return `Must tick "Run SQL" checkbox`;
  }

  if (userTypes.includes(USER_TYPES.PUBLIC) && userTypes.length !== 1) {
    return "Cannot mix 'public' and non-public user types";
  }

  return undefined;
};

const getAccessRuleTableErrors = async (
  { prgl: { dbs, tables } }: Pick<P, "prgl">,
  rule: Partial<EditedAccessRule>,
  userTypes: DBSSchema["user_types"]["id"][],
) => {
  if (
    rule.dbPermissions?.type !== "Custom" ||
    !rule.dbPermissions.customTables.length
  ) {
    return undefined;
  }

  const { dbPermissions } = rule;
  const ruleUser = await dbs.users.findOne({ type: { $in: userTypes } });

  if (ruleUser) {
    const result: Record<string, TableRulesErrors> = {};
    await Promise.all(
      dbPermissions.customTables.map(async (tableRules) => {
        const tableName = tableRules.tableName;

        if (!tables.some((t) => t.name === tableName)) {
          result[tableName] ??= {};
          result[tableName].all = `Table ${tableName} could not be found`;
        } else if (!result[tableName]?.all) {
          const columnNames = tables
            .find((t) => t.name === tableName)
            ?.columns.map((c) => c.name);
          const errObj = await getTableRulesErrors(tableRules, columnNames!);
          if (!isEmpty(errObj)) {
            result[tableName] = errObj;
          }
        }
      }),
    );
    return result;
  }
};
