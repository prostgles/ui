import { createServer } from "node:http";
import { isObject, type JSONB } from "prostgles-types";
import type { dbMcpSchema } from "../../../common/mcp/db.mcp.schema";
import type { uiMcpSchema } from "../../../common/mcp/ui.mcp.schema";
import { getProstglesMCPFullToolName } from "../../../common/mcpUtils";
import { recordHrefKey } from "../../../common/recordLinks";
import type { AnthropicChatCompletionResponse } from "../../../server/dist/server/src/serverFunctions/askLLM/LLMResponseTypes";
import {
  createTestDeployment,
  type TestDeployment,
} from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { expect, test } from "./fixtures";
import { makeToolUse, type ToolUse } from "../testAskLLM/utils";

type CompactionInput = JSONB.GetType<typeof uiMcpSchema.compact_context.schema>;

test("Question tool batches preserve answers through context compaction", async ({
  page,
}) => {
  const requests: ProviderRequest[] = [];
  let responses: ToolUse[] = [];
  const anthropicResponses: AnthropicChatCompletionResponse["content"][] = [];
  const anthropicPath = "/v1/messages";
  const provider = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      const data: unknown = JSON.parse(body);
      if (!isProviderRequest(data)) {
        throw new Error("Expected a chat request with messages and tools");
      }
      requests.push(data);
      response.writeHead(200, { "content-type": "application/json" });
      if (request.url === anthropicPath) {
        response.end(
          JSON.stringify({
            content: anthropicResponses.shift() ?? [
              { type: "text", text: "Batch completed" },
            ],
            usage: {
              input_tokens: 0,
              output_tokens: 0,
              cache_creation_input_tokens: 0,
              cache_read_input_tokens: 0,
            },
          } satisfies Pick<
            AnthropicChatCompletionResponse,
            "content" | "usage"
          >),
        );
        return;
      }
      const nextResponse = responses.shift();
      response.end(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  nextResponse ? nextResponse.content : "Batch completed",
                tool_calls: nextResponse?.tool,
              },
            },
          ],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) =>
    provider.listen(0, "127.0.0.1", resolve),
  );
  let deployment: TestDeployment | undefined;
  try {
    const address = provider.address();
    if (!address || typeof address === "string")
      throw new Error("No provider port");
    const configId = "question-batches-e2e";
    deployment = await createTestDeployment({
      configId,
      configPath: createConfigTestProject({
        id: configId,
        tableConfig: { notices: { columns: { id: "integer PRIMARY KEY" } } },
      }),
      logPath: test.info().outputPath("question-batches-server.log"),
      seed: async ({ stateDatabase }) => {
        for (const [providerId, path] of [
          ["OpenRouter", "/chat/completions"],
          ["Anthropic", anthropicPath],
        ] as const) {
          await stateDatabase.query(
            "UPDATE llm_providers SET api_url = $1 WHERE id = $2",
            [`http://127.0.0.1:${address.port}${path}`, providerId],
          );
          await stateDatabase.query(
            `INSERT INTO llm_models (name, provider_id, context_length, pricing_info)
             VALUES ('question-batches-test', $1, 1000000, '{"input":0,"output":0}')`,
            [providerId],
          );
          await stateDatabase.query(
            `INSERT INTO llm_credentials (provider_id, user_id, api_key)
             SELECT $1, id, 'test-key' FROM users WHERE username = 'admin'`,
            [providerId],
          );
        }
      },
    });
    const { db, sql, methods } = await deployment.connectStateAs("admin");
    await methods!.reloadMcpServerTools!({ serverName: "db" });
    const user = await db.users!.findOne({ username: "admin" });
    const connection = await db.connections!.findOne({ name: configId });
    const model = await db.llm_models!.findOne({
      name: "question-batches-test",
      provider_id: "OpenRouter",
    });
    const prompt = await db.llm_prompts!.findOne({ name: "Chat" });
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    const readNotices = {
      tableName: "notices",
    } satisfies JSONB.GetType<typeof dbMcpSchema.count.schema>;
    const sendMessage = async (text: string) => {
      await page.getByTestId("Chat.textarea").fill(text);
      await page.getByTestId("Chat.send").click();
    };

    for (const scenario of [
      "approval-retry",
      "question-retry",
      "approval-before-answers",
      "approval-after-answers",
      "approval-concurrent",
      "concurrent-answers",
      "previous-message",
      "previous-user-message",
      "failed-compaction",
      "denied-compaction",
      "interrupted-compaction",
    ] as const) {
      await test.step(scenario, async () => {
        requests.length = 0;
        const needsToolApproval = scenario.startsWith("approval-");
        const retryCompaction = scenario.endsWith("-retry");
        const approveAfterAnswers =
          scenario === "approval-after-answers" ||
          scenario === "approval-retry";
        const questionCount =
          (
            scenario === "approval-before-answers" ||
            scenario === "concurrent-answers" ||
            scenario === "interrupted-compaction"
          ) ?
            2
          : 1;
        const questions = Array.from({ length: questionCount }, (_, index) =>
          makeToolUse("prostgles-ui", "ask_user_questions", {
            questions: [
              {
                type: "choice",
                question: index ? "How often?" : "Which colour?",
                suggestedAnswers:
                  index ? ["Weekly", "Monthly"] : ["Blue", "Red"],
              },
            ],
          }),
        );
        const compaction = makeToolUse("prostgles-ui", "compact_context", {
          type:
            scenario.startsWith("previous-") ? "previous-message" : (
              "conversation"
            ),
          summary:
            scenario === "failed-compaction" ? 123 : "Earlier context summary",
        });
        const countNotices = makeToolUse("db", "count", readNotices);
        const batch =
          approveAfterAnswers ?
            [compaction, ...questions, countNotices]
          : [...questions, compaction, countNotices];
        const previousFind = makeToolUse("db", "find", readNotices);
        const previousCount = makeToolUse("db", "count", readNotices);
        responses = [{ tool: batch, content: "Please answer these questions" }];
        const firstSummary = "Keep the original requirements and constraints";
        if (retryCompaction) {
          const firstCompaction = makeCompaction({
            type: "conversation",
            summary: firstSummary,
          });
          responses.unshift({ tool: [firstCompaction] });
        } else if (scenario === "previous-message") {
          responses.unshift({ tool: [previousFind, previousCount] });
        }
        const requestCountBeforeAnswers = responses.length;
        const chat = await db.llm_chats!.insert(
          {
            name: scenario,
            user_id: user!.id,
            connection_id: connection!.id,
            model: model!.id,
            llm_prompt_id: prompt!.id,
            db_data_permissions: {
              mode: "custom",
              tablePermissions: { notices: { select: true } },
              auto_approve: !needsToolApproval,
            },
          },
          { returning: "*" },
        );
        const earlierUserText = [
          "Keep the original requirements",
          "And constraints",
        ];
        await db.llm_messages!.insert({
          chat_id: chat.id,
          user_id: user!.id,
          total_tokens: 0,
          message: earlierUserText.map((text) => ({ type: "text", text })),
        });
        await sql!(
          `INSERT INTO llm_messages (chat_id, user_id, message, total_tokens)
           VALUES ($1, NULL, $2, 0)`,
          [
            chat.id,
            JSON.stringify([
              { type: "text", text: "Earlier assistant response" },
            ]),
          ],
        );
        await sql!(
          `INSERT INTO llm_chats_allowed_mcp_tools (chat_id, server_name, tool_name, auto_approve)
           VALUES ($1, 'prostgles-ui', 'ask_user_questions', true),
                  ($1, 'prostgles-ui', 'compact_context', $2)
           ON CONFLICT (chat_id, server_name, tool_name)
           DO UPDATE SET auto_approve = EXCLUDED.auto_approve`,
          [chat.id, scenario !== "denied-compaction"],
        );
        await page.goto(deployment!.dashboardUrl);
        await page.getByTestId("AskLLM").click();
        await sendMessage("Original request that must survive compaction");
        await expect(page.getByTestId("AskUserQuestions.confirm")).toHaveCount(
          questionCount,
        );
        await expect(page.getByTestId("Chat.textarea")).toBeEnabled();
        expect(requests).toHaveLength(requestCountBeforeAnswers);
        if (retryCompaction) {
          expect(getToolNames(requests.at(-1)!)).not.toContain(
            compaction.function.name,
          );
        }

        const respondToApproval = async (response: "approve" | "deny") => {
          const approvals = await db.mcp_tool_approval_requests!.find({
            chat_id: chat.id,
          });
          expect(approvals).toHaveLength(1);
          await methods!.approveToolUse!({
            id: approvals[0]!.id,
            response,
            schema: "",
          });
        };
        if (scenario === "approval-before-answers")
          await respondToApproval("approve");
        if (scenario === "denied-compaction") await respondToApproval("deny");
        if (approveAfterAnswers) {
          const approvalDialog = page
            .getByRole("dialog")
            .filter({ has: page.getByTestId("AskLLMToolApprover.AllowOnce") });
          await expect(
            approvalDialog.getByText("Server-reported hints"),
          ).toBeVisible();
          await expect(
            approvalDialog.getByText("Read-only", { exact: true }),
          ).toBeVisible();
          await approvalDialog.getByTestId("Popup.close").click();
        }
        expect(requests).toHaveLength(requestCountBeforeAnswers);

        if (
          scenario === "concurrent-answers" ||
          scenario === "approval-concurrent"
        ) {
          await Promise.all([
            ...questions.map((question, index) =>
              methods!.askLLM!({
                chatId: chat.id,
                connectionId: connection!.id,
                schema: "",
                type: "tool-use-result",
                userMessage: [
                  {
                    type: "tool_result",
                    tool_use_id: question.id,
                    tool_name: question.function.name,
                    content: [
                      {
                        type: "text",
                        text: JSON.stringify([
                          {
                            question: index ? "How often?" : "Which colour?",
                            answers: [index ? "Weekly" : "Blue"],
                          },
                        ]),
                      },
                    ],
                  },
                ],
              }),
            ),
            ...(scenario === "approval-concurrent" ?
              [respondToApproval("approve")]
            : []),
          ]);
        }
        for (let index = 0; index < questionCount; index++) {
          if (
            scenario === "concurrent-answers" ||
            scenario === "approval-concurrent"
          )
            break;
          if (index && scenario === "interrupted-compaction") break;
          const question = page.getByTestId("AskUserQuestions").nth(index);
          await question
            .getByRole("button", {
              name: index ? "Weekly" : "Blue",
              exact: true,
            })
            .click();
          await question.getByTestId("AskUserQuestions.confirm").click();
          await expect(
            question.getByTestId("AskUserQuestions.confirm"),
          ).toHaveCount(0);
          if (index < questionCount - 1 || approveAfterAnswers) {
            expect(requests).toHaveLength(requestCountBeforeAnswers);
          }
        }
        if (approveAfterAnswers) {
          await respondToApproval("approve");
        }
        if (
          scenario === "denied-compaction" ||
          scenario === "interrupted-compaction"
        ) {
          expect(requests).toHaveLength(requestCountBeforeAnswers);
          await sendMessage("Continue without compaction");
        }
        await expect(page.getByTestId("Chat.messageList")).toContainText(
          "Batch completed",
        );
        await expect
          .poll(() => requests.length)
          .toBe(requestCountBeforeAnswers + 1);

        const lastRequest = requests.at(-1)!;
        expect(getToolNames(lastRequest)).toContain(compaction.function.name);
        const requestedToolIds = lastRequest.messages.flatMap(
          (message) => message.tool_calls?.map(({ id }) => id) ?? [],
        );
        const returnedToolIds = lastRequest.messages.flatMap((message) =>
          message.role === "tool" ? [message.tool_call_id] : [],
        );
        expect(returnedToolIds.sort()).toEqual(requestedToolIds.sort());
        expect(new Set(returnedToolIds).size).toBe(returnedToolIds.length);
        const sentContext = JSON.stringify(lastRequest.messages);
        const sentUserText = JSON.stringify(
          lastRequest.messages.filter((message) => message.role === "user"),
        );
        expect(sentUserText).toContain(
          "Original request that must survive compaction",
        );
        for (const [index, question] of questions.entries()) {
          if (index && scenario === "interrupted-compaction") break;
          expect(
            lastRequest.messages.find(
              (message) => message.tool_call_id === question.id,
            )?.content,
          ).toContain(
            JSON.stringify({
              question: index ? "How often?" : "Which colour?",
              answers: [index ? "Weekly" : "Blue"],
            }),
          );
        }
        const compactionSucceeded =
          (needsToolApproval && !retryCompaction) ||
          scenario.startsWith("previous-") ||
          scenario === "concurrent-answers";
        for (const text of earlierUserText) {
          expect(sentUserText.includes(text)).toBe(
            !retryCompaction &&
              (!compactionSucceeded || scenario.startsWith("previous-")),
          );
        }
        expect(requestedToolIds.includes(compaction.id)).toBe(
          !compactionSucceeded,
        );
        if (compactionSucceeded) {
          expect(sentContext.split("Earlier context summary")).toHaveLength(
            scenario === "previous-user-message" ? 1 : 2,
          );
          if (scenario === "previous-message") {
            const getToolContent = (request: ProviderRequest, id: string) =>
              request.messages.find((message) => message.tool_call_id === id)
                ?.content;
            const beforeCompaction = requests[1]!;
            expect(getToolContent(beforeCompaction, previousFind.id)).toContain(
              `${recordHrefKey}: #${previousFind.id}`,
            );
            expect(getToolContent(beforeCompaction, previousCount.id)).toBe(
              "0",
            );
            expect(getToolContent(lastRequest, previousFind.id)).toBe(
              "This message has been compacted to reduce context length. Summary: Earlier context summary",
            );
            expect(getToolContent(lastRequest, previousCount.id)).toBe(
              "Compacted.",
            );
          } else if (scenario !== "previous-user-message") {
            expect(sentContext).not.toContain("Earlier assistant response");
          }
        } else if (retryCompaction) {
          expect(sentContext).toContain(firstSummary);
          expect(
            lastRequest.messages.find(
              (message) => message.tool_call_id === compaction.id,
            )?.is_error,
          ).toBe(true);
        } else {
          expect(sentContext).not.toContain(
            "Previous messages have been compacted",
          );
        }

        const storedMessages = await db.llm_messages!.find(
          { chat_id: chat.id },
          { orderBy: { created: 1 } },
        );
        const batchIndex = storedMessages.findIndex(({ message }) =>
          message.some(
            (item) => item.type === "tool_use" && item.id === compaction.id,
          ),
        );
        const storedResults = storedMessages[batchIndex + 1]!.message;
        expect(
          storedResults
            .map((item) => item.type === "tool_result" && item.tool_use_id)
            .sort(),
        ).toEqual(batch.map(({ id }) => id).sort());
        expect(
          storedResults.find(
            (item) =>
              item.type === "tool_result" && item.tool_use_id === compaction.id,
          ),
        ).toMatchObject({ is_error: !compactionSucceeded });
        expect(
          await db.mcp_tool_approval_requests!.count({ chat_id: chat.id }),
        ).toBe(needsToolApproval || scenario === "denied-compaction" ? 1 : 0);
        expect(
          await db.mcp_server_tool_calls!.count({
            chat_id: chat.id,
            mcp_server_name: "db",
          }),
        ).toBe(
          scenario === "interrupted-compaction" ? 0
          : scenario === "previous-message" ? 3
          : 1,
        );
      });
    }

    await test.step("standalone compaction stays unavailable until fresh tool output", async () => {
      const find = makeToolUse("db", "find", readNotices);
      const count = makeToolUse("db", "count", readNotices);
      const input = {
        type: "previous-message",
        summary: "No notices found",
      } satisfies CompactionInput;
      const compaction = makeCompaction(input);
      /* A rejected retry may reuse the successful call's provider ID. */
      const repeat = {
        ...makeCompaction({
          type: "conversation",
          summary: "Rejected summary",
        }),
        id: compaction.id,
      };
      requests.length = 0;
      responses = [find, compaction, repeat, count].map((call) => ({
        tool: [call],
      }));
      await sendMessage("Find notices, compact the result, then count notices");
      await expect.poll(() => requests.length).toBe(5);
      const [, before, after, afterRepeat, resumed] =
        requests.map(getToolNames);
      expect(before).toContain(compaction.function.name);
      expect(after).not.toContain(compaction.function.name);
      expect(after).toContain(count.function.name);
      expect(afterRepeat).not.toContain(compaction.function.name);
      for (const request of requests.slice(2, 4)) {
        expect(
          request.messages.find((message) => message.tool_call_id === find.id)
            ?.content,
        ).toContain(input.summary);
      }
      expect(
        requests[3]?.messages.find(
          (message) => message.tool_call_id === repeat.id,
        )?.is_error,
      ).toBe(true);
      expect(resumed).toContain(compaction.function.name);
      await expect(page.getByTestId("Chat.textarea")).toBeEnabled();
    });

    const chat = await db.llm_chats!.findOne(
      { connection_id: connection!.id },
      { orderBy: { created: -1 } },
    );
    if (!chat) {
      throw new Error("Question batch chat not found");
    }
    await test.step("questions resume the LLM when combined with an actionable tool", async () => {
      await sql!(
        `INSERT INTO llm_chats_allowed_mcp_tools (chat_id, server_name, tool_name, auto_approve)
         VALUES ($1, 'prostgles-ui', 'create_dashboards', true)`,
        [chat.id],
      );
      const question = makeToolUse("prostgles-ui", "ask_user_questions", {
        questions: [
          { type: "choice", question: "Continue?", suggestedAnswers: ["Yes"] },
        ],
      });
      const dashboards = makeToolUse("prostgles-ui", "create_dashboards", {
        prostglesWorkspaces: [],
      });
      requests.length = 0;
      responses = [{ tool: [question, dashboards] }];
      await sendMessage("Ask before suggesting dashboards");
      const questionForm = page
        .getByTestId("AskUserQuestions")
        .filter({ hasText: "Continue?" });
      await questionForm
        .getByRole("button", { name: "Yes", exact: true })
        .click();
      await questionForm.getByTestId("AskUserQuestions.confirm").click();
      await expect.poll(() => requests.length).toBe(2);
      expect(
        requests[1]!.messages.find(
          (message) => message.tool_call_id === question.id,
        )?.content,
      ).toContain("Yes");
      expect(
        requests[1]!.messages.find(
          (message) => message.tool_call_id === dashboards.id,
        ),
      ).toBeDefined();
      await expect(page.getByTestId("Chat.textarea")).toBeEnabled();
    });

    await test.step("Anthropic receives a final user turn after standalone compaction", async () => {
      const anthropicModel = await db.llm_models!.findOne({
        name: "question-batches-test",
        provider_id: "Anthropic",
      });
      if (!anthropicModel) {
        throw new Error("Anthropic test model not found");
      }
      await db.llm_chats!.update({ id: chat.id }, { model: anthropicModel.id });
      for (const type of ["previous-message", "conversation"] as const) {
        requests.length = 0;
        const summary = "No notices found";
        const commentary = "I will count next.";
        const compactionName = getProstglesMCPFullToolName(
          "prostgles-ui",
          "compact_context",
        );
        anthropicResponses.push([
          ...(type === "previous-message" ?
            [{ type: "text" as const, text: commentary }]
          : []),
          {
            type: "tool_use",
            id: `compact-${type}`,
            name: compactionName,
            input: { type, summary } satisfies CompactionInput,
          },
        ]);
        await methods!.askLLM!({
          chatId: chat.id,
          connectionId: connection!.id,
          schema: "",
          type: "new-message",
          userMessage: [{ type: "text", text: "Compact and continue" }],
        });
        expect(requests).toHaveLength(2);
        const continuation = requests[1]!;
        expect(getToolNames(continuation)).not.toContain(compactionName);
        const { messages } = continuation;
        expect(messages.at(-1)?.role).toBe("user");
        expect(JSON.stringify(messages.at(-2)?.content)).toContain(
          type === "conversation" ? summary : commentary,
        );
      }
    });
  } finally {
    await deployment?.dispose();
    await new Promise<void>((resolve, reject) =>
      provider.close((error) => {
        if (error) reject(error);
        else resolve();
      }),
    );
  }
});

type ProviderRequest = {
  tools: ({ function: { name: string } } | { name: string })[];
  messages: {
    role: string;
    content: unknown;
    tool_calls?: ToolUse["tool"];
    tool_call_id?: string;
    is_error?: boolean;
  }[];
};

const isProviderRequest = (data: unknown): data is ProviderRequest =>
  isObject(data) &&
  Array.isArray(data.messages) &&
  data.messages.every(
    (message: unknown) => isObject(message) && typeof message.role === "string",
  ) &&
  Array.isArray(data.tools) &&
  data.tools.every(
    (tool: unknown) =>
      isObject(tool) &&
      (typeof tool.name === "string" ||
        (isObject(tool.function) && typeof tool.function.name === "string")),
  );

const getToolNames = (request: ProviderRequest) =>
  request.tools.map((tool) =>
    "function" in tool ? tool.function.name : tool.name,
  );

const makeCompaction = (input: CompactionInput) =>
  makeToolUse("prostgles-ui", "compact_context", input);
