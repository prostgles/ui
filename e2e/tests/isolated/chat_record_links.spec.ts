import { dbReadTools } from "../../../common/mcp/db.mcp.schema";
import { getProstglesMCPFullToolName } from "../../../common/mcpUtils";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { expect, test } from "./fixtures";

test("Chat find tools and references show live records with the saved JSON available", async ({
  page,
}) => {
  const configId = "chat-record-links-e2e";
  const site = "King's & Queen's";
  type ReadTool = (typeof dbReadTools)[number];
  const toolUseIds = {
    find: "call_abc123",
    count: "call_def456",
  } satisfies Record<ReadTool, string>;
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      connection: {
        table_options: {
          projects: {
            label: "Projects",
            card: { headerColumn: "site", summaryFields: ["capacity"] },
          },
        },
      },
      tableConfig: {
        projects: {
          columns: {
            id: "integer PRIMARY KEY",
            site: "text",
            capacity: "int",
          },
        },
      },
    }),
    logPath: test.info().outputPath("chat-record-links.log"),
    seed: async ({ stateDatabase, projectDatabase }) => {
      await projectDatabase.query(
        "INSERT INTO projects (id, site, capacity) VALUES (1, $1, 140)",
        [site],
      );
      await stateDatabase.query(`
        INSERT INTO llm_credentials (provider_id, user_id, api_key)
        SELECT 'OpenRouter', id, 'test-key' FROM users WHERE username = 'admin'
      `);
    },
  });
  try {
    const state = await deployment.connectStateAs("admin");
    const connection = await state.db.connections!.findOne({ name: configId });
    const user = await state.db.users!.findOne({ username: "admin" });
    const model = await state.db.llm_models!.findOne({
      provider_id: "OpenRouter",
    });
    const prompt = await state.db.llm_prompts!.findOne({ name: "Empty" });
    const chat = await state.db.llm_chats!.insert(
      {
        name: "Record previews",
        user_id: user!.id,
        connection_id: connection!.id,
        model: model!.id,
        llm_prompt_id: prompt!.id,
        db_data_permissions: {
          mode: "custom",
          tablePermissions: {
            projects: {
              select: {
                fields: { id: 1, site: 1, capacity: 1 },
                forcedFilter: {
                  $or: [
                    { fieldName: "capacity", type: "$lte", value: 120 },
                    { fieldName: "capacity", value: 140 },
                  ],
                },
              },
            },
          },
        },
      },
      { returning: "*" },
    );
    const [, resultMessage] = await state.db.llm_messages!.insertMany(
      [
        {
          chat_id: chat.id,
          created: "2020-01-02",
          total_tokens: 0,
          message: dbReadTools.map((name) => ({
            type: "tool_use" as const,
            name: getProstglesMCPFullToolName("db", name),
            id: toolUseIds[name],
            input: {},
          })),
        },
        {
          chat_id: chat.id,
          total_tokens: 0,
          message: dbReadTools.map((name) => ({
            type: "tool_result" as const,
            tool_name: getProstglesMCPFullToolName("db", name),
            tool_use_id: toolUseIds[name],
            content: "Pending",
          })),
        },
      ],
      { returning: "*" },
    );
    const readProjects = (
      toolName: ReadTool,
      params: Record<string, unknown>,
    ) =>
      state.methods!.reRunMCPServerTool!({
        chatId: chat.id,
        serverName: "db",
        toolName,
        reRunToolUseId: toolUseIds[toolName],
        args: { tableName: "projects", ...params },
      });
    const readWithReference = async (
      name: ReadTool,
      params: Record<string, unknown>,
    ) => {
      const result = await readProjects(name, params);
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      const call = await state.db.mcp_server_tool_calls!.findOne(
        {
          chat_id: chat.id,
          mcp_full_tool_name: getProstglesMCPFullToolName("db", name),
        },
        { orderBy: { id: -1 } },
      );
      expect(call?.output).toEqual(result);
      expect(call?.tool_use_id).toBe(toolUseIds[name]);
      const saved = await state.db.llm_messages!.findOne({
        id: resultMessage!.id,
      });
      expect(saved!.message).toContainEqual(
        expect.objectContaining({
          tool_use_id: toolUseIds[name],
          content: result.content,
        }),
      );
      return `#${toolUseIds[name]}`;
    };
    const invalid = await readProjects("find", {
      filter: { unknown_column: 1 },
    });
    expect(invalid.isError).toBe(true);
    await state.db.llm_messages!.insert({
      chat_id: chat.id,
      total_tokens: 0,
      message: [{ type: "text", text: `[Failed](#${toolUseIds.find})` }],
    });
    const projectHref = await readWithReference("find", {
      select: { id: 1, megawatts: { $column: ["capacity"] } },
      filter: { megawatts: 140 },
    });
    const emptyCountHref = await readWithReference("count", {
      filter: { capacity: -1 },
    });
    const message = await state.db.llm_messages!.insert(
      {
        chat_id: chat.id,
        llm_model_id: model!.id,
        total_tokens: 0,
        message: [
          {
            type: "text",
            text: [
              `[Project capacity](${projectHref})`,
              `<a href="${emptyCountHref}">Empty set</a>`,
              "[Missing](#missing-tool-call)",
              "[Unregistered](#custom_href_id)",
              "[Documentation](https://prostgles.com/docs)",
              'See <a href="#record" data-table-name="projects" data-column-name="id" data-column-value="1">the old project</a> and <a href="#records" data-filter="invalid">its old matches</a> for context.',
            ].join(" · "),
          },
        ],
      },
      { returning: "*" },
    );
    await state.sql!("UPDATE llm_messages SET user_id = NULL WHERE id = $1", [
      message.id,
    ]);
    await state.db.llm_messages!.insert({
      chat_id: chat.id,
      created: "2020-01-01",
      total_tokens: 0,
      message: [{ type: "text", text: `[Too early](${projectHref})` }],
    });
    const project = await deployment.connectProjectAs("admin");
    await project.sql!("UPDATE projects SET capacity = 150");

    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    await page.getByTestId("AskLLM").click();
    const messages = page.getByTestId("Chat.messageList");
    await expect(messages).toContainText(
      "See the old project and its old matches for context.",
    );
    for (const label of [
      "Too early",
      "Failed",
      "Empty set",
      "Missing",
      "Unregistered",
      "the old project",
      "its old matches",
    ]) {
      await expect(messages).toContainText(label);
      await expect(messages.getByRole("link", { name: label })).toHaveCount(0);
    }
    await expect(
      messages.getByRole("link", { name: "Documentation" }),
    ).toHaveAttribute("href", "https://prostgles.com/docs");
    await messages.getByTestId("ToolUseMessage.toggleGroup").click();
    const findButton = messages
      .getByTestId("ToolUseMessage.toggle")
      .filter({ hasText: getProstglesMCPFullToolName("db", "find") });
    await findButton.click();
    const inlineList = messages.getByTestId("SmartCardList");
    await expect(inlineList).toContainText("Projects · Live data");
    await expect(inlineList.getByText("150", { exact: true })).toBeVisible();
    await findButton.click();

    /* The reference still targets the first call after a rerun returns no rows. */
    await readWithReference("find", { filter: {} });
    await messages.getByRole("link", { name: "Project capacity" }).click();
    const details = page.getByTestId("ToolCall");
    const header = details.getByTestId("Popup.header");
    await expect(header.getByRole("heading")).toHaveText(
      "Projects · Live data",
    );
    await expect(header.getByLabel("Record count")).toHaveText("1");
    const returnedRow = details
      .getByTestId("SmartCardList")
      .locator(".SmartCard");
    await expect(returnedRow).toHaveCount(1);
    await expect(returnedRow.getByText("150", { exact: true })).toBeVisible();
    await project.sql!("UPDATE projects SET capacity = 160");
    await expect(returnedRow.getByText("160", { exact: true })).toBeVisible();
    await returnedRow.getByRole("button", { name: site }).click();
    await expect(page.locator(".DetailedCardPopup")).toContainText(site);
    await page.keyboard.press("Escape");
    await header.getByRole("button", { name: "JSON input/output" }).click();
    await expect(header).toContainText("db find tool call details");
    const snapshot = details.getByTestId("MarkdownMonacoCode").last();
    await expect(snapshot).toContainText("megawatts");
    await expect(snapshot).toContainText("140");
    await expect(snapshot).not.toContainText(site);
    await details.getByTestId("Popup.close").click();

    await state.db.llm_messages!.insert({
      chat_id: chat.id,
      total_tokens: 0,
      message: [{ type: "text", text: `[Reused reference](${projectHref})` }],
    });
    await page.reload();
    await page.getByTestId("AskLLM").click();
    await expect(
      messages.getByRole("link", { name: "Reused reference" }),
    ).toHaveAttribute("href", projectHref);
    await messages.getByRole("link", { name: "Reused reference" }).click();
    await expect(details.getByText("No records")).toBeVisible();
    await details.getByTestId("Popup.close").click();
    const otherChat = await state.db.llm_chats!.insert(
      {
        user_id: user!.id,
        connection_id: connection!.id,
        model: model!.id,
        db_data_permissions: chat.db_data_permissions,
      },
      { returning: "*" },
    );
    await state.db.llm_messages!.insert({
      chat_id: otherChat.id,
      total_tokens: 0,
      message: [{ type: "text", text: `[Other chat](${projectHref})` }],
    });
    await expect(messages).toContainText("Other chat");
    await expect(
      messages.getByRole("link", { name: "Other chat" }),
    ).toHaveCount(0);
  } finally {
    await deployment.dispose();
  }
});
