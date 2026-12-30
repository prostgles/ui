import { expect, test } from "../utils/fixtures";
import { getTimeout, monacoType, openTable } from "../utils/utils";
import {
  createActionColumn,
  createJobDefiner,
  createWorkflowJobDefiner,
  createJobControlFunctionDefiner,
  type ProstglesContext,
  type SchemaConfig,
  type WorkflowRegistry,
} from "../../../server/dist/server/src/schemaConfig";
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { join, resolve } from "node:path";
import ts from "../../../server/node_modules/typescript";
import { isObject } from "prostgles-types";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import {
  createConfigTestProject,
  redirectConfigTestFetch,
  writeTestWorkflow,
} from "../utils/createConfigTestProject";
import { getProstglesMCPFullToolName } from "../../../common/mcpUtils";
import { recordHrefKey } from "../../../common/recordLinks";

test("MCP proxy starts lazily without retaining the initiating execution", async () => {
  const configPath = createConfigTestProject({
    id: "workflow-proxy-context-test",
  });
  const proxyPath = resolve(
    __dirname,
    "../../../server/dist/server/src/McpHub/DockerSandbox/dockerMCPServerProxy",
  );
  appendFileSync(
    join(configPath, "index.js"),
    `
    const { AsyncLocalStorage } = require("node:async_hooks");
    const { randomUUID } = require("node:crypto");
    const { getOrCreateDockerMCPServerProxy, getDockerMCPServerProxy } = require(${JSON.stringify(join(proxyPath, "dockerMCPServerProxy"))});
    const { dockerContainerAuthRegistry } = require(${JSON.stringify(join(proxyPath, "dockerContainerAuthRegistry"))});
    const executionStorage = new AsyncLocalStorage();
    module.exports.functions = {
      admin: { userFilter: { type: "admin" }, functions: {
        inspectProxy: {
          inputSchema: { execution: "string" },
          run: ({ execution }, { user }) => executionStorage.run(execution, async () => {
            const wasStarted = !!getDockerMCPServerProxy();
            const proxy = await getOrCreateDockerMCPServerProxy();
            const secret = randomUUID();
            const requestExecution = await dockerContainerAuthRegistry.runContainerWithAuth({
              user, secret, sid_token: "test", timestamp: new Date(), jobRunId: undefined, mcpToolsScope: undefined,
              requestHandlers: {
                "/execution": { method: "GET", handler: (_context, _request, response) => response.json({ execution: executionStorage.getStore() ?? null }) },
              },
            }, async () => {
              const response = await fetch(proxy.getBaseUrl("bridge") + "/mcp-proxy/" + secret + "/execution");
              if (!response.ok) throw new Error(await response.text());
              return (await response.json()).execution;
            });
            return { wasStarted, requestExecution, callerExecution: executionStorage.getStore() };
          }),
        },
      } },
    };
  `,
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: "workflow-proxy-context-test",
    logPath: test.info().outputPath("proxy-context.log"),
  });
  try {
    const project = await deployment.connectProjectAs("admin");
    expect(
      await project.methods!.inspectProxy!({ execution: "first" }),
    ).toEqual({
      wasStarted: false,
      requestExecution: null,
      callerExecution: "first",
    });
    expect(
      await project.methods!.inspectProxy!({ execution: "second" }),
    ).toEqual({
      wasStarted: true,
      requestExecution: null,
      callerExecution: "second",
    });
  } finally {
    await deployment.dispose();
  }
});

test("workflow jobs accept every job trigger and preserve typed controls", () => {
  type NoticeSchema = {
    notices: {
      columns: { id: number; job_id: string | null };
      referencedBy: { comments: ["notice_id"] };
    };
    comments: { columns: { notice_id: number } };
  };
  type NoticeJobs = NonNullable<
    SchemaConfig<NoticeSchema>["jobs"]
  >["definitions"];
  const defineJob = createWorkflowJobDefiner<
    NoticeSchema,
    Pick<WorkflowRegistry, "updateNotice">
  >();
  const definitions = {
    ordinary: createJobDefiner<NoticeSchema, ProstglesContext>()({
      type: "manual",
      retention: "forever",
      run: async ({ context }) => {
        /* @ts-expect-error Ordinary job handlers must declare workflows through createWorkflowJobDefiner. */
        await context.startAgenticWorkflow("updateNotice", {});
      },
    }),
    update: defineJob({
      type: "row",
      table: "notices",
      jobIdColumn: "job_id",
      onConflict: "reject",
      runAs: "owner",
      params: { title: { jsonbSchema: { type: "string" }, default: "" } },
      workflow: {
        key: "updateNotice",
        getInput: ({ row, params }) => ({ id: row.id, title: params.title }),
      },
    }),
    preview: defineJob({
      type: "manual",
      retention: "forever",
      workflow: { key: "updateNotice", getInput: () => ({ id: 1 }) },
    }),
    scheduled: defineJob({
      type: "schedule",
      cron: "0 8 * * *",
      runAs: { userId: randomUUID() },
      retention: "forever",
      workflow: { key: "updateNotice", getInput: () => ({ id: 1 }) },
    }),
  } satisfies NoticeJobs;
  expect(definitions.update.runAs).toBe("owner");
  const ordinaryOwner = { ...definitions.ordinary, runAs: "owner" } as const;
  /* @ts-expect-error Only workflow jobs may run as the config owner. */
  void (ordinaryOwner satisfies NoticeJobs[string]);
  /* @ts-expect-error Scheduled workflows have no caller to inherit. */
  defineJob({
    type: "schedule",
    cron: "0 8 * * *",
    retention: "forever",
    workflow: { key: "updateNotice", getInput: () => ({ id: 1 }) },
  });
  const handwritten = { ...definitions.ordinary, workflowKey: "updateNotice" };
  /* @ts-expect-error A workflow key alone cannot register an ordinary handler as a workflow job. */
  void (handwritten satisfies NoticeJobs[string]);
  const control = createJobControlFunctionDefiner<
    NoticeSchema,
    ProstglesContext
  >()(definitions);
  for (const jobName of ["preview", "update"] as const) {
    const options = { jobName, operation: "startOrRetry" } as const;
    expect(control(options).jobControl).toEqual(options);
  }
  const relatedControl = control({
    jobName: "update",
    operation: "cancel",
    display: { showOnRelatedRows: [{ table: "comments" }] },
  });
  expect(relatedControl.inputSchema.row.table).toBe("notices");
});

test("workflows inherit the job user and ordinary jobs cannot start workflows indirectly", async () => {
  test.setTimeout(180_000);
  const config = {
    id: "scheduled-workflow-test",
    databaseConfig: { sync_users: true },
    audit: {
      tableName: "audit_history",
      invocationsTableName: "invocation_history",
      tables: { heartbeats: 1 },
    },
    tableConfig: {
      heartbeats: { columns: { id: "serial PRIMARY KEY", message: "text" } },
    },
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  writeTestWorkflow(
    configPath,
    "heartbeat",
    `import { defineAgenticWorkflow } from "#prostgles/workflow";
export const workflow = defineAgenticWorkflow({
  name: "Heartbeat", containerConfiguration: { timeout: 60_000 },
  databaseAccessDefinitions: { mode: "custom", tablePermissions: { heartbeats: { insert: true } } },
}, async ({ tableHandlers, setProgress, log, warn }) => {
  await tableHandlers.heartbeats.insert({ message: "Checked" });
  await setProgress(100, "Checked");
  await log("Saved heartbeat");
  await warn("Check completed late");
});
`,
  );
  const sdk = resolve(
    __dirname,
    "../../../server/dist/server/src/schemaConfig",
  );
  const deployment = await createTestDeployment({
    configId: config.id,
    configPath,
    users: [
      { key: "admin", type: "admin" },
      { key: "otherAdmin", type: "admin" },
    ],
    logPath: test.info().outputPath("deployment.log"),
  });
  try {
    /* The deployment assigns user IDs after the first config load. */
    const { db, auth, sql } = await deployment.connectStateAs("admin");
    const userId = auth.user!.id;
    appendFileSync(
      join(configPath, "index.js"),
      `const { createWorkflowJobDefiner } = require(${JSON.stringify(sdk)});
const defineJob = createWorkflowJobDefiner();
const runAs = { userId: ${JSON.stringify(userId)} };
const workflow = { key: "heartbeat", autoApproveAllTools: true, getInput: () => ({}) };
const manualCheck = defineJob({
  type: "manual", retention: "forever", runAs: "owner", workflow,
});
let startHeartbeat;
module.exports.functions = { admin: { userFilter: { type: "admin" }, functions: {
  startIndirectJob: { run: (_input, { context, jobs }) => {
    startHeartbeat = () => context.startAgenticWorkflow("heartbeat", {});
    return jobs.start("indirect");
  } },
  startManualJob: { run: (_input, { jobs }) => jobs.start("manualCheck") },
  startCallerJob: { run: (_input, { jobs }) => jobs.start("callerCheck") },
} } };
module.exports.jobs = { definitions: {
  indirect: {
    type: "manual", retention: "forever", runAs: "user",
    run: () => startHeartbeat(),
  },
  check: defineJob({
    type: "schedule", cron: "* * * * *", retention: "forever", runAs, workflow,
  }),
  manualCheck,
  callerCheck: { ...manualCheck, runAs: "user" },
} };`,
    );
    const { project } = await deployment.syncSchema();
    const other = await deployment.connectProjectAs("otherAdmin");
    const manualId = getStartedJobId(await other.methods!.startManualJob!());
    const callerJobId = getStartedJobId(await other.methods!.startCallerJob!());
    const manualCallerId = other.auth.user!.id;
    const ownerId = (
      await db.agentic_workflows!.findOne({ source_key: "heartbeat" })
    )?.user_id;
    expect(ownerId).toBeTruthy();
    expect(ownerId).not.toBe(manualCallerId);
    expect(
      await project.db.invocation_history!.findOne!({
        name: "startManualJob",
        event: "succeeded",
      }),
    ).toMatchObject({ initiated_by: manualCallerId, run_as: manualCallerId });
    for (const [jobName, startedId, callerId, executionUserId] of [
      ["check", undefined, null, userId],
      ["manualCheck", manualId, manualCallerId, ownerId],
      ["callerCheck", callerJobId, manualCallerId, manualCallerId],
    ] as const) {
      const findJob = () =>
        project.db.prostgles_jobs!.findOne!(
          startedId ? { id: startedId } : { job_name: jobName },
          { orderBy: { created_at: 1 } },
        );
      await expect.poll(findJob, { timeout: 60_000 }).toMatchObject({
        status: "succeeded",
        user_id: callerId,
        initiated_by: callerId,
        run_as: executionUserId,
        progress_numeric: { done: 100, total: 100 },
        progress_message: "Checked",
        logs: [expect.stringMatching(/Saved heartbeat$/)],
        warnings: ["Check completed late"],
      });
      const jobId = (await findJob())!.id;
      /* Workflow run reads are restricted to the execution user. */
      expect(
        await sql!(
          "SELECT user_id, state FROM agentic_workflow_runs WHERE invocation_id = $1",
          [jobId],
          { returnType: "rows" },
        ),
      ).toMatchObject([
        { user_id: executionUserId, state: { status: "completed" } },
      ]);
      expect(
        await project.db.audit_history!.findOne!({
          execution_context: { "@>": { job: { id: jobId } } },
        }),
      ).toMatchObject({
        table_name: "heartbeats",
        actor: { id: executionUserId },
        execution_context: {
          initiatedBy: callerId,
          invocations: [{ functionName: jobName, runAs: executionUserId }],
        },
      });
    }
    await project.methods!.startIndirectJob!();
    await expect
      .poll(() => project.db.prostgles_jobs!.findOne!({ job_name: "indirect" }))
      .toMatchObject({
        status: "failed",
        initiated_by: project.auth.user!.id,
        run_as: project.auth.user!.id,
        error: {
          message:
            'Job "indirect" can only start workflow "heartbeat" from its createWorkflowJobDefiner handler',
        },
      });
    /* Removing a workflow still referenced by a job must fail config sync. */
    writeFileSync(
      join(configPath, "src/workflows/workflows.ts"),
      "export const workflows = {};",
    );
    await expect(deployment.syncSchema()).rejects.toMatchObject({
      message: expect.stringContaining(
        'Job "check" references unknown workflow "heartbeat"',
      ),
    });
  } finally {
    await deployment.dispose();
  }
});

test("CLI workflows persist before execution, isolate runs and save validated TypeScript source", async ({
  page,
}) => {
  test.setTimeout(360_000);
  let requestCount = 0;
  const modelListKeys: (string | undefined)[] = [];
  const requests: { input: { type: string; call_id?: string }[] }[] = [];
  const provider = createServer((request, response) => {
    if (request.method === "GET" && request.url === "/v1/models") {
      modelListKeys.push(request.headers.authorization);
      response.end(JSON.stringify({ data: [{ id: workflowModelName }] }));
      return;
    }
    if (request.url === "/catalog") {
      response.end(
        JSON.stringify({
          openai: {
            models: {
              [workflowModelName]: { id: workflowModelName, tool_call: true },
            },
          },
        }),
      );
      return;
    }
    if (request.url !== "/v1/responses") {
      request.resume();
      response.writeHead(400);
      response.end("Expected the direct OpenAI endpoint");
      return;
    }
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      const requestData = JSON.parse(body) as (typeof requests)[number];
      requests.push(requestData);
      const toolCompleted = requestData.input.some(
        (item) => item.type === "function_call_output",
      );
      const callId = `call-${++requestCount}`;
      const insertArguments = {
        tableName: "agent_results",
        data: { value: "agent write" },
        returning: { id: 1 },
      };
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          id: `response-${callId}`,
          status: "completed",
          error: null,
          output: [
            {
              type: "reasoning",
              id: `rs-${callId}`,
              summary: [],
              encrypted_content: `encrypted-${callId}`,
            },
            {
              type: "message",
              role: "assistant",
              phase: "commentary",
              content: [{ type: "output_text", text: "Recording the result." }],
            },
            {
              type: "function_call",
              id: `fc-${callId}`,
              call_id: callId,
              name:
                toolCompleted ? "agent_goal_reached" : (
                  getProstglesMCPFullToolName("db", "insert")
                ),
              arguments: JSON.stringify(
                toolCompleted ? { done: true } : insertArguments,
                null,
                2,
              ),
            },
          ],
          usage: { input_tokens: 3, output_tokens: 5, total_tokens: 8 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) =>
    provider.listen(0, "127.0.0.1", resolve),
  );
  const address = provider.address();
  if (!address || typeof address === "string")
    throw new Error("Missing provider port");
  const config = {
    id: "configured-workflows-test",
    databaseConfig: { sync_users: true },
    connection: {
      table_options: {
        agent_results: { label: "Agent results" },
        tags: { label: "Notice tags" },
        prostgles_jobs: {
          referenceDisplay: { columns: [{ name: "id" }] },
        },
      },
    },
    llmCredentials: [
      {
        provider: "OpenAI",
        apiKey: "unused-test-key",
        extraBody: {
          max_completion_tokens: 8000,
          reasoning: { effort: "high" },
        },
      },
    ],
    audit: {
      tableName: "audit_history",
      tables: { notices: 1, agent_results: 1 } as const,
    },
    tableConfig: {
      tags: { columns: { id: "serial PRIMARY KEY" } },
      agent_results: {
        columns: { id: "serial PRIMARY KEY", value: "text NOT NULL" },
      },
      notices: {
        columns: {
          id: "integer PRIMARY KEY",
          /* Sorts before the primary key used by workflow invocations. */
          external_id: "text UNIQUE NOT NULL",
          title: "text NOT NULL",
          requested_title: "text",
          job_id: "uuid REFERENCES prostgles_jobs(id)",
          action: createActionColumn("runWorkflow", { text: "Update notice" }),
        },
      },
    },
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const providerUrl = `http://127.0.0.1:${address.port}`;
  redirectConfigTestFetch(configPath, {
    "https://api.openai.com/v1/models": `${providerUrl}/v1/models`,
    "https://api.openai.com/v1/responses": `${providerUrl}/v1/responses`,
    "https://models.dev/api.json": `${providerUrl}/catalog`,
  });
  const sourcePath = writeTestWorkflow(
    configPath,
    "updateNotice",
    workflowSource,
  );
  const runtimePath = resolve(__dirname, "../../../server/dist/server/src");
  appendFileSync(
    join(configPath, "index.js"),
    `
    module.exports.functions = {
      admin: { userFilter: { type: "admin" }, functions: {
        refreshWorkflowTypes: { run: async () => {
          const { statePrgl } = require(${JSON.stringify(join(runtimePath, "init/startProstgles"))});
          const { writeWorkflowTypes } = require(${JSON.stringify(join(runtimePath, "McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getConfiguredWorkflow"))});
          const connection = await statePrgl.db.connections.findOne({ name: ${JSON.stringify(config.id)} });
          await writeWorkflowTypes(statePrgl.db, connection.id, module.exports.workflows, ${JSON.stringify(configPath)});
          const { getAgenticWorkflowToolSchema } = require(${JSON.stringify(join(runtimePath, "McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/schemas/getAgenticToolSchemas"))});
          return getAgenticWorkflowToolSchema({ dbs: statePrgl.db, availableMCPTools: [] });
        } },
        runWorkflow: {
          display: { title: "Run notice workflow" },
          inputSchema: {
            id: { type: "ValueLookup", table: "notices", column: "id" },
            title: "string", delay: "number",
          },
          run: (input, { context }) => context.startAgenticWorkflow("updateNotice", input, { autoApproveAllTools: true }),
        },
      } },
    };
    const { createWorkflowJobDefiner, createJobControlFunctionDefiner } = require(${JSON.stringify(join(runtimePath, "schemaConfig"))});
    const defineWorkflowJob = createWorkflowJobDefiner();
    module.exports.jobs = { definitions: {
      processNotice: defineWorkflowJob({
        display: { title: "Process notice" },
        type: "row", table: "notices", on: { update: ["requested_title"] }, jobIdColumn: "job_id",
        workflow: {
          key: "updateNotice",
          getInput: ({ row }) => ({ id: row.id, title: row.requested_title, delay: 0 }),
        },
      }),
      previewNotice: defineWorkflowJob({
        type: "manual", retention: "forever",
        workflow: { key: "updateNotice", getInput: () => ({ id: 1, title: "preview", delay: 30_000 }) },
      }),
    } };
    const defineControl = createJobControlFunctionDefiner()(module.exports.jobs.definitions);
    module.exports.functions.admin.functions.manageNotice = defineControl({
      jobName: "processNotice", operation: ["startOrRetry", "rerun"],
      display: { action: { defaultValue: { text: "Process notice" } } },
    });
    module.exports.functions.admin.functions.previewNotice = defineControl({
      jobName: "previewNotice", operation: ["startOrRetry", "cancel"],
    });
    module.exports.functions.admin.functions.startDuringPreparation = defineControl({
      jobName: "previewNotice", operation: "startOrRetry",
      run: async ({ context }) => { await context.startAgenticWorkflow("updateNotice", {}); },
    });
  `,
  );
  let deployment: Awaited<ReturnType<typeof createTestDeployment>> | undefined;
  try {
    deployment = await createTestDeployment({
      configPath,
      configId: config.id,
      /* Startup builds and validates the configured workflow in Docker. */
      startupTimeoutMs: 180_000,
      users: [
        { key: "admin", type: "admin" },
        { key: "otherAdmin", type: "admin" },
        { key: "viewer", type: "default" },
      ],
      logPath: test.info().outputPath("deployment.log"),
      seed: async ({ projectDatabase, stateDatabase }) => {
        const configuredWorkflows = await stateDatabase.query(
          "SELECT source_key, definition, saved FROM agentic_workflows",
        );
        expect(configuredWorkflows.rows).toEqual([
          {
            source_key: "updateNotice",
            definition: workflowSource,
            saved: true,
          },
        ]);
        /* A second workflow with the same title must not affect the job's pre-run link. */
        await stateDatabase.query(`
          INSERT INTO agentic_workflows (connection_id, user_id, source_key, name, definition, definition_data)
          SELECT connection_id, user_id, 'anotherNotice', name, definition, definition_data
          FROM agentic_workflows WHERE source_key = 'updateNotice'
        `);
        expect(
          (await stateDatabase.query("SELECT id FROM agentic_workflow_runs"))
            .rowCount,
        ).toBe(0);
        await projectDatabase.query(
          "INSERT INTO notices (id, external_id, title) VALUES (1, 'notice-1', 'original'), (2, 'notice-2', 'original')",
        );
        expect(modelListKeys).toEqual([
          `Bearer ${config.llmCredentials[0].apiKey}`,
        ]);
        await stateDatabase.query(
          "UPDATE llm_providers SET extra_body = $1 WHERE id = 'OpenAI'",
          [{ max_tokens: 9000 }],
        );
        expect(requests).toHaveLength(0);
        /* A prefixed model with credentials must not take precedence over the exact OpenAI name. */
        await stateDatabase.query(
          "UPDATE llm_providers SET api_url = $1 WHERE id = 'OpenRouter'",
          [`http://127.0.0.1:${address.port}/openrouter/completions`],
        );
        await stateDatabase.query(
          `INSERT INTO llm_models (provider_id, name, mcp_tool_support)
           VALUES ('OpenRouter', $1, true)`,
          [`openai/${workflowModelName}`],
        );
        await stateDatabase.query(
          `INSERT INTO llm_credentials (provider_id, user_id, api_key)
           SELECT 'OpenRouter', user_id, 'unused-openrouter-key'
           FROM llm_credentials WHERE provider_id = 'OpenAI'`,
        );
      },
    });
    const project = await deployment.connectProjectAs("admin");
    const { db, methods } = await deployment.connectStateAs("admin");
    await expect(
      project.methods!.startDuringPreparation!({}),
    ).rejects.toMatchObject({
      message:
        'Job "previewNotice" can only start workflow "updateNotice" from its createWorkflowJobDefiner handler',
    });
    const configuredWorkflows = await db.agentic_workflows!.find({
      source_key: "updateNotice",
    });
    expect(configuredWorkflows).toHaveLength(1);
    const [workflow] = configuredWorkflows;
    expect(workflow).toMatchObject({
      tool_use_id: null,
      definition: workflowSource,
    });
    const otherUser = await deployment.connectStateAs("otherAdmin");
    expect(
      await otherUser.db.agentic_workflows!.find({ id: workflow!.id }),
    ).toHaveLength(1);
    const sharedWorkflowTypes = await otherUser.methods!
      .getAgenticWorkflowTypes!({
      connectionId: workflow!.connection_id!,
      workflowId: workflow!.id,
    });
    expect(sharedWorkflowTypes.sourceDefinition).toBe(workflowSource);
    const viewer = await deployment.connectStateAs("viewer");
    expect(
      await viewer.db.agentic_workflows!.find({ source_key: "updateNotice" }),
    ).toEqual([]);
    const privateWorkflow = await db.agentic_workflows!.insert(
      {
        user_id: workflow!.user_id,
        connection_id: workflow!.connection_id,
        name: "Private workflow",
        definition: workflowSource,
        definition_data: workflow!.definition_data,
      },
      { returning: { id: 1 } },
    );
    expect(
      await otherUser.db.agentic_workflows!.find({ id: privateWorkflow.id }),
    ).toEqual([]);
    await expect(
      otherUser.methods!.startAgenticWorkflow!({
        workflowId: privateWorkflow.id,
        userInputValue: { id: 2, title: "private", delay: 0 },
        executionMode: "series",
        autoApproveAllTools: true,
      }),
    ).rejects.toBeTruthy();
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const savedWorkflow = page
      .getByTestId("SavedAgenticWorkflowsAndContainers")
      .getByRole("option", { name: /Update notice/ });
    const accessChips = savedWorkflow.locator(".chip");
    await expect(accessChips).toHaveText([
      /^notices$/i,
      "Agent results",
      /^Agent results, Notice tags, notices$/i,
    ]);
    await expect(accessChips.last()).toHaveAttribute(
      "title",
      /^SELECT: Agent results, Notice tags, notices$/i,
    );
    await savedWorkflow.click();
    await expect(
      page.getByRole("button", { name: "No runs yet", exact: true }),
    ).toBeDisabled();
    await page.getByTestId("Popup.close").last().click();
    /* Workflow prompts must expose the public SDK without runtime-relative imports. */
    const workflowToolSchema = (await project.methods!
      .refreshWorkflowTypes!()) as {
      description: string;
    };
    expect(workflowToolSchema.description).toContain(
      'imports defineAgenticWorkflow from "#prostgles/workflow"',
    );
    expect(workflowToolSchema.description).toContain(
      "export declare const defineAgenticWorkflow: DefineAgenticWorkflow",
    );
    expect(workflowToolSchema.description).not.toContain(
      "./defineAgenticWorkflowHandlers",
    );
    expect(workflowToolSchema.description).not.toContain(
      "END_OF_SCHEMA_PLACEHOLDER",
    );
    expect(existsSync(join(configPath, "generated/workflows.d.ts"))).toBe(true);
    expect(existsSync(join(sourcePath, "../defineAgenticWorkflow.d.ts"))).toBe(
      false,
    );
    const workflowCopyPath = join(configPath, "src/workflows/copy.workflow.ts");
    writeFileSync(workflowCopyPath, workflowSource);
    const diagnostics = ts.getPreEmitDiagnostics(
      ts.createProgram([sourcePath, workflowCopyPath], {
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.Node16,
        moduleResolution: ts.ModuleResolutionKind.Node16,
        paths: {
          "#prostgles/workflow": [join(configPath, "generated/workflows.d.ts")],
        },
      }),
    );
    expect(
      diagnostics.map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      ),
    ).toEqual([]);
    /* Monaco uses Node10 resolution and receives the SDK as an ambient module. */
    const editorDeclarationsPath = join(configPath, "editor-workflows.d.ts");
    writeFileSync(
      editorDeclarationsPath,
      sharedWorkflowTypes.files["workflows.d.ts"],
    );
    const editorDiagnostics = ts.getPreEmitDiagnostics(
      ts.createProgram([sourcePath, editorDeclarationsPath], {
        noEmit: true,
        strict: true,
        skipLibCheck: true,
        target: ts.ScriptTarget.ES2022,
        moduleResolution: ts.ModuleResolutionKind.Node10,
      }),
    );
    expect(
      editorDiagnostics.map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      ),
    ).toEqual([]);
    const runWorkflow = (id: number, title: string, delay = 0) =>
      project.methods!.runWorkflow!({ id, title, delay }) as Promise<{
        runId: number;
      }>;
    const [first, second] = await Promise.all([
      runWorkflow(1, "first"),
      methods!.startAgenticWorkflow!({
        workflowId: workflow!.id,
        userInputValue: { id: 2, title: "second", delay: 0 },
        executionMode: "series",
        autoApproveAllTools: true,
      }),
    ]);
    expect(first.runId).not.toBe(second.runId);
    expect(
      await project.db.notices!.find!(
        {},
        { select: { id: 1, title: 1 }, orderBy: { id: 1 } },
      ),
    ).toEqual([
      { id: 1, title: "first" },
      { id: 2, title: "second" },
    ]);
    expect(requestCount).toBe(4);
    for (const request of requests) {
      /* Workflow agents return structured results without chat citation instructions. */
      const [systemMessage] = request.input;
      expect(systemMessage).toMatchObject({
        role: "system",
        content: expect.not.stringContaining(recordHrefKey),
      });
      expect(request).toMatchObject({
        model: workflowModelName,
        max_output_tokens: 6000,
        reasoning: { effort: "high" },
        store: false,
        include: ["reasoning.encrypted_content"],
        tools: expect.arrayContaining([
          expect.objectContaining({
            type: "function",
            name: "agent_goal_reached",
            strict: false,
          }),
        ]),
      });
      const result = request.input.find(
        (item) => item.type === "function_call_output",
      );
      if (result) {
        expect(request.input.slice(-4)).toEqual([
          {
            type: "reasoning",
            id: `rs-${result.call_id}`,
            encrypted_content: `encrypted-${result.call_id}`,
            summary: [],
          },
          {
            type: "message",
            role: "assistant",
            phase: "commentary",
            content: [{ type: "output_text", text: "Recording the result." }],
          },
          expect.objectContaining({
            type: "function_call",
            call_id: result.call_id,
            name: getProstglesMCPFullToolName("db", "insert"),
            id: `fc-${result.call_id}`,
            arguments: expect.stringContaining('\n  "tableName"'),
          }),
          expect.objectContaining({
            type: "function_call_output",
            output: expect.anything(),
          }),
        ]);
      }
      expect(request).not.toHaveProperty("messages");
      expect(request).not.toHaveProperty("max_completion_tokens");
      expect(request).not.toHaveProperty("temperature");
      expect(request).not.toHaveProperty("max_tokens");
      expect(request).not.toHaveProperty("reasoning_effort");
    }
    expect(
      await db.agentic_workflows!.count({ source_key: "updateNotice" }),
    ).toBe(1);
    for (const [run, id] of [
      [first, 1],
      [second, 2],
    ] as const) {
      const storedRun = await db.agentic_workflow_runs!.findOne({
        id: run.runId,
      });
      expect(storedRun).toMatchObject({
        workflow_id: workflow!.id,
        definition: workflowSource,
        state: { status: "completed" },
        related_records:
          run === first ? [{ tableName: "notices", row: { id } }] : null,
        invocation_id: run === first ? expect.any(String) : null,
      });
      expect(storedRun).not.toHaveProperty("chat_id");
      expect(storedRun).not.toHaveProperty("message_id");
      if (run === first) {
        const history = await project.db.audit_history!.find!({
          execution_context: {
            "@>": { invocations: [{ id: storedRun!.invocation_id }] },
          },
        });
        expect(history.map(({ table_name }) => table_name).sort()).toEqual([
          "agent_results",
          "notices",
        ]);
        expect(
          new Set(
            history.map(({ execution_context }) => execution_context.runId),
          ).size,
        ).toBe(1);
        expect(
          history.every(({ actor }) => actor.id === storedRun!.user_id),
        ).toBe(true);
      }
      const chats = await db.llm_chats!.find({
        parent_agentic_workflow_run_id: run.runId,
      });
      expect(chats).toHaveLength(2);
      const agent = chats.find((chat) => chat.agent_info?.type === "agent")!;
      /* Both agents attempt db.insert. Only the agent that declared it can write. */
      const canInsert = run === first;
      expect(
        await db.llm_chats_allowed_mcp_tools!.find(
          { chat_id: agent.id, server_name: "db" },
          { select: ["tool_name", "auto_approve"] },
        ),
      ).toEqual(canInsert ? [{ tool_name: "insert", auto_approve: true }] : []);
      expect(
        await db.mcp_server_tool_calls!.count({
          chat_id: agent.id,
          mcp_server_name: "db",
        }),
      ).toBe(canInsert ? 1 : 0);
      expect(
        await db.llm_messages!.count({ chat_id: agent.id, total_tokens: 8 }),
      ).toBe(2);
      expect(chats.map((chat) => chat.agent_info?.type).sort()).toEqual([
        "agent",
        "orchestrator",
      ]);
      expect(chats.every((chat) => chat.parent_chat_id === null)).toBe(true);
    }
    expect(
      await otherUser.db.agentic_workflow_runs!.find({ id: first.runId }),
    ).toEqual([]);
    await expect(
      otherUser.methods!.stopAgenticWorkflow!({ runId: first.runId }),
    ).rejects.toBeTruthy();
    await expect(
      otherUser.methods!.saveWorkflowSource!({
        workflowId: workflow!.id,
        definition: "invalid",
        expectedDefinition: workflowSource,
      }),
    ).rejects.toBeTruthy();

    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    await openTable(page, "notices", true);
    const firstRow = page
      .locator('[data-table-name="notices"]')
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "first" });
    await firstRow
      .getByRole("button", { name: "Process notice", exact: true })
      .click();
    const jobDetails = page.getByRole("region", {
      name: "Job details",
      exact: true,
    });
    await expect(jobDetails).toContainText("Job has not started");
    const configuredWorkflow = jobDetails.getByRole("option", {
      name: /Update notice/,
    });
    await expect(configuredWorkflow).toHaveCount(0);
    await jobDetails.getByRole("button", { name: "More details" }).click();
    await expect(jobDetails).toHaveText(/Update notice.*Job has not started/);
    await expect(jobDetails.getByRole("textbox")).toHaveCount(0);
    await expect(configuredWorkflow.locator("svg")).toHaveCount(0);
    await configuredWorkflow.click();
    await expect(page.getByTestId("AgenticWorkflow")).toBeVisible();
    const runSelector = page.getByTitle("Select workflow run", { exact: true });
    await runSelector.click();
    const runOptions = page.getByRole("option");
    await expect(
      runOptions.getByText(`Run ${second.runId}`, { exact: true }),
    ).toBeVisible();
    await runOptions.getByText(`Run ${first.runId}`, { exact: true }).click();
    await expect(runSelector).toHaveText(`Run ${first.runId}`);
    const startWorkflow = page.getByTestId("AgenticWorkflow.start");
    await expect(startWorkflow).toBeDisabled();
    await page.getByTitle("Reset selection", { exact: true }).click();
    await expect(runSelector).toContainText("Latest run");
    await expect(startWorkflow).toBeEnabled();
    await page.getByTestId("Popup.close").last().click();
    await page.getByTestId("Popup.close").last().click();
    await firstRow
      .getByRole("button", { name: "Action details", exact: true })
      .click();
    const relatedWorkflows = page.getByRole("region", {
      name: "Agentic workflows",
      exact: true,
    });
    const relatedRun = relatedWorkflows.getByRole("option");
    await expect(relatedRun).toHaveCount(1, getTimeout(5_000));
    await expect(relatedRun).toContainText("Update notice");
    await expect(relatedRun).toContainText(`Run ${first.runId} ·`);
    await expect(
      relatedRun.getByText("completed", { exact: true }),
    ).toBeVisible();
    await relatedRun.click();
    const workflowView = page.getByTestId("AgenticWorkflow");
    await workflowView
      .getByRole("button", { name: "Activity", exact: true })
      .click();
    await expect(
      workflowView
        .getByTestId("AgenticWorkflow.openChat")
        .getByText("reviewer", { exact: true }),
    ).toBeVisible();
    await expect(
      workflowView.getByTestId("AgenticWorkflow.start"),
    ).toHaveAttribute("aria-disabled", "true");
    await page.getByTestId("Popup.close").last().click();
    await page.getByTestId("Popup.close").last().click();

    const pending = runWorkflow(1, "cancelled", 30_000).then(
      () => "unexpected success",
      () => "cancelled",
    );
    await expect
      .poll(
        async () =>
          (
            await db.agentic_workflow_runs!.findOne({
              state: { status: "running" },
            })
          )?.id,
        { timeout: 30_000 },
      )
      .toBeTruthy();
    const active = await db.agentic_workflow_runs!.findOne({
      state: { status: "running" },
    });
    await methods!.stopAgenticWorkflow!({ runId: active!.id });
    expect(await pending).toBe("cancelled");
    expect(
      (await db.agentic_workflow_runs!.findOne({ id: active!.id }))!.state
        .status,
    ).toBe("stopped");
    expect((await project.db.notices!.findOne!({ id: 1 }))!.title).toBe(
      "first",
    );

    /* Stopping a run abandoned by a server restart persists its final state. */
    const abandonedRun = await db.agentic_workflow_runs!.insert(
      {
        workflow_id: workflow!.id,
        user_id: active!.user_id,
        user_input_value: {},
        state: {
          status: "running",
          progressPercent: 43,
          message: "Waiting for text",
        },
        log: [],
      },
      { returning: { id: 1 } },
    );
    await expect(
      otherUser.methods!.stopAgenticWorkflow!({ runId: abandonedRun.id }),
    ).rejects.toBeTruthy();
    await methods!.stopAgenticWorkflow!({ runId: abandonedRun.id });
    const stoppedRun = await db.agentic_workflow_runs!.findOne({
      id: abandonedRun.id,
    });
    expect(stoppedRun!.state.status).toBe("stopped");
    expect(stoppedRun!.finished).toBeTruthy();
    await methods!.stopAgenticWorkflow!({ runId: abandonedRun.id });
    expect(
      await db.agentic_workflow_runs!.findOne({ id: abandonedRun.id }),
    ).toEqual(stoppedRun);
    await methods!.stopAgenticWorkflow!({ runId: first.runId });
    expect(
      (await db.agentic_workflow_runs!.findOne({ id: first.runId }))!.state
        .status,
    ).toBe("completed");

    const save = (definition: string, expectedDefinition = workflowSource) =>
      methods!.saveWorkflowSource!({
        workflowId: workflow!.id,
        definition,
        expectedDefinition,
      });
    const edited = workflowSource.replace(
      'name: "Update notice"',
      'name: "Edited notice"',
    );
    await page
      .getByTestId("SavedAgenticWorkflowsAndContainers")
      .getByText("Update notice", { exact: true })
      .click();
    await page
      .getByTestId("AgenticWorkflow")
      .getByRole("button", { name: "Definition", exact: true })
      .click();
    await monacoType(page, '[data-command="AgenticWorkflow"]', edited, {
      keyPressDelay: 0,
    });
    await page
      .getByRole("button", { name: "Save (Ctrl + S)", exact: true })
      .click();
    await expect
      .poll(() => readFileSync(sourcePath, "utf8"), { timeout: 60_000 })
      .toBe(edited);
    await page.getByTestId("Popup.close").last().click();
    expect(
      (await db.agentic_workflows!.findOne({ id: workflow!.id }))!.definition,
    ).toBe(edited);
    expect(
      (await db.agentic_workflows!.findOne({ id: workflow!.id }))!.user_id,
    ).toBe(workflow!.user_id);
    expect(
      (await db.agentic_workflow_runs!.findOne({ id: first.runId }))!
        .definition,
    ).toBe(workflowSource);
    await expect(
      save(edited),
      "Reject a stale source revision",
    ).rejects.toBeTruthy();
    const invalid = edited.replace(
      "tableHandlers.notices.update",
      "tableHandlers.missing_table.update",
    );
    await expect(
      save(invalid, edited),
      "Reject an unknown database table",
    ).rejects.toBeTruthy();
    expect(readFileSync(sourcePath, "utf8")).toBe(edited);
    expect(
      (await db.agentic_workflows!.findOne({ id: workflow!.id }))!.definition,
    ).toBe(edited);

    const invalidTools = edited.replace(
      'name: "Edited notice",',
      'name: "Edited notice", orchestrationTools: { missing_server: { missing_tool: 1 } },',
    );
    await expect(
      save(invalidTools, edited),
      "Reject unknown MCP tools",
    ).rejects.toBeTruthy();
    expect(readFileSync(sourcePath, "utf8")).toBe(edited);

    /* The editor can reload disk edits, including definitions that still need fixing. */
    writeFileSync(sourcePath, invalid);
    const types = await methods!.getAgenticWorkflowTypes!({
      connectionId: workflow!.connection_id!,
      workflowId: workflow!.id,
    });
    expect(types.sourceDefinition).toBe(invalid);

    /* Direct disk edits are loaded by the next CLI invocation. */
    writeFileSync(sourcePath, workflowSource);
    const modelFilter = { name: workflowModelName, provider_id: "OpenAI" };
    await db.llm_models!.update(modelFilter, {
      supported_parameters: ["tools", "temperature"],
    });
    await runWorkflow(1, "from disk");
    expect(requests.at(-1)).toHaveProperty("temperature", 0);
    expect(
      (await db.agentic_workflows!.findOne({ id: workflow!.id }))!.name,
    ).toBe("Update notice");
    expect((await project.db.notices!.findOne!({ id: 1 }))!.title).toBe(
      "from disk",
    );

    /* A manual workflow job publishes its key before its first run and propagates cancellation. */
    expect(project.methodSchema!.previewNotice!.function_options).toMatchObject(
      {
        workflowKey: "updateNotice",
      },
    );
    const started = await project.methods!.previewNotice!({
      operation: "startOrRetry",
    });
    const previewId = getStartedJobId(started);
    await expect
      .poll(() => project.db.prostgles_jobs!.findOne!({ id: previewId }), {
        timeout: 60_000,
      })
      .toMatchObject({
        status: "running",
        progress_numeric: { done: 10, total: 100 },
        progress_message: "Started",
      });
    await project.methods!.previewNotice!({
      operation: "cancel",
      jobId: previewId,
    });
    await expect
      .poll(() => project.db.prostgles_jobs!.findOne!({ id: previewId }))
      .toMatchObject({ status: "cancelled" });
    expect(
      await db.agentic_workflow_runs!.findOne({ invocation_id: previewId }),
    ).toMatchObject({ state: { status: "stopped" } });

    /* Job-triggered workflows attribute both container writes and agent tool calls to the job. */
    await db.llm_models!.update(modelFilter, {
      supported_parameters: ["tools"],
      extra_body: { temperature: 0.4 },
    });
    await project.db.notices!.update!(
      { id: 1 },
      { requested_title: "from job" },
    );
    const jobRow = await project.db.notices!.findOne!({ id: 1 });
    const jobId = jobRow!.job_id;
    expect(jobId).toEqual(expect.any(String));
    await expect
      .poll(() => project.db.prostgles_jobs!.findOne!({ id: jobId }), {
        timeout: 60_000,
      })
      .toMatchObject({
        status: "running",
        progress_numeric: { done: 10, total: 100 },
        progress_message: "Started",
      });
    let approvedAgentTool = false;
    await expect
      .poll(
        async () => {
          const approvals = await db.mcp_tool_approval_requests!.find({
            response: null,
          });
          for (const approval of approvals) {
            approvedAgentTool ||= approval.source.type === "chat";
            await methods!.approveToolUse!({
              id: approval.id,
              response: "auto-approve",
              schema: "public",
            });
          }
          return (await project.db.prostgles_jobs!.findOne!({ id: jobId }))
            ?.status;
        },
        { timeout: 60_000 },
      )
      .toBe("succeeded");
    expect(
      await project.db.prostgles_jobs!.findOne!({ id: jobId }),
    ).toMatchObject({
      progress_numeric: { done: 100, total: 100 },
      progress_message: "Saved",
    });
    expect(approvedAgentTool).toBe(true);
    expect(requests.at(-1)).not.toHaveProperty("temperature");
    const jobHistory = await project.db.audit_history!.find!({
      execution_context: { "@>": { invocations: [{ id: jobId }] } },
    });
    expect(jobHistory.map(({ table_name }) => table_name).sort()).toEqual([
      "agent_results",
      "notices",
    ]);
    expect(
      new Set(
        jobHistory.map(({ execution_context }) => execution_context.runId),
      ).size,
    ).toBe(1);
    expect((await project.db.notices!.findOne!({ id: 1 }))!.title).toBe(
      "from job",
    );
    await openTable(page, "audit_history", true);
    const auditTable = page.locator('[data-table-name="audit_history"]');
    const functionCell = auditTable
      .getByRole("cell", { name: "Run notice workflow", exact: true })
      .first();
    await expect(functionCell).toBeVisible();
    await expect(functionCell.getByRole("button")).toHaveCount(0);
    const jobReference = auditTable
      .getByTestId("LinkedColumn.OpenRecord")
      .filter({ hasText: "Process notice" })
      .first();
    await expect(jobReference).toHaveText("Process notice");
    await jobReference.click();
    const jobCard = page.locator(".DetailedCardPopup");
    await expect(jobCard.getByRole("status", { name: "succeeded" })).toHaveText(
      "Saved",
    );
    await expect(jobCard).toContainText(jobId.slice(0, 8));
    await page.getByTestId("Popup.close").last().click();

    /* Audit rejects write-capable SQL workflows while read-only SQL remains a valid definition. */
    const sqlWorkflow = (mode: "execute_sql" | "execute_readonly_sql") =>
      `import { defineAgenticWorkflow } from "#prostgles/workflow";
export const workflow = defineAgenticWorkflow({ name: "SQL access", containerConfiguration: { timeout: 60_000 }, databaseAccessDefinitions: { mode: "${mode}" } }, async () => {});`;
    await expect(save(sqlWorkflow("execute_sql"))).rejects.toBeTruthy();
    await save(sqlWorkflow("execute_readonly_sql"));
    await save(workflowSource, sqlWorkflow("execute_readonly_sql"));

    /* A failed standalone progress report preserves the workflow’s own error. */
    writeFileSync(
      sourcePath,
      workflowSource.replace(
        'await setProgress(10, "Started");',
        `if (userInputValues.title === "failed") {
          await setProgress(101, "Invalid progress");
          throw new Error("Notice extraction failed: source page is unavailable");
        }`,
      ),
    );
    await expect(runWorkflow(1, "failed")).rejects.toMatchObject({
      message: expect.stringContaining(
        "Notice extraction failed: source page is unavailable",
      ),
    });
  } finally {
    await deployment?.dispose();
    await new Promise<void>((resolve, reject) =>
      provider.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("CLI workflows upload large buffers without expanding JSON byte arrays", async () => {
  const configPath = createConfigTestProject(
    {
      id: "workflow-file-uploads-test",
      databaseConfig: {
        file_table_config: {
          fileTable: "files",
          storageType: { type: "local" },
          extractText: false,
        },
      },
    },
    test.info().outputPath("uploads-config"),
  );
  writeTestWorkflow(
    configPath,
    "uploadFiles",
    `import { defineAgenticWorkflow } from "#prostgles/workflow";
export const workflow = defineAgenticWorkflow({
  name: "Upload files",
  containerConfiguration: { timeout: 60_000 },
  databaseAccessDefinitions: {
    mode: "custom",
    tablePermissions: { files: { select: true, insert: true, update: true } },
  },
}, async ({ tableHandlers }) => {
  await tableHandlers.files.insert(
    { original_name: "large.txt", data: Buffer.alloc(40 * 1024 * 1024, "x") },
    { returning: { id: 1 } },
  );
  const [, replacementFile] = await tableHandlers.files.insertMany([
    { original_name: "batch.txt", data: Buffer.from("batch upload") },
    { original_name: "replace.txt", data: Buffer.from("original") },
  ], { returning: { id: 1 } });
  if (!replacementFile) throw new Error("Batch file was not created");
  await tableHandlers.files.update(
    { id: replacementFile.id },
    { original_name: "replace.txt", data: Buffer.from("replacement") },
  );
});`,
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: "workflow-file-uploads-test",
    startupTimeoutMs: 180_000,
    logPath: test.info().outputPath("uploads-deployment.log"),
  });
  try {
    const state = await deployment.connectStateAs("admin");
    const workflow = await state.db.agentic_workflows!.findOne({
      source_key: "uploadFiles",
    });
    expect(workflow).toBeTruthy();
    const { runId } = await state.methods!.startAgenticWorkflow!({
      workflowId: workflow!.id,
      userInputValue: {},
      executionMode: "series",
      autoApproveAllTools: true,
    });
    const run = await state.db.agentic_workflow_runs!.findOne({ id: runId });
    expect(run?.state, run?.log.map(({ text }) => text).join("\n")).toEqual({
      status: "completed",
    });
    const project = await deployment.connectProjectAs("admin");
    const files = await project.db.files!.find!(
      {},
      { select: { original_name: 1, content_length: 1, etag: 1 } },
    );
    expect(files).toHaveLength(3);
    for (const [original_name, data] of [
      ["large.txt", Buffer.alloc(40 * 1024 * 1024, "x")],
      ["batch.txt", Buffer.from("batch upload")],
      ["replace.txt", Buffer.from("replacement")],
    ] as const) {
      expect(
        files.find((file) => file.original_name === original_name),
      ).toEqual({
        original_name,
        content_length: data.length.toString(),
        etag: createHash("md5").update(data).digest("hex"),
      });
    }
  } finally {
    await deployment.dispose();
  }
});

const getStartedJobId = (result: unknown) => {
  if (!isObject(result) || typeof result.jobId !== "string") {
    throw new Error("Expected the job start result to include a job ID");
  }
  return result.jobId;
};

const workflowModelName = "workflow-test-model";
const workflowSource = `import { defineAgenticWorkflow } from "#prostgles/workflow";
export const workflow = defineAgenticWorkflow({
  name: "Update notice",
  containerConfiguration: { timeout: 60_000 },
  databaseAccessDefinitions: { mode: "custom", tablePermissions: { tags: { select: true }, notices: { select: true, update: true }, agent_results: { select: true, insert: true } } },
  agentDefinitions: {
    reviewer: { modelName: "${workflowModelName}", prompt: "Record the task and confirm it is done", tools: { db: { insert: 1 } }, outputSchema: { done: { type: "boolean" } } },
    reviewerWithoutTools: { modelName: "${workflowModelName}", prompt: "Review the task", outputSchema: { done: { type: "boolean" } } },
  },
  userInput: {
    id: { type: "number", title: "Notice ID" },
    title: { type: "string", title: "Title" },
    delay: { type: "number", title: "Delay" },
  },
}, async ({ tableHandlers, agentHandlers, userInputValues, setProgress }) => {
  await setProgress(10, "Started");
  await new Promise((resolve) => setTimeout(resolve, userInputValues.delay));
  const review = userInputValues.id === 2 ? agentHandlers.reviewerWithoutTools : agentHandlers.reviewer;
  await review("Confirm");
  /* findOne returns a selected row, respects ordering/offset and returns undefined for no match. */
  const notice = await tableHandlers.notices.findOne({ id: userInputValues.id }, { select: { id: 1 } });
  if (notice?.id !== userInputValues.id || Object.keys(notice).length !== 1) {
    throw new Error("findOne did not return the selected notice");
  }
  const secondNotice = await tableHandlers.notices.findOne(undefined, { select: { id: 1 }, orderBy: { id: 1 }, offset: 1 });
  if (secondNotice?.id !== 2) throw new Error("findOne did not respect ordering and offset");
  const missingNotice = await tableHandlers.notices.findOne({ id: -1 });
  if (missingNotice !== undefined) throw new Error("findOne must return undefined for no match");
  await tableHandlers.notices.update({ id: userInputValues.id }, { title: userInputValues.title });
  await setProgress(100, "Saved");
});
`;
