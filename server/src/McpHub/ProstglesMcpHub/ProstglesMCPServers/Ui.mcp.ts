import type { GeneratedFunctionSchema } from "@common/DBGeneratedSchema";
import {
  getMCPFullToolName,
  getProstglesMCPFullToolName,
} from "@common/mcpUtils";
import { getMcpToolKey, type McpToolGrant } from "@common/mcp/mcpToolAccess";
import { PROSTGLES_MCP_SERVERS_AND_TOOLS } from "@common/prostglesMcp";
import { connectionManager, type DBS } from "@src/index";
import { statePrgl } from "@src/init/startProstgles";
import { isEmpty, isObject, pickKeys } from "prostgles-types";
import { getDockerMCPServerProxy } from "../../DockerSandbox/dockerMCPServerProxy/dockerMCPServerProxy";
import type {
  McpCallContext,
  ProstglesMcpServerDefinition,
  ProstglesMcpServerHandler,
  ProstglesMcpServerHandlerTyped,
} from "../ProstglesMCPServerTypes";
import { createAgenticWorkflow } from "./Prostgles/agenticWorkflow/createAgenticWorkflow";
import { getValidatedMcpServerToolsAllowed } from "./Prostgles/agenticWorkflow/definitionValidation/getValidatedMcpServerToolsAllowed";
import { getAgentConfigWithDefaults } from "./Prostgles/agenticWorkflow/proxyHandlers/getAgentConfigWithDefaults";
import { getAgenticWorkflowDockerCoreFiles } from "./Prostgles/agenticWorkflow/runtimeSetup/getAgenticWorkflowDockerCoreFiles";
import { getToolTypescriptSchemas } from "./Prostgles/agenticWorkflow/runtimeSetup/getToolTypescriptSchemas";
import { fetchTools } from "./Prostgles/fetchTools";
import { runCodeInSandboxContainer } from "./Prostgles/runCodeInSandboxContainer";
import { startAgent } from "./Prostgles/startAgent";
import { validateCreateDashboards } from "./Prostgles/validateCreateDashboards";
import { glob } from "glob";
import { DIRECTORIES } from "@src/electronConfig";
import { validateDatabaseAccessDefinitions } from "./Prostgles/agenticWorkflow/definitionValidation/validateDatabaseAccessDefinitions";
import { getCreateAgentInputWithDefaults } from "@src/serverFunctions/askLLM/getCreateAgentInputWithDefaults";
import { mergeTableMetadata } from "./Prostgles/mergeTableMetadata";
import { getMcpToolAccessFilter } from "../../getMcpToolAccessFilter";

const serverName = "prostgles-ui" as const;
const tools = PROSTGLES_MCP_SERVERS_AND_TOOLS[serverName];
const definition = {
  icon_path: "CubeOutline",
  label: "Prostgles",
  description: "Tools to assist with Prostgles UI tasks",
  config_schema: undefined,
  tools,
} as const satisfies ProstglesMcpServerDefinition;

export const getRunTypescriptInNodejsFiles = (
  entrypointTs: string,
  packageDependencies: Record<string, string>,
) => {
  return {
    ...getAgenticWorkflowDockerCoreFiles(packageDependencies),
    "index.ts": entrypointTs,
  };
};

const handler = {
  start: (dbs) => {
    return {
      stop: async () => {
        await getDockerMCPServerProxy()?.then((s) => s.destroy());
      },
      tools: {
        run_code_in_sandbox: runCodeInSandboxContainer,
        run_typescript_in_nodejs: async (
          { entrypointTs, packageDependencies, ...otherOpts },
          context,
        ) => {
          return runCodeInSandboxContainer(
            {
              ...otherOpts,
              files: {
                ...getAgenticWorkflowDockerCoreFiles(packageDependencies),
                "index.ts": entrypointTs,
              },
            },
            context,
          );
        },
        ask_user_questions: () => {
          // never called
          // eslint-disable-next-line @typescript-eslint/no-unsafe-return
          return "" as any;
        },
        create_agent: async (
          input,
          { connection_id, user_id, chat, messageId },
        ) => {
          if (!statePrgl) {
            throw new Error("Prostgles state is not initialized");
          }
          const { clientMethods } = await statePrgl.getClientDBHandlers(
            { userId: user_id },
            {
              methods: { askLLM: true },
            },
          );
          const dbsClientFunctions = clientMethods as unknown as {
            [K in keyof GeneratedFunctionSchema]: {
              run: GeneratedFunctionSchema[K];
            };
          };

          const {
            name,
            firstMessage,
            autoApproveAllTools,
            tools,
            timeout,
            ...config
          } = await getCreateAgentInputWithDefaults(input, chat.id, dbs);
          const configWithDefaults = await getAgentConfigWithDefaults(
            {
              agentName: name,
              agentConfig: {
                ...config,
                outputSchema: { result: { type: "string" } },
              },
              definition_override: null,
            },
            dbs,
          );
          const toolsWithInfo =
            tools &&
            (await getValidatedMcpServerToolsAllowed(
              dbs,
              tools,
              configWithDefaults.mcpServerConfigs,
              user_id,
            ));

          const createAgentFullToolName = getProstglesMCPFullToolName(
            "prostgles-ui",
            "create_agent",
          );
          const createAgentTool = toolsWithInfo?.find(
            (t) =>
              getMCPFullToolName(t.server_name, t.name) ===
              createAgentFullToolName,
          );
          if (createAgentTool) {
            throw new Error(
              `Tool "${createAgentFullToolName}" cannot be used as a tool within an agent created by the "${createAgentFullToolName}" tool to prevent privilege escalation and infinite recursion.`,
            );
          }

          const agentOutput = await startAgent(
            firstMessage,
            {
              name,
              toolsWithInfo,
              configWithDefaults,
              autoApproveAllTools,
              requestTimestamp: new Date(),
            },
            {
              askLLM: dbsClientFunctions.askLLM.run,
              userId: user_id,
              connectionId: connection_id,
              dbs,
              signal: undefined,
              started: Date.now(),
              timeout,
              chatId: chat.id,
              messageId,
              workflowRunId: chat.parent_agentic_workflow_run_id ?? undefined,
            },
          );
          if (
            !isObject(agentOutput) ||
            typeof agentOutput.result !== "string"
          ) {
            throw new Error("Expected create_agent to return a string result");
          }
          return { success: true, result: agentOutput.result };
        },
        create_tables: async ({ ddlStatements }, { connection_id }) => {
          await validateDatabaseAccessDefinitions({
            connection_id,
            usedTables: [],
            databaseAccessDefinitions: {
              mode: "custom",
              ddlStatements,
              tablePermissions: {},
            },
            allowEmptyTablePermissions: true,
          });
          const connPrgl =
            connectionManager.getActiveConnectionSilentFail(connection_id);
          if (!connPrgl) {
            throw new Error(`Connection with id ${connection_id} not found`);
          }
          if (!ddlStatements) {
            throw new Error(`ddlStatements is required for create_tables tool`);
          }
          await connPrgl.prgl.sql(ddlStatements);
          return { data: [] };
        },
        request_tool_access: async (
          { databaseAccess, mcpServerTools },
          context,
        ) => {
          const { connection_id } = context;
          const validatedTools =
            mcpServerTools &&
            (await getRequestedMcpTools(dbs, mcpServerTools, context));
          if (mcpServerTools && !validatedTools?.length) {
            throw new Error(
              `mcpServerTools is empty. Either exclude it or provide valid tool server names.`,
            );
          }

          const customAccess =
            databaseAccess?.mode === "custom" ? databaseAccess : undefined;

          await validateDatabaseAccessDefinitions({
            connection_id,
            usedTables: [],
            databaseAccessDefinitions: customAccess,
            allowEmptyTablePermissions: true,
          });
          if (!mcpServerTools && !databaseAccess) {
            throw new Error(
              `At least one of mcpServerTools or databaseAccess must be provided`,
            );
          }

          return { validatedTools: validatedTools ?? [] };
        },
        create_agentic_workflow: createAgenticWorkflow,
        get_tool_list: async (_, context) => {
          const options = await getRestrictedMcpToolOptions(dbs, context);
          if (options) {
            return options.map(({ server_name, tool_name }) => ({
              server_name,
              tool_name,
            }));
          }
          const mcpTools = await getValidatedMcpServerToolsAllowed(
            dbs,
            "*",
            undefined,
            undefined,
          );
          return mcpTools.map(({ server_name, name }) => {
            return { server_name, tool_name: name };
          });
        },
        get_specific_tool_schemas: async (
          { mcpServerTools, infoLevel },
          context,
        ) => {
          const options = await getRestrictedMcpToolOptions(dbs, context);
          if (options) {
            /* Check every tool before reading the shared schemas. */
            const allowed = new Set(
              options.map(({ server_name, tool_name }) =>
                getMcpToolKey(server_name, tool_name),
              ),
            );
            if (
              Object.entries(mcpServerTools).some(([server_name, tools]) =>
                Object.keys(tools).some(
                  (tool_name) =>
                    !allowed.has(getMcpToolKey(server_name, tool_name)),
                ),
              )
            ) {
              throw new Error(
                "MCP tool access is required to retrieve its schema",
              );
            }
          }
          return getToolTypescriptSchemas(
            dbs,
            mcpServerTools, // ?? "*",
            "llm",
            infoLevel,
            context.user_id,
          );
        },
        create_dashboards: async ({ prostglesWorkspaces }, ctx) => {
          return validateCreateDashboards(prostglesWorkspaces, ctx);
        },
        compact_context: async (_args, { chat }) => {
          const messageCount = await dbs.llm_messages.count({
            chat_id: chat.id,
          });
          if (!messageCount) {
            throw new Error("No messages to compact");
          }
          return "Done";
        },
        get_tables_metadata: async ({ tableNames }, { connection_id }) => {
          const con = await dbs.connections.findOne({
            id: connection_id,
          });
          if (!con) {
            throw new Error(`Connection with id ${connection_id} not found`);
          }
          return pickKeys(con.table_options ?? {}, tableNames);
        },
        set_tables_metadata: async ({ metadata }, { connection_id }) => {
          const con = await dbs.connections.findOne({
            id: connection_id,
          });
          if (!con) {
            throw new Error(`Connection with id ${connection_id} not found`);
          }
          const tableOptions = mergeTableMetadata(
            con.table_options,
            metadata,
          ) as NonNullable<typeof con.table_options>;
          await dbs.connections.update(
            { id: connection_id },
            {
              table_options: tableOptions,
            },
          );
        },
        find_icons: async ({ query }) => {
          const results = await glob("**/*.svg", {
            cwd: DIRECTORIES.CLIENT_ICONS,
            nodir: true,
            signal: AbortSignal.timeout(5_000),
          });

          return results
            .map((filePath) => {
              return filePath.slice(0, -4); // remove .svg extension
            })
            .filter((filePath) => {
              return (
                !query || filePath.toLowerCase().includes(query.toLowerCase())
              );
            });
        },
      },
      fetchTools,
    };
  },
} satisfies ProstglesMcpServerHandlerTyped<typeof definition>;

export const ProstglesUiMCPServer = {
  definition,
  handler: handler as ProstglesMcpServerHandler,
};

const getRequestedMcpTools = async (
  dbs: DBS,
  requested: Record<string, Record<string, 1>>,
  context: McpCallContext,
) => {
  if (isEmpty(requested)) {
    return [];
  }
  const options = await getRestrictedMcpToolOptions(dbs, context);
  if (options) {
    return options.filter(
      ({ server_name, tool_name }) => requested[server_name]?.[tool_name] === 1,
    );
  }

  /* Unrestricted requests use the newest config per server. */
  const latestConfigs = await dbs.mcp_server_configs.find(
    { server_name: { $in: Object.keys(requested) } },
    { select: { server_name: 1, configId: { $max: ["id"] } } },
  );
  const requestedTools = await getValidatedMcpServerToolsAllowed(
    dbs,
    requested,
    Object.fromEntries(
      latestConfigs.map(({ server_name, configId }) => [
        server_name,
        { configId: Number(configId) },
      ]),
    ),
    context.user_id,
  );
  return requestedTools.map(({ grant }) => grant);
};

const getRestrictedMcpToolOptions = async (
  dbs: DBS,
  context: McpCallContext,
) => {
  const access = await getMcpToolAccessFilter(dbs, context);
  if (!access) {
    return null;
  }
  /* Default each tool to its newest permitted configuration. */
  const grants = await dbs.access_control_mcp_tools.find(access, {
    select: {
      server_name: 1,
      tool_name: 1,
      latest: { $max: ["server_config_id"] },
    },
  });
  return grants.map(({ server_name, tool_name, latest }): McpToolGrant => ({
    server_name,
    tool_name,
    server_config_id: latest === null ? null : Number(latest),
  }));
};
