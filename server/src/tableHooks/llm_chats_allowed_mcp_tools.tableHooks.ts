import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import { isDefined } from "@common/filterUtils";
import { chatMcpToolKey } from "@common/mcp/mcpToolAccess";
import { getDefaultMcpConfig } from "@common/mcp/web.mcp.schema";
import type { TableHooks } from "prostgles-server";
import { pickKeys } from "prostgles-types";
import { getMCPFullToolName } from "@common/mcpUtils";
import { saveToolUseResults } from "@src/serverFunctions/askLLM/saveToolUseResults";
import { USER_TYPES } from "@common/authTypesAndConstants";

export const llmChatsAllowedMcpToolsTableHooks: TableHooks<DBGeneratedSchema> =
  {
    llm_chats_allowed_mcp_tools: {
      afterEach: [
        {
          commands: { update: 1, delete: 1 },
          changedFields: ["server_config_id"],
          validate: async ({ row, dbx, command, onCommit }) => {
            const { chat_id, server_name, tool_name, server_config_id } = row;
            /* On deletion, deny all pending requests for this chat tool.
             * On a switch, deny only those for other configurations. */
            const denied = await dbx.mcp_tool_approval_requests.update(
              {
                chat_id,
                response: null,
                server_name,
                tool_name,
                ...(command === "update" && {
                  server_config_id: { $isDistinctFrom: server_config_id },
                }),
              },
              { response: "deny", updated: new Date() },
              {
                returning: {
                  user_id: 1,
                  source: 1,
                  tool_use_id: 1,
                },
              },
            );
            /* The proxy reads denials directly. Save chat results after commit. */
            const requests =
              denied?.filter(({ source }) => source.type === "chat") ?? [];
            const [first] = requests;
            if (!first) {
              return;
            }
            onCommit(({ dbo }) =>
              saveToolUseResults({
                dbs: dbo,
                chatId: chat_id,
                user: { id: first.user_id },
                cancelRemainingCallsIfNoPendingApprovals: true,
                userMessage: requests.map((request) => ({
                  type: "tool_result",
                  tool_name: getMCPFullToolName(server_name, tool_name),
                  tool_use_id: request.tool_use_id,
                  content: "Tool access changed while approval was pending",
                  is_error: true,
                })),
              }),
            );
          },
        },
      ],
      afterAll: [
        {
          commands: { insert: 1, update: 1 },
          /* Assigning the default config below must not reset explicit auto-approval. */
          preventRecursion: true,
          changedFields: ["server_name", "server_config_id", "tool_name"],
          validate: async (args) => {
            const { dbx, rows, localParams } = args;
            /* Changing configs requires a fresh opt-in to auto-approval. */
            if (args.command === "update") {
              const { data } = args;
              const [first] = data;
              for (const row of rows) {
                if (!row.auto_approve) {
                  continue;
                }
                /* One update can target many grants. Bulk upserts supply one input per grant. */
                const input =
                  data.length === 1 ?
                    first
                  : data.find((grant) =>
                      chatMcpToolKey.every((key) => grant[key] === row[key]),
                    );
                if (!input?.auto_approve) {
                  await dbx.llm_chats_allowed_mcp_tools.update(
                    pickKeys(row, chatMcpToolKey),
                    { auto_approve: false },
                  );
                  row.auto_approve = false;
                }
              }
            }
            /* Only admins and internal writes can set up servers here. */
            const remoteRequest = localParams?.isRemoteRequest;
            if (
              remoteRequest &&
              remoteRequest.user?.type !== USER_TYPES.ADMIN
            ) {
              return;
            }

            const serverNames = Array.from(
              new Set(rows.map((row) => row.server_name).filter(isDefined)),
            );
            const serversWithoutConfigId = Array.from(
              new Set(
                rows
                  .map((row) =>
                    row.server_config_id ? undefined : row.server_name,
                  )
                  .filter(isDefined),
              ),
            );
            const serversThatNeedConfigs = await dbx.mcp_servers.find(
              {
                name: { $in: serversWithoutConfigId },
                config_schema: { $ne: null },
              },
              { select: { name: 1, config_schema: 1 } },
            );

            const defaultServerConfigs = serversThatNeedConfigs
              .map((server) => {
                const defaultConfig = getDefaultMcpConfig(server.config_schema);
                if (!defaultConfig) {
                  return;
                }
                return {
                  server,
                  defaultConfig,
                };
              })
              .filter(isDefined);

            if (
              serversThatNeedConfigs.length &&
              serversThatNeedConfigs.length === defaultServerConfigs.length
            ) {
              for (const { server, defaultConfig } of defaultServerConfigs) {
                const configData = {
                  server_name: server.name,
                  config: defaultConfig,
                };
                const config =
                  (await dbx.mcp_server_configs.findOne(configData)) ||
                  (await dbx.mcp_server_configs.insert(configData, {
                    returning: { id: 1 },
                  }));
                const conditions = rows
                  .filter(
                    (row) =>
                      row.server_name === server.name &&
                      !Number.isFinite(row.server_config_id),
                  )
                  .map((row) => pickKeys(row, chatMcpToolKey));
                if (!conditions.length) {
                  throw new Error(
                    `No conditions found for server ${server.name} to update server_config_id`,
                  );
                }
                await dbx.llm_chats_allowed_mcp_tools.update(
                  {
                    $or: conditions,
                  },
                  {
                    server_config_id: config.id,
                  },
                );
              }
            } else if (serversThatNeedConfigs.length) {
              throw new Error(
                `MCP Servers ${JSON.stringify(
                  serversThatNeedConfigs.map((s) => s.name).join(", "),
                )} require a server_config_id to be set for allowed tools. Please provide a valid server_config_id.`,
              );
            }

            if (serverNames.length) {
              await dbx.mcp_servers.update(
                {
                  name: { $in: serverNames },
                  enabled: false,
                },
                {
                  enabled: true,
                },
              );
            }
          },
        },
      ],
    },
  };
