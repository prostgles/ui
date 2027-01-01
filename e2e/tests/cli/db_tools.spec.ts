import { expect, test } from "@playwright/test";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import {
  createConfigTestProject,
  redirectConfigTestFetch,
} from "../utils/createConfigTestProject";
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";
import { json } from "node:stream/consumers";
import { join, resolve } from "node:path";
import type { DBSchema } from "../../../common/DBGeneratedSchema";
import {
  DEFAULT_AGENT_TIMEOUT_MS,
  getLLMMessageToolUse,
  getLLMMessageToolUseResult,
} from "../../../common/llmUtils";
import { startMockLLMProvider } from "../testAskLLM/startMockLLMProvider";
import type { JSONB } from "prostgles-types";
import type { dbMcpSchema } from "../../../common/mcp/db.mcp.schema";
import type { uiMcpSchema } from "../../../common/mcp/ui.mcp.schema";
import { webMcpConfigSchema } from "../../../common/mcp/web.mcp.schema";
import { makeToolUse, type ToolUse } from "../testAskLLM/utils";
import type {
  SchemaConfig,
  SchemaConfigAccessControl,
} from "../../../server/dist/server/src/schemaConfig";
import { getProstglesMCPFullToolName } from "../../../common/mcpUtils";

test("table metadata updates preserve omitted settings and replace arrays", async () => {
  const config = {
    id: "table-metadata-test",
    tableConfig: {
      notices: {
        columns: { id: "integer PRIMARY KEY", title: "text", body: "text" },
      },
    },
  };
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    logPath: test.info().outputPath("deployment.log"),
  });
  try {
    const { db, sql, methods } = await deployment.connectStateAs("admin");
    const connection = await db.connections!.findOne({ name: config.id });
    const connectionFilter = { id: connection!.id };
    await db.connections!.update(connectionFilter, { table_options: null });
    await sql!(
      "INSERT INTO llm_credentials (provider_id, api_key, user_id) SELECT 'Ollama', 'unused-test-key', id FROM users WHERE username = 'admin'",
    );
    const chat = await db.llm_chats!.insert(
      {
        user_id: (await db.users!.findOne({ username: "admin" }))!.id,
        connection_id: connection!.id,
      },
      { returning: "*" },
    );
    const toolUseId = "update-table-metadata";
    const toolName = getProstglesMCPFullToolName(
      "prostgles-ui",
      "set_tables_metadata",
    );
    const metadataTool = await db.mcp_server_tools!.findOne({
      server_name: "prostgles-ui",
      name: "set_tables_metadata",
    });
    await db.llm_chats_allowed_mcp_tools!.insert({
      chat_id: chat.id,
      server_name: "prostgles-ui",
      tool_name: metadataTool!.name,
      auto_approve: true,
    });
    const advertisedTools = await methods!.getLLMAllowedChatTools!({
      chatId: chat.id,
    });
    expect(
      advertisedTools?.find(({ name }) => name === toolName)?.input_schema,
    ).toEqual(metadataTool!.inputSchema);
    await db.llm_messages!.insertMany([
      {
        chat_id: chat.id,
        total_tokens: 0,
        message: [
          { type: "tool_use", id: toolUseId, name: toolName, input: {} },
        ],
      },
      {
        chat_id: chat.id,
        total_tokens: 0,
        message: [
          {
            type: "tool_result",
            tool_use_id: toolUseId,
            tool_name: toolName,
            content: "Pending",
          },
        ],
      },
    ]);
    const updateMetadata = async (
      metadata: NonNullable<DBSchema["connections"]["table_options"]>,
    ) => {
      const result = await methods!.reRunMCPServerTool!({
        chatId: chat.id,
        serverName: "prostgles-ui",
        toolName: "set_tables_metadata",
        reRunToolUseId: toolUseId,
        args: { metadata },
      });
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      return (await db.connections!.findOne(connectionFilter))!.table_options;
    };
    const originalMetadata = {
      notices: {
        label: "Notices",
        icon: "Text",
        columns: {
          title: { label: "Title", show: false, width: 240 },
          body: { label: "Body" },
        },
        card: {
          headerColumn: "title",
          subHeaderColumns: ["id"],
          summaryFields: ["body"],
        },
      },
      other_table: { label: "Other table" },
    };
    expect(await updateMetadata(originalMetadata)).toEqual(originalMetadata);
    const layoutSections = [
      {
        header: "Content",
        columns: 2 as const,
        items: [
          {
            key: "body",
            columnSpan: 2 as const,
            labelPlacement: "hidden" as const,
          },
        ],
      },
    ];
    const updatedMetadata = await updateMetadata({
      notices: { card: { summaryFields: [], layoutSections } },
    });
    expect(updatedMetadata).toEqual({
      ...originalMetadata,
      notices: {
        ...originalMetadata.notices,
        card: {
          ...originalMetadata.notices.card,
          summaryFields: [],
          layoutSections,
        },
      },
    });
    expect(await updateMetadata({ notices: { card: {} } })).toEqual(
      updatedMetadata,
    );
    const replacedSections = [{ layout: "inline" as const, items: ["body"] }];
    expect(
      await updateMetadata({
        notices: {
          card: { subHeaderColumns: [], layoutSections: replacedSections },
        },
      }),
    ).toEqual({
      ...updatedMetadata,
      notices: {
        ...updatedMetadata!.notices,
        card: {
          ...updatedMetadata!.notices!.card,
          subHeaderColumns: [],
          layoutSections: replacedSections,
        },
      },
    });
    const expectRejectedMetadata = async (
      metadata: NonNullable<DBSchema["connections"]["table_options"]>,
      message: string,
    ) => {
      const before = (await db.connections!.findOne(connectionFilter))!
        .table_options;
      const result = await methods!.reRunMCPServerTool!({
        chatId: chat.id,
        serverName: "prostgles-ui",
        toolName: "set_tables_metadata",
        reRunToolUseId: toolUseId,
        args: { metadata },
      });
      expect(result.isError).toBe(true);
      expect(JSON.stringify(result)).toContain(message);
      expect(
        (await db.connections!.findOne(connectionFilter))!.table_options,
      ).toEqual(before);
    };
    /* Validate the merged card, including duplicates across header, summary and sections. */
    await expectRejectedMetadata(
      { notices: { card: { summaryFields: ["body"] } } },
      "is already used in this card",
    );
    await expectRejectedMetadata(
      { notices: { card: { summaryFields: ["title"] } } },
      "is already used in this card",
    );
    await expectRejectedMetadata(
      { notices: { card: { layoutSections: [{ items: ["body", "body"] }] } } },
      "is already used in this card",
    );
    await expectRejectedMetadata(
      {
        notices: {
          card: {
            layoutSections: [
              { columns: 1, items: [{ key: "body", columnSpan: 2 }] },
            ],
          },
        },
      },
      "columnSpan must be between 1 and 1",
    );
    await expectRejectedMetadata(
      { notices: { card: { layoutSections: [{ items: [""] }] } } },
      "field name cannot be empty",
    );
    expect(
      await updateMetadata({ notices: { card: { layoutSections: [] } } }),
    ).toMatchObject({
      notices: { card: { summaryFields: [], layoutSections: [] } },
    });
    expect(JSON.stringify(metadataTool)).not.toContain('"infoLevel"');
    expect(JSON.stringify(metadataTool)).toContain('"layout"');

    /* Agents can enable basic HTML without options that weaken sanitisation. */
    const htmlMetadata = await updateMetadata({
      notices: { columns: { body: { format: { type: "HTML" } } } },
    });
    expect(htmlMetadata!.notices!.columns!.body!.format).toEqual({
      type: "HTML",
    });
    expect(JSON.stringify(metadataTool)).not.toContain("noSanitize");
    expect(JSON.stringify(metadataTool)).not.toContain("allowedHTMLTags");
    expect(JSON.stringify(metadataTool)).toContain("background-color");
    expect(JSON.stringify(metadataTool)).toContain(
      "Content is clipped to its container",
    );

    /* Reject oversized summaries through MCP, direct metadata writes and CLI sync. */
    const summaryFields = Array.from(
      { length: 10 },
      (_, index) => `summary_${index}`,
    );
    await updateMetadata({ notices: { card: { summaryFields } } });
    const oversizedCard = { summaryFields: [...summaryFields, "extra"] };
    await expectRejectedMetadata(
      { notices: { card: oversizedCard } },
      "at most 10 fields",
    );
    await expect(
      db.connections!.update(connectionFilter, {
        table_options: { notices: { card: oversizedCard } },
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("at most 10 fields"),
    });
    await expect(
      db.connections!.update(connectionFilter, {
        table_options: {
          notices: { card: { summaryFields: ["body", "body"] } },
        },
      }),
    ).rejects.toMatchObject({
      message: expect.stringContaining("is already used in this card"),
    });

    /* CLI configuration validates section layouts before saving them. */
    appendFileSync(
      `${configPath}/index.js`,
      `\nmodule.exports.connection = ${JSON.stringify({
        table_options: {
          notices: {
            card: { layoutSections: [{ layout: "invalid", items: ["body"] }] },
          },
        },
      })};`,
    );
    await expect(deployment.syncSchema()).rejects.toMatchObject({
      message: expect.stringContaining("layout must be grid or inline"),
    });

    appendFileSync(
      `${configPath}/index.js`,
      `\nmodule.exports.connection = ${JSON.stringify({
        table_options: { notices: { card: oversizedCard } },
      })};`,
    );
    await expect(deployment.syncSchema()).rejects.toMatchObject({
      message: expect.stringContaining("at most 10 fields"),
    });
  } finally {
    await deployment.dispose();
  }
});

test("assistant SQL tools recheck Run SQL permission on the chat connection", async () => {
  const responses: ToolUse[] = [];
  const provider = await startMockLLMProvider(responses);
  const providerName = "Ollama";
  const sqlToolNames = [
    "execute_sql",
    "execute_readonly_sql",
  ] satisfies (keyof typeof dbMcpSchema)[];
  const webTool = {
    server_name: "web",
    tool_name: "fetch",
    config: {
      type: "local",
      value: { access: webMcpConfigSchema.access.defaultValue },
    },
  } satisfies NonNullable<SchemaConfigAccessControl["allowedMcpTools"]>[number];
  const config = {
    id: "chat-sql-permission-test",
    llmCredentials: [{ provider: providerName, apiKey: "test-key" }],
    accessControl: [
      {
        name: "Assistant users",
        userTypes: ["default"],
        allowedCredentials: [providerName],
        allowedPrompts: ["Chat"],
        allowedMcpTools: [
          ...sqlToolNames.map((tool_name) => ({
            server_name: "db",
            tool_name,
            config: null,
          })),
          webTool,
        ],
        dbPermissions: { type: "Run SQL", allowSQL: true },
      },
    ],
    tableConfig: {},
  } satisfies SchemaConfig;
  let deployment: Awaited<ReturnType<typeof createTestDeployment>> | undefined;
  try {
    const configPath = createConfigTestProject(config);
    redirectConfigTestFetch(configPath, {
      "http://localhost:11434/v1/chat/completions": provider.apiUrl,
      "http://localhost:11434/v1/models": new URL("/v1/models", provider.apiUrl)
        .href,
    });
    deployment = await createTestDeployment({
      projectRole: "owner",
      separateProjectCluster: true,
      configId: config.id,
      configPath,
      users: [
        { key: "admin", type: "admin" },
        { key: "reader", type: "default" },
      ],
      logPath: test.info().outputPath("deployment.log"),
    });
    const admin = await deployment.connectStateAs("admin");
    const server = { server_name: webTool.server_name };
    const webConfig = await admin.db.mcp_server_configs!.findOne(server);
    if (!webConfig) {
      throw new Error("Missing default web configuration");
    }
    await admin.db.mcp_server_configs!.insert({
      ...server,
      config: {
        type: "local",
        value: { access: { mode: "allow", urls: ["example.test"] } },
      },
    });
    /* Re-sync must keep the configured grant even when a newer config exists. */
    await deployment.syncSchema();
    expect(
      await admin.db.access_control_mcp_tools!.find(server, {
        select: { server_config_id: 1 },
      }),
    ).toEqual([{ server_config_id: webConfig.id }]);
    const reader = await deployment.connectStateAs("reader");
    const connection = await reader.db.connections!.findOne({
      name: config.id,
    });
    const stateConnection = await admin.db.connections!.findOne({
      is_state_db: true,
    });
    const model = await reader.db.llm_models!.findOne({
      provider_id: providerName,
      name: "mymodel",
    });
    const prompt = await reader.db.llm_prompts!.findOne({ name: "Chat" });
    if (!connection || !stateConnection || !model || !prompt)
      throw new Error("Missing chat fixtures");
    const chatOptions = {
      model: model.id,
      llm_prompt_id: prompt.id,
      user_id: reader.auth.user!.id,
      db_data_permissions: { mode: "execute_sql", auto_approve: true },
    } satisfies Partial<DBSchema["llm_chats"]>;
    await expect(
      reader.db.llm_chats!.insert({
        ...chatOptions,
        connection_id: stateConnection.id,
      }),
    ).rejects.toBeTruthy();
    const chat = await reader.db.llm_chats!.insert(
      { ...chatOptions, connection_id: connection.id },
      { returning: "*" },
    );
    const requestSqlTools = async (
      client: typeof reader,
      toolNames = sqlToolNames,
    ) => {
      const tool = toolNames.map((toolName) =>
        makeToolUse("db", toolName, {
          sql: "SELECT $1::int AS value",
          query_params: [42],
        }),
      );
      responses.push({ tool });
      await client.methods!.askLLM!({
        chatId: chat.id,
        connectionId: connection.id,
        type: "new-message",
        schema: "",
        userMessage: [{ type: "text", text: "Check SQL permissions" }],
      });
      return tool;
    };
    const runSqlTools = async (
      client: typeof reader,
      toolNames: typeof sqlToolNames,
    ) => {
      await requestSqlTools(client, toolNames);
      const calls = await client.db.mcp_server_tool_calls!.find(
        { chat_id: chat.id },
        { orderBy: { id: -1 }, limit: toolNames.length },
      );
      return Object.fromEntries(
        calls.map((call) => [call.mcp_tool_name, call.output]),
      );
    };
    /* The project owner cannot create the read-only role. Both tools must check access before execution. */
    expect(await runSqlTools(reader, ["execute_sql"])).toMatchObject({
      execute_sql: { structuredContent: [{ value: 42 }] },
    });
    await Promise.all([
      new Promise<void>((resolve) =>
        reader.socket.once("disconnect", () => resolve()),
      ),
      admin.db.access_control!.update(
        { name: "Assistant users" },
        { dbPermissions: { type: "Run SQL", allowSQL: false } },
      ),
    ]);
    const denied = {
      isError: true,
      structuredContent: {
        message: "You do not have permission to run SQL on this connection",
      },
    };
    const reconnected = await deployment.connectStateAs("reader");
    expect(await runSqlTools(reconnected, sqlToolNames)).toMatchObject({
      execute_sql: denied,
      execute_readonly_sql: denied,
    });
    await test.step("removing chat tools denies pending requests and completes their tool results", async () => {
      const { db } = reconnected;
      const chatFilter = { chat_id: chat.id };
      const grants = {
        ...chatFilter,
        server_name: "db",
        tool_name: { $in: sqlToolNames },
      };
      await db.llm_chats_allowed_mcp_tools!.update(grants, {
        auto_approve: false,
      });
      await requestSqlTools(reconnected);
      const approvals = db.mcp_tool_approval_requests!;
      const pending = await approvals.find({ ...chatFilter, response: null });
      expect(pending).toHaveLength(2);
      await db.llm_chats_allowed_mcp_tools!.delete(grants);
      expect(await approvals.count({ ...chatFilter, response: "deny" })).toBe(
        2,
      );
      const results = (await db.llm_messages!.find(chatFilter)).flatMap(
        getLLMMessageToolUseResult,
      );
      for (const { tool_use_id } of pending) {
        expect(results).toContainEqual(
          expect.objectContaining({ tool_use_id, is_error: true }),
        );
      }
    });
    await test.step("revoking the last approval cancels waiting automatic calls in the same batch", async () => {
      const { db } = reconnected;
      const chatFilter = { chat_id: chat.id };
      const grants = db.llm_chats_allowed_mcp_tools!;
      await grants.insertMany(
        sqlToolNames.map((tool_name) => ({
          ...chatFilter,
          tool_name,
          server_name: "db",
          auto_approve: tool_name === "execute_sql",
        })),
      );
      const requests = await requestSqlTools(reconnected);
      const pending = { ...chatFilter, response: null };
      expect(await db.mcp_tool_approval_requests!.count(pending)).toBe(1);
      await grants.delete({ ...chatFilter, auto_approve: false });
      expect(await db.mcp_tool_approval_requests!.count(pending)).toBe(0);
      const results = (await db.llm_messages!.find(chatFilter)).flatMap(
        getLLMMessageToolUseResult,
      );
      for (const { id } of requests) {
        expect(results).toContainEqual(
          expect.objectContaining({ tool_use_id: id, is_error: true }),
        );
      }
    });
  } finally {
    await Promise.all([deployment?.dispose(), provider.close()]);
  }
});

test("database tools accept Prostgles params and preserve scoped access", async () => {
  const config = {
    id: "db-tool-select-test",
    tableConfig: {
      notices: {
        columns: { id: "integer PRIMARY KEY", pages: "text[]", secret: "text" },
      },
    },
  };
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    logPath: test.info().outputPath("deployment.log"),
    seed: async ({ projectDatabase }) => {
      await projectDatabase.query(
        "INSERT INTO notices VALUES (1, ARRAY['First page', 'Second page'], 'secret'), (2, ARRAY['Other notice'], 'hidden')",
      );
    },
  });
  try {
    const state = await deployment.connectStateAs("admin");
    const connection = await state.db.connections!.findOne({ name: config.id });
    await state.sql!(
      "INSERT INTO llm_credentials (provider_id, api_key, user_id) SELECT 'Ollama', 'unused-test-key', id FROM users WHERE username = 'admin'",
    );
    const chat = await state.db.llm_chats!.insert(
      {
        user_id: (await state.db.users!.findOne({ username: "admin" }))!.id,
        connection_id: connection!.id,
        db_data_permissions: {
          mode: "custom",
          tablePermissions: {
            notices: {
              insert: true,
              update: true,
              delete: true,
              select: {
                fields: { id: 1, pages: 1 },
                forcedFilter: { $and: [{ fieldName: "id", value: 1 }] },
              },
            },
          },
        },
      },
      { returning: "*" },
    );
    const toolUseId = "read-page";
    const dbToolNames = [
      "find",
      "count",
      "insert",
      "insertMany",
      "update",
      "delete",
    ] as const;
    await state.db.llm_messages!.insertMany([
      {
        chat_id: chat.id,
        total_tokens: 0,
        message: dbToolNames.map((toolName) => ({
          type: "tool_use" as const,
          id: `${toolUseId}-${toolName}`,
          name: getProstglesMCPFullToolName("db", toolName),
          input: {},
        })),
      },
      {
        chat_id: chat.id,
        total_tokens: 0,
        message: dbToolNames.map((toolName) => ({
          type: "tool_result" as const,
          tool_use_id: `${toolUseId}-${toolName}`,
          tool_name: getProstglesMCPFullToolName("db", toolName),
          content: "Pending",
        })),
      },
    ]);
    const run = (
      args: Record<string, unknown>,
      toolName: (typeof dbToolNames)[number] = "find",
    ) =>
      state.methods!.reRunMCPServerTool!({
        chatId: chat.id,
        serverName: "db",
        toolName,
        reRunToolUseId: `${toolUseId}-${toolName}`,
        args,
      });
    const readPageArgs = {
      tableName: "notices",
      filter: {},
      select: { page_text: { $array_element: ["pages", 2] } },
    };
    const page = await run(readPageArgs);
    expect(page.isError, JSON.stringify(page)).not.toBe(true);
    expect(page.content).toEqual([
      { type: "text", text: JSON.stringify([{ page_text: "Second page" }]) },
    ]);
    const allFields = await run({ tableName: "notices", filter: {} });
    expect(allFields.isError).not.toBe(true);
    expect(allFields.content).toEqual([
      {
        type: "text",
        text: JSON.stringify([{ id: 1, pages: ["First page", "Second page"] }]),
      },
    ]);
    const stringWildcard = await run({
      tableName: "notices",
      filter: {},
      select: "*",
    });
    expect(stringWildcard).toEqual(allFields);
    /* Native selection and sorting forms must retain the forced row filter. */
    for (const select of [["id"], { id: true }, { pages: false }]) {
      for (const orderBy of [
        "id",
        ["id"],
        { id: -1 },
        [{ id: false }],
        { key: "id" },
        { key: "id", asc: -1 },
        { key: "id", asc: null, nulls: null, nullEmpty: true },
        [{ key: "id", asc: true, nulls: "last", nullEmpty: false }],
      ]) {
        const result = await run({ tableName: "notices", select, orderBy });
        expect(result.isError, JSON.stringify(result)).not.toBe(true);
        expect(result.structuredContent).toEqual([{ id: 1 }]);
      }
    }
    const shorthandCount = await run({
      tableName: "notices",
      select: { id: "$count" },
    });
    expect(shorthandCount.isError, JSON.stringify(shorthandCount)).not.toBe(
      true,
    );
    expect(shorthandCount).toEqual(
      await run({ tableName: "notices", select: { id: { $count: ["id"] } } }),
    );
    const groupedParams = {
      tableName: "notices",
      select: ["id"],
      groupBy: true,
      having: { id: 1 },
    };
    const groupedRows = await run(groupedParams);
    expect(groupedRows.isError, JSON.stringify(groupedRows)).not.toBe(true);
    expect(groupedRows.structuredContent).toEqual([{ id: 1 }]);
    const groupedCount = await run(groupedParams, "count");
    expect(groupedCount.isError, JSON.stringify(groupedCount)).not.toBe(true);
    expect(groupedCount.structuredContent).toBe(1);
    const filteredCount = await run(
      { ...groupedParams, having: { id: 2 } },
      "count",
    );
    expect(filteredCount.isError, JSON.stringify(filteredCount)).not.toBe(true);
    expect(filteredCount.structuredContent).toBe(0);
    for (const params of [
      { orderBy: { id: 0 } },
      { groupBy: "true" },
      { select: [1] },
    ]) {
      expect((await run({ tableName: "notices", ...params })).isError).toBe(
        true,
      );
    }
    const hiddenRow = await run({
      tableName: "notices",
      filter: { id: 2 },
      select: { page_text: { $array_element: ["pages", 1] } },
    });
    expect(hiddenRow.isError).not.toBe(true);
    expect(hiddenRow.content).toEqual([{ type: "text", text: "[]" }]);
    const hiddenColumn = await run({
      tableName: "notices",
      filter: {},
      select: { value: { $column: ["secret"] } },
    });
    expect(hiddenColumn.isError).toBe(true);
    await state.db.mcp_servers!.update({ name: "db" }, { enabled: false });
    const disabledServer = await run(readPageArgs);
    expect(disabledServer).toMatchObject({
      isError: true,
      structuredContent: { message: "MCP server db not enabled" },
    });
    await state.db.mcp_servers!.update({ name: "db" }, { enabled: true });
    expect(await run(readPageArgs)).toEqual(page);

    /* Mutation returning forms and explicit conflict targets match the DB API. */
    for (const toolName of ["insert", "insertMany"] as const) {
      const row = { id: 1, pages: [`Changed by ${toolName}`] };
      const result = await run(
        {
          tableName: "notices",
          data: toolName === "insert" ? row : [row],
          onConflict: { action: "DoUpdate", conflictColumns: ["id"] },
          returning: toolName === "insert" ? "*" : ["id", "pages"],
          removeDisallowedFields: true,
        },
        toolName,
      );
      expect(result.isError, JSON.stringify(result)).not.toBe(true);
      expect(result.structuredContent).toEqual(
        toolName === "insert" ? { ...row, secret: "secret" } : [row],
      );
    }
    const updated = await run(
      {
        tableName: "notices",
        filter: { id: 1 },
        data: { pages: ["Updated"] },
        returning: { id: true },
        multi: false,
        removeDisallowedFields: true,
      },
      "update",
    );
    expect(updated.isError, JSON.stringify(updated)).not.toBe(true);
    expect(updated.structuredContent).toEqual({ id: 1 });
    const deleted = await run(
      {
        tableName: "notices",
        filter: { id: 1 },
        returning: ["id"],
      },
      "delete",
    );
    expect(deleted.isError, JSON.stringify(deleted)).not.toBe(true);
    expect(deleted.structuredContent).toEqual([{ id: 1 }]);
  } finally {
    await deployment.dispose();
  }
});

test("parent chat receives the cause and the last three completed calls when an agent fails", async () => {
  const responses: (ToolUse | Error)[] = [];
  const provider = await startMockLLMProvider(responses);
  const configId = "agent-failure-report";
  const modelName = "agent-failure-test-model";
  const agentName = "Test agent";
  const slowCall = makeToolUse("prostgles-ui", "get_tables_metadata", {
    tableNames: ["slow"],
  });
  let deployment: Awaited<ReturnType<typeof createTestDeployment>> | undefined;
  try {
    deployment = await createTestDeployment({
      configId,
      configPath: createConfigTestProject({ id: configId, tableConfig: {} }),
      logPath: test.info().outputPath("deployment.log"),
      seed: async ({ stateDatabase }) => {
        /* Hold one result in a parallel batch past the agent deadline. */
        await stateDatabase.query(`
          CREATE FUNCTION delay_tool_completion() RETURNS trigger LANGUAGE plpgsql AS $$
          BEGIN PERFORM pg_sleep(5); RETURN NEW; END $$;
          CREATE TRIGGER delay_tool_completion BEFORE UPDATE ON mcp_server_tool_calls
          FOR EACH ROW WHEN (NEW.tool_use_id = '${slowCall.id}') EXECUTE FUNCTION delay_tool_completion();
        `);
        await stateDatabase.query(
          "UPDATE llm_providers SET api_url = $1 WHERE id = 'OpenRouter'",
          [provider.apiUrl],
        );
        await stateDatabase.query(
          `INSERT INTO llm_models (provider_id, name, mcp_tool_support, pricing_info)
           VALUES ('OpenRouter', $1, true, '{"input":0,"output":0}')`,
          [modelName],
        );
        await stateDatabase.query(
          `INSERT INTO llm_credentials (provider_id, user_id, api_key)
           SELECT 'OpenRouter', id, 'test-key' FROM users WHERE username = 'admin'`,
        );
      },
    });
    const { db, methods } = await deployment.connectStateAs("admin");
    const admin = await db.users!.findOne({ username: "admin" });
    const connection = await db.connections!.findOne({ name: configId });
    const model = await db.llm_models!.findOne({ name: modelName });
    const failedCalls = Array.from({ length: 5 }, (_, attempt) =>
      makeToolUse("prostgles-ui", "invalid_tool", { attempt }),
    );
    const success = makeToolUse("prostgles-ui", "get_tables_metadata", {
      tableNames: [],
    });
    const mixedBatch = [...failedCalls.slice(0, 3), success, failedCalls[4]!];
    const unexecuted = {
      tool: [makeToolUse("prostgles-ui", "never_executed", {})],
    };
    const noGoal = { content: "Ended without reporting the goal", tool: [] };
    const providerError = new Error("Model temporarily unavailable");
    for (const { steps, cause, completed, timeout, approveChild } of [
      {
        steps: [...failedCalls.map((call) => ({ tool: [call] })), unexecuted],
        cause: "Maximum number (5) of failed consecutive tool requests reached",
        completed: failedCalls,
      },
      {
        steps: [{ tool: mixedBatch }, noGoal],
        cause: noGoal.content,
        completed: mixedBatch,
      },
      { steps: [noGoal], cause: noGoal.content, completed: [] },
      {
        steps: [{ tool: [success] }, providerError],
        cause: providerError.message,
        completed: [success],
        approveChild: true,
      },
      {
        steps: [{ tool: [failedCalls[0]!] }, { ...noGoal, duration: 10000 }],
        cause: "timed out",
        completed: failedCalls.slice(0, 1),
        timeout: 2000,
      },
      {
        steps: [{ tool: [success, slowCall] }],
        cause: "timed out",
        completed: [success],
        timeout: 2000,
      },
      {
        steps: [{ tool: [success] }],
        cause: "timed out",
        completed: [],
        timeout: 2000,
        approveChild: false,
      },
    ]) {
      const chat = await db.llm_chats!.insert(
        { user_id: admin!.id, connection_id: connection!.id, model: model!.id },
        { returning: "*" },
      );
      await db.llm_chats_allowed_mcp_tools!.insert({
        chat_id: chat.id,
        tool_name: "create_agent",
        server_name: "prostgles-ui",
      });
      const createAgent = makeToolUse("prostgles-ui", "create_agent", {
        name: agentName,
        prompt: "Use the specified tools",
        modelName,
        autoApproveAllTools: approveChild === undefined,
        timeout,
        maxIterations: 10,
        tools: { "prostgles-ui": { get_tables_metadata: 1 } },
      } satisfies JSONB.GetType<typeof uiMcpSchema.create_agent.schema>);
      responses.push({ tool: [createAgent] }, ...steps);
      await methods!.askLLM!({
        chatId: chat.id,
        connectionId: connection!.id,
        type: "new-message",
        schema: "",
        userMessage: [{ type: "text", text: "Start the test agent" }],
      });
      const approval = await db.mcp_tool_approval_requests!.findOne({
        chat_id: chat.id,
      });
      const parentCompletion = methods!.approveToolUse!({
        id: approval!.id,
        response: "approve",
        schema: "",
      });
      if (approveChild) {
        await expect
          .poll(() =>
            db.mcp_tool_approval_requests!.count({
              tool_use_id: success.id,
              response: null,
            }),
          )
          .toBe(1);
        const childApproval = await db.mcp_tool_approval_requests!.findOne({
          tool_use_id: success.id,
          response: null,
        });
        await methods!.approveToolUse!({
          id: childApproval!.id,
          response: "approve",
          schema: "",
        });
      }
      await parentCompletion;
      const parentMessages = await db.llm_messages!.find({ chat_id: chat.id });
      const agentRequest = parentMessages
        .flatMap(getLLMMessageToolUse)
        .find(({ id }) => id === createAgent.id);
      expect(agentRequest?.input?.timeout).toBe(
        timeout ?? DEFAULT_AGENT_TIMEOUT_MS,
      );
      const [agentResult] = parentMessages.flatMap(getLLMMessageToolUseResult);
      expect(agentResult?.is_error).toBe(true);
      const reportText = agentResult?.content;
      if (!Array.isArray(reportText) || reportText[0]?.type !== "text")
        throw new Error("Missing agent tool error");
      const child = await db.llm_chats!.findOne({ parent_chat_id: chat.id });
      if (!child) throw new Error("Missing child agent chat");
      if (approveChild === false) {
        const expired = await db.mcp_tool_approval_requests!.findOne({
          chat_id: child.id,
        });
        expect(expired?.response).toBe("timed-out");
        await expect(
          methods!.approveToolUse!({
            id: expired!.id,
            response: "approve",
            schema: "",
          }),
        ).rejects.toMatchObject({ message: "This agent has already stopped" });
        expect(
          await db.mcp_server_tool_calls!.count({ chat_id: child.id }),
        ).toBe(0);
        await expect(
          methods!.askLLM!({
            chatId: child.id,
            connectionId: connection!.id,
            type: "new-message",
            schema: "",
            userMessage: [{ type: "text", text: "Late message" }],
          }),
        ).rejects.toMatchObject({ message: "This agent has already stopped" });
        await methods!.stopAskLLM!({ chatId: child.id });
        expect((await db.llm_chats!.findOne({ id: child.id }))?.status).toEqual(
          child.status,
        );
      }
      if (timeout) {
        expect(child.status).toMatchObject({
          state: "goal-failure",
          error: expect.stringContaining(cause),
        });
      }
      const childResults = (
        await db.llm_messages!.find({ chat_id: child.id })
      ).flatMap(getLLMMessageToolUseResult);
      expect(JSON.parse(reportText[0].text)).toMatchObject({
        chatId: child.id,
        message:
          timeout ?
            `Agent ${agentName} failed: timed out after ${timeout / 1000} seconds.`
          : expect.stringContaining(cause),
        lastToolCalls: completed.slice(-3).map((call) => ({
          id: call.id,
          name: call.function.name,
          input: JSON.parse(call.function.arguments),
          output:
            call.id === success.id ?
              [{ type: "text", text: "{}" }]
            : childResults.find((result) => result.tool_use_id === call.id)!
                .content,
          isError: call.id !== success.id,
        })),
      });
    }
  } finally {
    await deployment?.dispose();
    await provider.close();
  }
});

test("non-admin agents use their granted credential and retain scoped database access without a client request", async () => {
  const findToolName = getProstglesMCPFullToolName("db", "find");
  /* Scalar forms remain valid at execution even when the model sees only arrays and objects. */
  const findArgs = {
    tableName: "notices",
    filter: {},
    orderBy: "id",
  } satisfies JSONB.GetType<typeof dbMcpSchema.find.schema>;
  const responses = [
    { name: findToolName, args: findArgs },
    {
      name: findToolName,
      args: { tableName: "notices", select: { secret: 1 } },
    },
    { name: "agent_goal_reached", args: { done: true } },
  ];
  const providerRequests: {
    authorization: string | undefined;
    body: Promise<unknown>;
  }[] = [];
  const provider = createServer((req, res) => {
    providerRequests.push({
      authorization: req.headers.authorization,
      body: json(req),
    });
    const requestCount = providerRequests.length;
    const next = responses[requestCount - 1];
    res.writeHead(next ? 200 : 500, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify(
        next ?
          {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: `tool-${requestCount}`,
                      type: "function",
                      function: {
                        name: next.name,
                        arguments: JSON.stringify(next.args),
                      },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
            usage: {
              cost: 0.04,
              prompt_tokens: 1,
              completion_tokens: 1,
              total_tokens: 2,
            },
          }
        : { error: "Unexpected LLM request" },
      ),
    );
  });
  await new Promise<void>((resolve) =>
    provider.listen(0, "127.0.0.1", resolve),
  );
  const address = provider.address();
  if (!address || typeof address === "string")
    throw new Error("Missing provider port");
  const config = {
    id: "requestless-agent-test",
    accessControl: [
      {
        userTypes: ["default"],
        allowedMcpTools: [
          { server_name: "db", tool_name: "find", config: null },
        ],
        llm_budget: { amount_usd: 0.12, interval: "2 hours" },
        dbPermissions: {
          type: "Custom",
          customTables: [{ tableName: "notices", select: true }],
        },
      },
    ],
    tableConfig: {
      notices: { columns: { id: "integer PRIMARY KEY", secret: "text" } },
    },
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const runtimePath = resolve(__dirname, "../../../server/dist/server/src");
  appendFileSync(
    join(configPath, "index.js"),
    `
    module.exports.functions = {
      reader: { userFilter: { type: "default" }, functions: {
        runAgent: { run: async (_, { context }) => {
          const { statePrgl } = require(${JSON.stringify(join(runtimePath, "init/startProstgles"))});
          const { connectionManager } = require(${JSON.stringify(join(runtimePath, "index"))});
          const connection = await statePrgl.db.connections.findOne({ name: ${JSON.stringify(config.id)} });
          const { prgl } = connectionManager.getConnectionStartedInstance(connection.id);
          const prostgles = prgl.db.notices.dboBuilder.prostgles;
          const execution = prostgles.getExecution();
          return prostgles.runWithExecution({ ...execution, clientReq: undefined }, () => context.startAgent({
            name: "Requestless agent", prompt: "Read the permitted notice",
            tools: { db: { find: 1 } }, autoApproveAllTools: true, timeout: 15000,
            outputSchema: { done: { type: "boolean" } },
            databaseAccess: { mode: "custom", tablePermissions: {
              notices: { select: { fields: { id: 1 }, forcedFilter: { $and: [{ fieldName: "id", value: 1 }] } } },
            } },
          }));
        } },
      } },
    };
  `,
  );
  let deployment: Awaited<ReturnType<typeof createTestDeployment>> | undefined;
  try {
    deployment = await createTestDeployment({
      configPath,
      configId: config.id,
      users: [
        { key: "admin", type: "admin" },
        { key: "reader", type: "default" },
      ],
      logPath: test.info().outputPath("deployment.log"),
      seed: async ({ projectDatabase, stateDatabase }) => {
        await projectDatabase.query(
          "INSERT INTO notices VALUES (1, 'secret'), (2, 'hidden')",
        );
        await stateDatabase.query(
          "UPDATE llm_providers SET api_url = $1 WHERE id = 'Prostgles'",
          [`http://127.0.0.1:${address.port}/completions`],
        );
        await stateDatabase.query(
          `INSERT INTO llm_credentials (provider_id, api_key, user_id, is_default)
           SELECT 'Prostgles', api_key, id, is_default FROM users
           CROSS JOIN (VALUES ('default-test-key', true), ('reader-test-key', false)) keys(api_key, is_default)
           WHERE username = 'admin'`,
        );
      },
    });
    const project = await deployment.connectProjectAs("reader");
    const state = await deployment.connectStateAs("admin");
    await expect(project.methods!.runAgent!()).rejects.toMatchObject({
      message: expect.stringContaining("No permitted LLM credentials"),
    });
    expect(providerRequests).toHaveLength(0);
    const rule = await state.db.access_control!.findOne({
      $existsJoined: { access_control_user_types: { user_type: "default" } },
    });
    const credential = await state.db.llm_credentials!.findOne({
      provider_id: "Prostgles",
      is_default: false,
    });
    if (!rule || !credential) {
      throw new Error("Missing agent grant fixtures");
    }
    await state.db.access_control_llm_credentials!.insert({
      access_control_id: rule.id,
      credential_id: credential.id,
    });
    expect(await project.methods!.runAgent!()).toEqual({ done: true });
    expect(providerRequests).toHaveLength(3);
    const findParameters = expect.objectContaining({
      properties: expect.objectContaining({
        select: expect.objectContaining({
          oneOf: [
            { type: "array", items: { type: "string" } },
            { type: "object", additionalProperties: {} },
          ],
        }),
        orderBy: { oneOf: expect.not.arrayContaining([{ type: "string" }]) },
      }),
    });
    for (const request of providerRequests) {
      expect(request.authorization).toBe("Bearer reader-test-key");
      expect(await request.body).toMatchObject({
        tools: expect.arrayContaining([
          {
            type: "function",
            function: expect.objectContaining({
              name: findToolName,
              parameters: findParameters,
            }),
          },
        ]),
        messages: expect.arrayContaining([
          {
            role: "system",
            content: [
              {
                type: "text",
                text: expect.stringContaining("Read the permitted notice"),
              },
            ],
          },
          {
            role: "user",
            content: [{ type: "text", text: "continue" }],
          },
        ]),
      });
    }
    const readerState = await deployment.connectStateAs("reader");
    const calls = await readerState.db.mcp_server_tool_calls!.find(
      {},
      { orderBy: { called_at: 1 } },
    );
    expect(calls).toHaveLength(2);
    const messages = await readerState.db.llm_messages!.find({
      chat_id: calls[0]!.chat_id!,
    });
    expect(messages.flatMap(getLLMMessageToolUse)).toContainEqual({
      type: "tool_use",
      id: calls[0]!.tool_use_id,
      name: findToolName,
      input: findArgs,
    });
    expect(calls[0]).toMatchObject({
      input: findArgs,
      output: { content: [{ type: "text", text: '[{"id":1}]' }] },
    });
    expect(await providerRequests[1]!.body).toMatchObject({
      messages: expect.arrayContaining([
        expect.objectContaining({
          role: "tool",
          tool_call_id: calls[0]!.tool_use_id,
          content: `recordHref: #${calls[0]!.tool_use_id}\n[{"id":1}]`,
        }),
      ]),
    });
    expect(calls[1]!.output).toMatchObject({ isError: true });
    expect(await providerRequests[2]!.body).toMatchObject({
      messages: expect.arrayContaining([
        expect.objectContaining({
          tool_call_id: calls[1]!.tool_use_id,
          content: expect.not.stringContaining(`#${calls[1]!.tool_use_id}`),
        }),
      ]),
    });
    await expect(project.methods!.runAgent!()).rejects.toMatchObject({
      message: expect.stringContaining("LLM budget reached"),
    });
    expect(providerRequests).toHaveLength(3);
  } finally {
    await deployment?.dispose();
    await new Promise<void>((resolve, reject) =>
      provider.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
