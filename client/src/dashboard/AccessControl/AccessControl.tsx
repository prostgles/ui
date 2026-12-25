import { USER_TYPES } from "@common/authTypesAndConstants";
import React from "react";
import { defineJoin } from "prostgles-types";

import type { DBSSchema } from "@common/publishUtils";
import type { DBS } from "../Dashboard/DBS";
import type { Prgl } from "../../App";
import Btn from "@components/Btn";
import { FlexCol, FlexRow } from "@components/Flex";
import { InfoRow } from "@components/InfoRow";
import Loading from "@components/Loader/Loading";
import { AccessControlRuleEditor } from "./AccessControlRuleEditor";
import { AccessControlRules } from "./ExistingAccessRules";
import type { useAccessControlSearchParams } from "./useAccessControlSearchParams";
import { mdiAccountCog, mdiPlus } from "@mdi/js";
import { UserSyncConfig } from "./UserSyncConfig";
import { ROUTES, tableMightBeUndefinedDueToAccessControl } from "@common/utils";

type P = ReturnType<typeof useAccessControlSearchParams> & {
  prgl: Prgl;
  className?: string;
};

export type AccessRule = Required<DBSSchema["access_control"]> & {
  userTypes: DBSSchema["user_types"]["id"][];
  isApplied: boolean;
  published_methods: Pick<DBSSchema["published_methods"], "name">[];
};

export type EditedAccessRule = NonNullable<
  Awaited<ReturnType<typeof getRuleForEditing>>
>;

export type AccessControlAction =
  | {
      type: "create";
      selectedRuleId?: undefined;
    }
  | {
      type: "create-default";
      selectedRuleId?: undefined;
    }
  | {
      type: "edit";
      selectedRuleId: number;
      tableName?: string;
    };

export const AccessControl = (props: P) => {
  const { workspaces, rules, dbsConnection, database_config } =
    useGetAccessRules(props.prgl);
  const { className, prgl, action, setAction } = props;

  if (
    !tableMightBeUndefinedDueToAccessControl(prgl.dbs.access_control_user_types)
      ?.subscribe
  ) {
    return (
      <InfoRow className="f-0 h-fit">
        Must be admin to access this section{" "}
      </InfoRow>
    );
  }
  if (!database_config || !rules || !workspaces) {
    return <Loading />;
  }
  /* Only other rules applied to this connection can claim a user type. */
  const assignedUserTypes = new Set(
    rules.flatMap((rule) =>
      rule.isApplied && rule.id !== action?.selectedRuleId ?
        rule.userTypes
      : [],
    ),
  );

  return (
    <div className={"flex-col f-1 " + className}>
      {database_config.config_sync?.type === "cli" && (
        <InfoRow color="warning" className="mb-1">
          This is a CLI app. Changes made here are not saved to the source code
          and may be overwritten when the app restarts or syncs. Update the
          source configuration to keep them.
        </InfoRow>
      )}
      <div className="f-1 flex-row min-h-0 ">
        {action ?
          <AccessControlRuleEditor
            {...props}
            database_config={database_config}
            action={action}
            assignedUserTypes={assignedUserTypes}
            workspaces={workspaces}
            dbsConnection={dbsConnection}
            onCancel={() => {
              setAction(undefined);
            }}
          />
        : <FlexCol className="f-1 relative">
            <FlexRow>
              <Btn
                variant="filled"
                color="action"
                data-command="config.ac.create"
                onClick={() => {
                  setAction({ type: "create" });
                }}
                iconPath={mdiPlus}
              >
                Create new rule
              </Btn>
              {prgl.user?.type === USER_TYPES.ADMIN && (
                <UserSyncConfig {...props.prgl} />
              )}

              <Btn
                iconPath={mdiAccountCog}
                variant="faded"
                asNavLink={true}
                href={ROUTES.USERS}
              >
                Manage users
              </Btn>
            </FlexRow>

            <AccessControlRules
              assignedUserTypes={assignedUserTypes}
              workspaces={workspaces}
              rules={rules}
              prgl={prgl}
              onSelect={(r) => {
                setAction({ type: "edit", selectedRuleId: r.id });
              }}
            />
          </FlexCol>
        }
      </div>
    </div>
  );
};

const useGetAccessRules = (prgl: Prgl) => {
  const { connectionId, dbs } = prgl;
  /* Include inactive database rules so they can be enabled here. */
  const { data: _rules } = dbs.access_control.useSubscribe(
    {
      database_id: prgl.databaseId,
    },
    {
      select: {
        ...ACCESS_CONTROL_SELECT.select,
        access_control_connections: defineJoin({
          $leftJoin: "access_control_connections",
          filter: { connection_id: connectionId },
          select: { connection_id: 1 },
        }),
        published_methods: { name: 1 },
      },
    },
  );
  const rules = _rules?.map(({ access_control_connections, ...rule }) => ({
    ...withRuleUserTypes(rule),
    isApplied: !!access_control_connections.length,
  }));
  const { data: dbsConnection } = dbs.connections.useFindOne({
    is_state_db: true,
  });
  const { data: database_config } = dbs.database_configs.useFindOne({
    id: prgl.databaseId,
  });
  const { data: workspaces } = dbs.workspaces.useSubscribe(
    { published: true, deleted: false, connection_id: connectionId },
    {
      select: {
        id: 1,
        name: 1,
        windows: defineJoin({
          $leftJoin: "windows",
          filter: { type: "table" },
          select: { table_name: 1, columns: 1 },
        }),
      },
    },
  );

  return { workspaces, rules, dbsConnection, database_config };
};

export const ACCESS_CONTROL_SELECT = {
  select: {
    "*": 1,
    access_control_user_types: { userTypes: { $array_agg: ["user_type"] } },
  },
} as const;

export const withRuleUserTypes = <
  Rule extends { access_control_user_types: Pick<AccessRule, "userTypes">[] },
>({
  access_control_user_types,
  ...rule
}: Rule) => ({
  ...rule,
  userTypes: access_control_user_types[0]?.userTypes ?? [],
});

export const getRuleForEditing = (dbs: DBS, id: number) =>
  dbs.access_control.findOne(
    { id },
    {
      select: {
        name: 1,
        dbPermissions: 1,
        dbsPermissions: 1,
        llm_budget: 1,
        access_control_user_types: { user_type: 1 },
        access_control_methods: { published_method_id: 1 },
        access_control_llm_credentials: { credential_id: 1 },
        access_control_llm_prompts: { prompt_id: 1 },
        access_control_mcp_tools: {
          tool_name: 1,
          server_config_id: 1,
          server_name: 1,
        },
      },
    },
  );
