import {
  canManageBusinessAccess,
  USER_TYPES,
} from "@common/authTypesAndConstants";
import type { PropsWithChildren } from "react";
import React from "react";

import {
  mdiAccount,
  mdiArrowLeft,
  mdiClose,
  mdiTableAccount,
  mdiTableLock,
} from "@mdi/js";
import { usePromise } from "prostgles-client";
import type {
  ContextDataObject,
  DBSSchema,
  TableRulesErrors,
} from "@common/publishUtils";
import { dataCommand } from "../../Testing";
import Btn from "@components/Btn";
import ButtonGroup from "@components/ButtonGroup";
import ErrorComponent from "@components/ErrorComponent";
import { FlexCol, FlexRow, classOverride } from "@components/Flex";
import { Icon } from "@components/Icon/Icon";
import Loading from "@components/Loader/Loading";
import type { CommonWindowProps } from "../Dashboard/Dashboard";
import { PublishedMethods } from "../W_Method/PublishedMethods";
import type {
  AccessControlAction,
  AccessRule,
  EditedAccessRule,
} from "./AccessControl";
import { AccessRuleEditorFooter } from "./AccessRuleEditorFooter";
import { PAllTables } from "./PermissionTypes/PAllTables";
import { PCustomTables } from "./PermissionTypes/PCustomTables";
import { PRunSQL } from "./PermissionTypes/PRunSQL";
import type { PublishedWorkspace } from "./resolveWorkspaceAccess";
import { PublishedWorkspaceSelector } from "./PublishedWorkspaceSelector";
import { ComparablePGPolicies } from "./RuleTypeControls/ComparablePGPolicies";
import { UserStats } from "./UserStats";
import { UserTypeSelect } from "./UserTypeSelect";
import { useAccessControlSearchParams } from "./useAccessControlSearchParams";
import type { ValidEditedAccessRuleState } from "./useEditedAccessRule";
import { useEditedAccessRule } from "./useEditedAccessRule";
import { AskLLMAccessControl } from "../AskLLM/Setup/AskLLMAccessControl";
import { ScrollFade } from "@components/ScrollFade/ScrollFade";

const ACCESS_TYPES = ["Custom", "All views/tables", "Run SQL"] as const;
export type PermissionEditProps = Pick<
  AccessControlRuleEditorProps,
  "prgl" | "dbsConnection"
> & {
  action: AccessControlAction;
  contextData: ContextDataObject | undefined;
  userTypes: string[];
  editedRule: ValidEditedAccessRuleState | undefined;
};

export type TableErrors = Record<string, TableRulesErrors> | string;

type AccessControlRuleEditorProps = Pick<CommonWindowProps, "prgl"> & {
  action: AccessControlAction;
  assignedUserTypes: ReadonlySet<string>;
  workspaces: PublishedWorkspace[];
  database_config: DBSSchema["database_configs"];
  dbsConnection: DBSSchema["connections"] | undefined;
  onCancel: VoidFunction;
};

export const AccessControlRuleEditor = ({
  action,
  assignedUserTypes,
  workspaces,
  database_config,
  prgl,
  dbsConnection,
  onCancel,
}: AccessControlRuleEditorProps) => {
  const {
    dbs,
    sql,
    dbsTables,
    dbsMethods,
    connection,
    tables,
    dbsMethodSchema,
  } = prgl;
  const editedRule = useEditedAccessRule({
    action,
    prgl,
    assignedUserTypes,
    workspaces,
  });
  const { setAction } = useAccessControlSearchParams();

  const currentSQLUser = usePromise(
    async () =>
      (await sql?.(`SELECT "current_user"()`, {}, { returnType: "value" })) as
        string | undefined,
    [sql],
  );
  const type = editedRule?.type;
  if (!editedRule) {
    return <Loading />;
  }
  if (type === "edit-not-found") {
    return (
      <FlexCol className="f-1">
        <ErrorComponent
          error={`Access rule id ${action.selectedRuleId} was not found`}
        />
        <Btn
          iconPath={mdiArrowLeft}
          color="action"
          variant="faded"
          onClick={() => {
            setAction(undefined);
          }}
        >
          Show all rules
        </Btn>
      </FlexCol>
    );
  }

  const { userTypes, onChange, newRule, rule } = editedRule;
  const title =
    action.selectedRuleId ? `Edit rule`
    : action.type === "create-default" ? "Create default rule"
    : "Create new rule";
  const { dbPermissions, dbsPermissions } = newRule ?? {};

  const tablesWithRules = tables
    .map((t) => {
      const rule =
        dbPermissions?.type === "Custom" ?
          dbPermissions.customTables.find((ct) => ct.tableName === t.name)
        : dbPermissions?.type === "All views/tables" ?
          Object.fromEntries(dbPermissions.allowAllTables.map((r) => [r, true]))
        : undefined;
      return {
        ...t,
        rule,
      };
    })
    .sort((a, b) => +!!b.rule - +!!a.rule || a.name.localeCompare(b.name));

  const permEditorProps = {
    action,
    prgl,
    tablesWithRules,
    contextData: editedRule.contextData,
    dbsConnection,
    connection,
    userTypes,
    onChange: (newDBPerm: AccessRule["dbPermissions"]) =>
      onChange({ dbPermissions: newDBPerm }),
    rule,
    editedRule,
  };

  return (
    <FlexCol className={"AccessRuleEditor f-1 gap-2 min-s-0 jc-none"}>
      <FlexRow className="bt b-color text-1">
        <div className="py-1 font-20 bold noselect f-1 ws-nowrap text-ellipsis">
          {title}
        </div>
        <Btn className="ml-auto f-0" iconPath={mdiClose} onClick={onCancel} />
      </FlexRow>
      <ScrollFade className={"flex-col gap-2 f-1 min-s-0 jc-none o-auto"}>
        <FlexRow>
          <SectionHeader icon={mdiAccount} className=" ">
            Target user types
          </SectionHeader>

          <UserStats
            theme={prgl.theme}
            dbs={dbs}
            dbsSql={prgl.dbsSql}
            dbsTables={dbsTables}
            dbsMethods={dbsMethods}
            dbsMethodSchema={dbsMethodSchema}
          />
        </FlexRow>

        <div className="pl-2">
          <UserTypeSelect
            data-command={"config.ac.edit.user"}
            userTypes={userTypes}
            assignedUserTypes={assignedUserTypes}
            dbs={dbs}
            onChange={(newUserTypes) => {
              onChange({
                access_control_user_types: newUserTypes.map((user_type) => ({
                  user_type,
                })),
              });
            }}
          />
        </div>

        <FlexCol
          className={
            "_RuleTypeSection flex-col  " +
            (editedRule.userTypes.length || action.type === "create-default" ?
              ""
            : " hidden ")
          }
        >
          <SectionHeader icon={mdiTableAccount} className=" mt-2 ">
            Access type
          </SectionHeader>
          <div className="pl-2 mt-p5 " {...dataCommand("config.ac.edit.type")}>
            <ButtonGroup
              value={(newRule ?? rule)?.dbPermissions?.type}
              options={ACCESS_TYPES.filter(
                (accessType) =>
                  prgl.user?.type === USER_TYPES.ADMIN ||
                  accessType !== "Run SQL",
              )}
              onChange={(accessType) => {
                let dbPermissions: EditedAccessRule["dbPermissions"] = {
                  type: "Custom",
                  customTables: [],
                };
                const dbsPermissions: EditedAccessRule["dbsPermissions"] = {
                  ...rule?.dbsPermissions,
                  createWorkspaces: true,
                };
                if (accessType === "Run SQL") {
                  dbPermissions = { type: accessType, allowSQL: false };
                } else if (accessType === "All views/tables") {
                  dbPermissions = { type: accessType, allowAllTables: [] };
                }

                editedRule.onChange({
                  dbPermissions,
                  dbsPermissions,
                });
              }}
            />
          </div>
          {dbPermissions && (
            <div className="pl-2 ">
              {dbPermissions.type === "Run SQL" ?
                <FlexCol className="gap-p25">
                  <span>
                    Users of the selected types will be allowed to run SQL
                    queries.
                  </span>
                  <span>
                    This is the same level of access to the database as the
                    current user{" "}
                    <strong>{JSON.stringify(currentSQLUser)}</strong>
                  </span>
                </FlexCol>
              : dbPermissions.type === "All views/tables" ?
                "Allow read and/or write access to specified tables"
              : "Fine grained access control to specified tables"}
            </div>
          )}
        </FlexCol>

        {dbPermissions && (
          <FlexCol
            className={
              "_DataSection pb-4 " +
              (dbPermissions.type === "Custom" ? " f-1 " : " f-0 ")
            }
          >
            <PublishedWorkspaceSelector
              workspaces={workspaces}
              dbsPermissions={dbsPermissions ?? null}
              onChange={editedRule.onWorkspaceChange}
            />

            {dbPermissions.type !== "Run SQL" && (
              <SectionHeader icon={mdiTableLock}>Data access</SectionHeader>
            )}
            <div
              className="pl-2 f-0 flex-col min-h-0 h-fit"
              style={{ maxHeight: "min(60vh, 450px)" }}
              {...dataCommand("config.ac.edit.dataAccess")}
            >
              {dbPermissions.type === "Run SQL" ?
                <PRunSQL {...permEditorProps} dbPermissions={dbPermissions} />
              : dbPermissions.type === "All views/tables" ?
                <PAllTables
                  {...permEditorProps}
                  dbPermissions={dbPermissions}
                />
              : <PCustomTables
                  {...permEditorProps}
                  dbPermissions={dbPermissions}
                  onChange={(newDBPerm) =>
                    onChange({ dbPermissions: newDBPerm })
                  }
                />
              }
              {dbPermissions.type !== "Run SQL" && rule && (
                <ComparablePGPolicies prgl={prgl} rule={rule} />
              )}
            </div>

            <PublishedMethods
              className="my-2 PublishedMethods"
              editedRule={editedRule}
              accessRuleId={
                action.type === "edit" ? action.selectedRuleId : undefined
              }
            />

            {canManageBusinessAccess(prgl.user?.type) && (
              <AskLLMAccessControl
                editedRule={editedRule}
                connectionId={connection.id}
              />
            )}
          </FlexCol>
        )}
      </ScrollFade>
      {dbPermissions && (
        <AccessRuleEditorFooter
          editedRule={editedRule}
          dbs={dbs}
          dbsMethods={dbsMethods}
          database_id={database_config.id}
          onCancel={onCancel}
          connectionId={connection.id}
        />
      )}
    </FlexCol>
  );
};

export const SectionHeader = ({
  icon,
  children,
  className,
  size,
}: PropsWithChildren<{
  icon?: string;
  className?: string;
  size?: "small";
}>) => {
  const isSmall = size === "small";
  const content =
    isSmall ?
      <h4 className="m-0 p-0">{children}</h4>
    : <h3 className="m-0 p-0">{children}</h3>;
  return (
    <div
      className={classOverride(
        `SectionHeader flex-row gap-1 ai-center ${isSmall ? "font-16" : ""}`,
        className,
      )}
    >
      {icon && <Icon path={icon} size={1} />}
      {content}
    </div>
  );
};
