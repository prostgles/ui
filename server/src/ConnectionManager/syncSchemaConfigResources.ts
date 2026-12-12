import { MANAGED_USER_TYPES, USER_TYPES } from "@common/authTypesAndConstants";
import type { McpToolGrant } from "@common/mcp/mcpToolAccess";
import type { DBS } from "..";
import type { TableSchema } from "prostgles-types";
import type { DBSSchema } from "@common/publishUtils";
import { loadGeneratedWorkspaces } from "../serverFunctions/loadGeneratedWorkspaces/loadGeneratedWorkspaces";
import type { SchemaConfig, SchemaConfigAccessControl } from "../schemaConfig";
import { statePrgl } from "../init/startProstgles";
import { getConfiguredWorkflow } from "../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getConfiguredWorkflow";
import { logTimedStep } from "../utils/logTimedStep";
import { syncConfiguredLlmCredentials } from "./syncConfiguredLlmCredentials";

/** Persist configured resources and return workflow sync for the ready connection. */
export const syncSchemaConfigResources = async ({
  dbs,
  databaseId,
  connectionId,
  tables,
  rules = [],
  workspaces = [],
  workflows = {},
  llmCredentials,
  userTypes: configuredUserTypes,
}: {
  dbs: DBS;
  databaseId: number;
  connectionId: string;
  tables: TableSchema[];
  rules?: SchemaConfigAccessControl[];
  workspaces?: SchemaConfig["workspaces"];
  workflows: SchemaConfig["workflows"];
  llmCredentials: SchemaConfig["llmCredentials"];
  userTypes?: SchemaConfig["userTypes"];
}) => {
  const userTypes = new Set<string>();
  for (const rule of rules) {
    if (!Array.isArray(rule.userTypes) || !rule.userTypes.length) {
      throw new Error("Each accessControl rule must specify userTypes");
    }
    for (const userType of rule.userTypes) {
      if (userTypes.has(userType)) {
        throw new Error(
          `Multiple accessControl rules for user type: ${userType}`,
        );
      }
      userTypes.add(userType);
    }
  }
  const typeDefinitions = Object.entries(configuredUserTypes ?? {}).map(
    ([id, { description }]) => {
      if (!id.trim() || MANAGED_USER_TYPES.some((type) => type === id)) {
        throw new Error(`Invalid app user type: ${id}`);
      }
      if (!userTypes.has(id)) {
        throw new Error(`App user type requires an accessControl rule: ${id}`);
      }
      return { id: id as DBSSchema["user_types"]["id"], description };
    },
  );
  const sharedNames = new Set(
    rules.flatMap(
      (rule) =>
        rule.dbsPermissions?.viewPublishedWorkspaces?.workspaceNames ?? [],
    ),
  );
  const admin = await dbs.users.findOne(
    { type: USER_TYPES.ADMIN, status: "active" },
    { orderBy: { created: 1 } },
  );
  if (!admin) throw new Error("An admin must own configured resources");
  if (!statePrgl) throw new Error("State database is not ready");
  const { getClientDbForTransaction } = await statePrgl.getClientDBHandlers(
    { userId: admin.id },
    undefined,
  );
  const finishResourceSync = logTimedStep(
    "Synchronizing configured workspaces and access rules",
  );
  await dbs.tx(async (stateTx) => {
    const tx = getClientDbForTransaction(stateTx);
    if (typeDefinitions.length) {
      await tx.user_types.insertMany(typeDefinitions, {
        onConflict: "DoNothing",
      });
    }
    if (workspaces.length) {
      await loadGeneratedWorkspaces(workspaces, {
        dbs: tx,
        connectionId,
        userId: admin.id,
        tables,
        config: "shared",
      });
    }
    // Detach this connection, preserving rules that are still used by others.
    const removedLinks = await tx.access_control_connections.delete(
      {
        connection_id: connectionId,
        $existsJoined: { access_control: { database_id: databaseId } },
      },
      { returning: { access_control_id: 1 } },
    );
    await tx.access_control.delete({
      id: {
        $in: removedLinks.map(({ access_control_id }) => access_control_id),
      },
      $notExistsJoined: { access_control_connections: {} },
    });
    if (llmCredentials) {
      const finishCredentialSync = logTimedStep(
        "Synchronizing configured LLM credentials",
      );
      await syncConfiguredLlmCredentials(stateTx, llmCredentials, admin.id);
      finishCredentialSync();
    }
    const [sharedWorkspaces, publishedMethods, credentials, prompts] =
      await Promise.all([
        tx.workspaces.find(
          {
            name: { $in: [...sharedNames] },
            connection_id: connectionId,
            published: true,
          },
          { select: { id: 1, name: 1 } },
        ),
        tx.published_methods.find(
          {
            name: { $in: rules.flatMap((rule) => rule.publishedMethods ?? []) },
            connection_id: connectionId,
          },
          { select: { id: 1, name: 1 } },
        ),
        tx.llm_credentials.find(
          {
            name: {
              $in: rules.flatMap((rule) => rule.allowedCredentials ?? []),
            },
          },
          { select: { id: 1, name: 1 } },
        ),
        tx.llm_prompts.find(
          {
            name: {
              $in: rules.flatMap((rule) => rule.allowedPrompts ?? []),
            },
          },
          { select: { id: 1, name: 1 } },
        ),
      ]);
    for (const rule of rules) {
      const { viewPublishedWorkspaces, ...dbsPermissions } =
        rule.dbsPermissions ?? {};
      const workspaceIds = (viewPublishedWorkspaces?.workspaceNames ?? []).map(
        (name) => getNamedId(sharedWorkspaces, name, "published workspace"),
      );
      const methods = (rule.publishedMethods ?? []).map((name) => ({
        published_method_id: getNamedId(
          publishedMethods,
          name,
          "published function",
        ),
      }));
      /* Match CLI settings exactly, even if a newer config exists. */
      const grants: McpToolGrant[] = [];
      for (const { server_name, tool_name, config } of rule.allowedMcpTools ??
        []) {
        const serverConfig =
          config &&
          (await tx.mcp_server_configs.findOne(
            { server_name, config },
            { select: { id: 1 } },
          ));
        if (config && !serverConfig) {
          throw new Error(
            `No matching MCP configuration for ${server_name}/${tool_name}`,
          );
        }
        grants.push({
          server_name,
          server_config_id: serverConfig?.id ?? null,
          tool_name,
        });
      }
      await tx.access_control.insert({
        database_id: databaseId,
        name: rule.name,
        llm_budget: rule.llm_budget,
        ...(grants.length && { access_control_mcp_tools: grants }),
        ...(rule.allowedCredentials?.length && {
          access_control_llm_credentials: rule.allowedCredentials.map(
            (name) => ({
              credential_id: getNamedId(credentials, name, "LLM credential"),
            }),
          ),
        }),
        ...(rule.allowedPrompts?.length && {
          access_control_llm_prompts: rule.allowedPrompts.map((name) => ({
            prompt_id: getNamedId(prompts, name, "LLM prompt"),
          })),
        }),
        dbPermissions: rule.dbPermissions,
        dbsPermissions:
          rule.dbsPermissions ?
            {
              ...dbsPermissions,
              ...(viewPublishedWorkspaces && {
                viewPublishedWorkspaces: { workspaceIds },
              }),
            }
          : null,
        access_control_connections: [{ connection_id: connectionId }],
        access_control_user_types: rule.userTypes.map((user_type) => ({
          user_type: user_type as DBSSchema["user_types"]["id"],
        })),
        ...(methods.length && { access_control_methods: methods }),
      });
    }
  });
  finishResourceSync();
  /* Workflow validation needs the registered connection and committed credentials. */
  return async () => {
    const workflowKeys = Object.keys(workflows);
    if (!workflowKeys.length) return;
    const finishWorkflowSync = logTimedStep(
      `Synchronizing ${workflowKeys.length} configured workflows`,
    );
    for (const workflowKey of workflowKeys) {
      await getConfiguredWorkflow(dbs, connectionId, admin.id, workflowKey);
    }
    finishWorkflowSync();
  };
};

const getNamedId = <T extends string | number>(
  rows: { id: T; name: string | null }[],
  name: string,
  resourceName: string,
): T => {
  const matches = rows.filter((row) => row.name === name);
  if (matches.length !== 1) {
    throw new Error(
      `Expected one ${resourceName} named "${name}"; found ${matches.length}`,
    );
  }
  return matches[0]!.id;
};
