import { envNames } from "../../../common/envNames";
import { expect, test } from "@playwright/test";
import {
  createTestDeployment,
  type TestDeployment,
} from "../../../server/dist/server/src/testing";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import {
  createServer as createHttpServer,
  type IncomingHttpHeaders,
} from "node:http";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import {
  createConfigTestProject,
  redirectConfigTestFetch,
  writeTestWorkflow,
} from "../utils/createConfigTestProject";
import { Client } from "pg";
import type {
  SchemaConfig,
  LLMCred,
} from "../../../server/dist/server/src/schemaConfig";
import {
  AGENTIC_MODEL_RANKING,
  DEFAULT_AGENT_MODEL,
} from "../../../server/dist/server/src/serverFunctions/askLLM/fetchModels";
import { parseOpenAIResponse } from "../../../server/dist/server/src/serverFunctions/askLLM/openAIResponses";
import {
  cliFileNames,
  glitchTipContainerPort,
  glitchTipDsnPath,
  glitchTipInitServiceName,
  glitchTipServiceName,
} from "../../../server/dist/server/src/cli/cliFileNames";
import { getConfigEnvironment } from "../../../server/dist/server/src/cli/getConfigEnvironment";
import {
  startTemporaryDatabases,
  TEST_DATABASE_NAMESPACE,
} from "../../../server/dist/server/src/cli/startTemporaryDatabases";
import {
  COMPOSE_APP_SERVICE_NAME,
  getDockerRuntime,
} from "../../../server/dist/server/src/dockerRuntime";

type RunOptions = {
  capture?: boolean;
  cwd?: string;
};

test("CLI startup compiles once and manual schema sync recompiles edited sources", async () => {
  const config = {
    id: "compile-once",
    tableConfig: { records: { columns: { id: "integer PRIMARY KEY" } } },
  };
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const compilerPath = createRequire(join(configPath, "package.json")).resolve(
    "typescript/bin/tsc",
  );
  const compilerRunsPath = test.info().outputPath("compiler-runs.txt");
  const recorderPath = test.info().outputPath("record-compilation.cjs");
  writeFileSync(
    recorderPath,
    `
const { appendFileSync } = require("node:fs");
const childProcess = require("node:child_process");
const { spawn } = childProcess;
childProcess.spawn = function (...args) {
  if (args[1]?.[0] === ${JSON.stringify(compilerPath)}) {
    appendFileSync(${JSON.stringify(compilerRunsPath)}, "tsc\\n");
  }
  return spawn.apply(this, args);
};
`,
  );
  const originalNodeOptions = process.env.NODE_OPTIONS;
  let deployment: TestDeployment | undefined;
  try {
    process.env.NODE_OPTIONS = `${originalNodeOptions ?? ""} --require=${JSON.stringify(recorderPath)}`;
    deployment = await createTestDeployment({
      configPath,
      configId: config.id,
      logPath: test.info().outputPath("deployment.log"),
    });
    expect(
      readFileSync(compilerRunsPath, "utf8").trim().split("\n"),
    ).toHaveLength(1);
    writeFileSync(
      join(configPath, "index.js"),
      `module.exports = ${JSON.stringify({
        ...config,
        tableConfig: {
          records: {
            columns: {
              ...config.tableConfig.records.columns,
              completed: "boolean",
            },
          },
        },
      })};`,
    );
    const { project } = await deployment.syncSchema();
    expect(
      readFileSync(compilerRunsPath, "utf8").trim().split("\n"),
    ).toHaveLength(2);
    expect(
      await project.db.records!.insert!(
        { id: 1, completed: true },
        { returning: "*" },
      ),
    ).toEqual({
      id: 1,
      completed: true,
    });
    /* A related table does not satisfy the jobs requirement for job output. */
    appendFileSync(
      join(configPath, "index.js"),
      `
      const { defineFunction } = require(${JSON.stringify(require.resolve("../../../server/dist/server/src/schemaConfig"))});
      module.exports.functions = { group: { userFilter: {}, functions: {
        queue: defineFunction({ display: { output: "jobId", outputTable: "records" }, run: () => ({ jobId: null }) }),
      } } };
      `,
    );
    await expect(deployment.syncSchema()).rejects.toMatchObject({
      error: expect.stringContaining(
        "queue.display: jobId output requires configured jobs",
      ),
    });
  } finally {
    if (originalNodeOptions === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = originalNodeOptions;
    await deployment?.dispose();
  }
});

test("dev ignores generated workflow declarations and reloads workflow source edits", async () => {
  const configPath = createConfigTestProject(
    { id: "workflow-dev-reload" },
    test.info().outputPath("config"),
  );
  const declarationPath = join(configPath, "generated/workflows.d.ts");
  const workflowSource = `import { defineAgenticWorkflow } from "#prostgles/workflow";
export const workflow = defineAgenticWorkflow(
  { name: "Dev reload test", containerConfiguration: { timeout: 60_000 } },
  async () => {},
);
`;
  const sourcePath = writeTestWorkflow(configPath, "example", workflowSource);
  const child = spawn(
    process.execPath,
    [
      resolve(__dirname, "../../../server/dist/server/src/cli/cli.js"),
      "dev",
      "--config",
      configPath,
      "--temp-db",
    ],
    {
      env: { ...process.env, [envNames.uiPort]: "0" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let logs = "";
  child.stdout.on("data", (chunk) => {
    logs += chunk.toString();
  });
  child.stderr.on("data", (chunk) => {
    logs += chunk.toString();
  });
  const exited = new Promise<void>((resolve) =>
    child.once("exit", () => resolve()),
  );
  const readyCount = () => {
    if (child.exitCode !== null) throw new Error(logs.slice(-4000));
    return logs.split("Server started {").length - 1;
  };
  try {
    await expect.poll(readyCount, { timeout: 90_000 }).toBe(1);
    expect(readFileSync(declarationPath, "utf8")).toContain(
      "export declare const defineAgenticWorkflow",
    );
    /* Generated type changes must not restart the server that writes them. */
    appendFileSync(declarationPath, "\n");
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect(logs.split("express listening on port").length - 1).toBe(1);
    writeFileSync(
      sourcePath,
      workflowSource.replace("Dev reload test", "Edited dev reload test"),
    );
    await expect.poll(readyCount, { timeout: 60_000 }).toBe(2);
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    expect(logs.split("express listening on port").length - 1).toBe(2);
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    await exited;
    writeFileSync(test.info().outputPath("dev.log"), logs);
  }
});

test("CLI leaves app licensing to the owner across create, compose init and upgrade", async () => {
  const serverRoot = resolve(__dirname, "../../../server");
  const cliRoot = join(serverRoot, "dist/server/src/cli");
  const { saveCliTemplateFiles, saveCliComposeFiles, generatedFolderName } =
    await import("../../../server/dist/server/src/cli/cliTemplateFiles");
  const { applyCliUpgradeFiles } =
    await import("../../../server/dist/server/src/cli/upgradeCli");
  const appRoot = test.info().outputPath("app");
  const incomingPath = test.info().outputPath("incoming");
  const created = spawnSync(
    process.execPath,
    [join(cliRoot, "cli.js"), "create", appRoot, "--skip-install"],
    { encoding: "utf8" },
  );
  expect(created.stderr).toBe("");
  expect(created.status).toBe(0);
  for (const missing of [envNames.adminUsername, envNames.adminPassword]) {
    const startup = spawnSync(
      process.execPath,
      [join(cliRoot, "cli.js"), "start"],
      {
        cwd: appRoot,
        encoding: "utf8",
        env: { [missing]: " " },
      },
    );
    expect(startup.status).toBe(1);
    expect(startup.stderr).toContain(`${missing} is required`);
  }
  const packagePath = join(appRoot, cliFileNames.packageJson);
  const appPackage: Record<string, unknown> = JSON.parse(
    readFileSync(packagePath, "utf8"),
  );
  expect(appPackage).not.toHaveProperty("license");
  const licenseFiles = (directory: string) =>
    readdirSync(directory).filter((name) => name.startsWith("LICENSE"));
  expect(licenseFiles(appRoot)).toEqual([]);
  const composeRoot = test.info().outputPath("compose");
  mkdirSync(composeRoot);
  writeFileSync(join(composeRoot, "LICENSE"), "Customer license");
  await saveCliComposeFiles({ configId: "app", targetPath: composeRoot });
  expect(licenseFiles(composeRoot)).toEqual(["LICENSE"]);
  expect(readFileSync(join(composeRoot, "LICENSE"), "utf8")).toBe(
    "Customer license",
  );
  const appLicense = "SEE LICENSE IN LICENSE";
  writeFileSync(join(appRoot, "LICENSE"), "Customer license");
  writeFileSync(
    packagePath,
    JSON.stringify({ ...appPackage, license: appLicense }, null, 2) + "\n",
  );
  const upgraded = spawnSync(
    process.execPath,
    [join(cliRoot, "cli.js"), "upgrade", "--config", appRoot],
    { encoding: "utf8" },
  );
  expect(upgraded.stderr).toBe("");
  expect(upgraded.status).toBe(0);
  expect(upgraded.stdout.trim()).toBe("Upgrade file processing complete.");
  expect(JSON.parse(readFileSync(packagePath, "utf8"))).toHaveProperty(
    "license",
    appLicense,
  );
  expect(readFileSync(join(appRoot, "LICENSE"), "utf8")).toBe(
    "Customer license",
  );
  expect(
    readFileSync(join(appRoot, "tests/deployment.test.ts"), "utf8"),
  ).toContain('from "@prostgles/app/testing"');
  const dockerfile = readFileSync(
    join(appRoot, cliFileNames.dockerfile),
    "utf8",
  );
  expect(dockerfile).toContain("\nFROM runtime AS app\n");
  expect(dockerfile).toContain("\nWORKDIR /app\n");
  const schemaPath = join(
    appRoot,
    generatedFolderName,
    cliFileNames.dbGeneratedSchema,
  );
  const schema =
    "export type DBGeneratedSchema = { existing_table: unknown };\n";
  writeFileSync(schemaPath, schema);

  for (const customConfig of [false, true]) {
    if (customConfig) {
      writeFileSync(
        join(appRoot, cliFileNames.prettierConfig),
        JSON.stringify({ tabWidth: 4, singleQuote: true }),
      );
    }
    const formatted = spawnSync(
      process.execPath,
      [
        join(serverRoot, "node_modules/prettier/bin/prettier.cjs"),
        "--write",
        ".",
      ],
      { cwd: appRoot, encoding: "utf8" },
    );
    expect(formatted.stderr).toBe("");
    expect(formatted.status).toBe(0);
    await saveCliTemplateFiles({
      configId: "app",
      targetPath: incomingPath,
      formatConfigPath: appRoot,
      appLicense,
    });
    const prompted: string[] = [];
    await applyCliUpgradeFiles(incomingPath, appRoot, (file) => {
      prompted.push(file);
      return Promise.resolve("skip");
    });
    expect(prompted).toEqual(
      customConfig ? [join(appRoot, cliFileNames.prettierConfig)] : [],
    );
    expect(readFileSync(schemaPath, "utf8")).toBe(schema);
  }
});

test("CLI semantic modules validate table configs, options and hooks, jobs, workflows, workspaces and migrations", async () => {
  const serverRoot = resolve(__dirname, "../../../server");
  const appRoot = test.info().outputPath("app");
  const { saveCliTemplateFiles } =
    await import("../../../server/dist/server/src/cli/cliTemplateFiles");
  await saveCliTemplateFiles({
    configId: "module-conventions",
    targetPath: appRoot,
  });
  expect(readFileSync(join(appRoot, "src/jobs/jobs.ts"), "utf8")).toContain(
    "export const jobs = {};",
  );
  expect(readdirSync(join(appRoot, "src/workflows"))).toEqual(["workflows.ts"]);
  const agentInstructions = readFileSync(join(appRoot, "AGENTS.md"), "utf8");
  expect(agentInstructions).toContain(
    "import `defineAgenticWorkflow` from `#prostgles/workflow`",
  );
  expect(agentInstructions).toContain("`generated/workflows.d.ts`");
  expect(existsSync(join(appRoot, "src/migrations"))).toBe(false);
  expect(agentInstructions).toContain("`satisfies OnMigrate`");
  for (const [name, target] of [
    ["@prostgles/app", serverRoot],
    [".bin", join(serverRoot, "node_modules/.bin")],
    ...[
      "typescript",
      "typescript-eslint",
      "eslint",
      "@eslint/js",
      "prostgles-server",
      "@types/node",
      "@playwright/test",
    ].map((name) => [name, join(serverRoot, "node_modules", name)]),
  ]) {
    if (!name || !target) throw new Error("Missing test dependency path");
    const dependencyPath = join(appRoot, "node_modules", name);
    mkdirSync(resolve(dependencyPath, ".."), { recursive: true });
    symlinkSync(target, dependencyPath, "dir");
  }
  await test.step("fresh scaffold builds without per-entry modules", () => {
    const scaffoldBuild = spawnSync("npm", ["run", "build"], {
      cwd: appRoot,
      encoding: "utf8",
    });
    expect(
      scaffoldBuild.status,
      scaffoldBuild.stdout + scaffoldBuild.stderr,
    ).toBe(0);
  });
  const writeModule = (fileName: string, source: string) => {
    const modulePath = join(appRoot, "src", fileName);
    mkdirSync(resolve(modulePath, ".."), { recursive: true });
    writeFileSync(modulePath, source);
  };
  writeModule(
    "migrations/0001_initial.migration.ts",
    `import type { OnMigrate } from "@prostgles/app";
    export default (async ({ db, oldVersion, getConstraints }) => {
      await db.none("SELECT $1::integer", [oldVersion]);
      await getConstraints("users");
    }) satisfies OnMigrate;`,
  );
  writeFileSync(
    join(appRoot, "generated/DBGeneratedSchema.ts"),
    `
    export type DBGeneratedSchema = {
      users: { columns: { id: string; type: string } };
      tasks: { columns: { id: number; job_id: string | null } };
    };
    export type ClientDBSchema = DBGeneratedSchema;
    export type ClientSchemas = [{ userType: "admin"; schema: ClientDBSchema }];
  `,
  );
  writeModule(
    "tables/tasks/tasks.tableConfig.ts",
    `
    import type { TableConfig } from "@prostgles/app";
    export const tasksTableConfig = {
      columns: { id: "integer PRIMARY KEY", job_id: "uuid REFERENCES prostgles_jobs(id)" },
    } satisfies TableConfig[string];
  `,
  );
  writeModule(
    "tables/tasks/tasks.tableOptions.ts",
    `
    import type { TableDisplayConfig as DisplayConfig } from "@prostgles/app";
    import { taskLabel } from "./categoryColumns";
    export const tasksTableOptions: DisplayConfig[string] = { label: taskLabel };
  `,
  );
  writeModule(
    "tables/users/users.tableOptions.ts",
    `export const usersTableOptions = {};`,
  );
  writeModule(
    "tables/accounts/user_profiles/user_profiles.tableOptions.ts",
    `export const userProfilesTableOptions = { label: "User profiles" };`,
  );
  writeModule(
    "tables/tableOptions.ts",
    `
    import type { TableDisplayConfig } from "@prostgles/app";
    import { tasksTableOptions } from "./tasks/tasks.tableOptions";
    import { usersTableOptions as users } from "./users/users.tableOptions";
    import { userProfilesTableOptions } from "./accounts/user_profiles/user_profiles.tableOptions";
    export const tableOptions = {
      tasks: tasksTableOptions,
      users,
      "user_profiles": userProfilesTableOptions,
    } satisfies TableDisplayConfig;
  `,
  );
  writeModule(
    "tables/tasks/categoryColumns.ts",
    `
    export const taskLabel = "Tasks";
    export const categoryColumns = { discipline: { label: "Discipline" } };
  `,
  );
  writeModule(
    "tables/tasks/tasks.tableHooks.ts",
    `
    import type { TableHooks, ProstglesContext } from "@prostgles/app";
    import type { DBGeneratedSchema } from "../../../generated/DBGeneratedSchema";
    import type { services } from "../../services/services";
    export const tasksTableHooks = {
      afterEach: [{ commands: { insert: 1 }, validate: async ({ row, context }) => {
        await context.serviceManager.getServiceWithRetries("myService");
        row.id.toFixed();
      } }],
    } satisfies TableHooks<DBGeneratedSchema, ProstglesContext<typeof services>>["tasks"];
  `,
  );
  writeModule(
    "tables/tableHooks.ts",
    `
    import type { TableHooks, ProstglesContext } from "@prostgles/app";
    import type { DBGeneratedSchema } from "../../generated/DBGeneratedSchema";
    import type { services } from "../services/services";
    import { tasksTableHooks as tasks } from "./tasks/tasks.tableHooks";
    export const tableHooks = {
      tasks,
    } satisfies TableHooks<DBGeneratedSchema, ProstglesContext<typeof services>>;
  `,
  );
  writeModule(
    "jobs/defineJob.ts",
    `
    import { createJobDefiner, type ProstglesContext } from "@prostgles/app";
    import type { DBGeneratedSchema } from "../../generated/DBGeneratedSchema";
    import type { services } from "../services/services";
    export const defineJob = createJobDefiner<DBGeneratedSchema, ProstglesContext<typeof services>>();
  `,
  );
  writeModule(
    "jobs/processTask.job.ts",
    `
    import { defineJob } from "./defineJob";
    export const processTaskJob = defineJob({
      display: { title: "Process task" },
      type: "row", table: "tasks", on: { insert: true }, jobIdColumn: "job_id",
      params: { message: { jsonbSchema: { type: "string" }, default: "Ready" } },
      run: async ({ row, params, context }) => {
        await context.serviceManager.getServiceWithRetries("myService");
        return row.id.toFixed() + params.message.toUpperCase();
      },
    });
  `,
  );
  writeModule(
    "jobs/maintenance/nightlyCleanup.job.ts",
    `
    import { defineJob } from "../defineJob";
    export const nightlyCleanupJob = defineJob({
      type: "schedule", cron: "0 0 * * *",
      retention: "forever",
      run: () => Promise.resolve("cleaned"),
    });
  `,
  );
  writeModule(
    "jobs/jobs.ts",
    `
    import { processTaskJob } from "./processTask.job";
    import { nightlyCleanupJob as nightlyCleanup } from "./maintenance/nightlyCleanup.job";
    export const jobs = { processTask: processTaskJob, nightlyCleanup };
  `,
  );
  const workflowSource = `import { defineAgenticWorkflow } from "#prostgles/workflow";
    export const workflow = defineAgenticWorkflow({
      name: "Process task", containerConfiguration: { timeout: 1000 },
      userInput: { title: { type: "string" }, priority: { enum: ["high", "low"], defaultValue: "low" } },
    }, async () => {});`;
  writeModule("workflows/processTask.workflow.ts", workflowSource);
  writeModule(
    "workflows/monthly/monthly.workflow.ts",
    workflowSource.replace(
      'title: { type: "string" }',
      'month: { type: "number" }',
    ),
  );
  writeFileSync(
    join(appRoot, "src/workflows/monthly/package.json"),
    JSON.stringify({
      name: "monthly-report",
      dependencies: { cheerio: "1.1.2" },
    }),
  );
  writeModule(
    "workflows/workflows.ts",
    `export const workflows = {
    processTask: () => import("./processTask.workflow.js"),
    monthly: () => import("./monthly/monthly.workflow.js"),
  };`,
  );
  writeModule(
    "jobs/workflowInputs.ts",
    `
    import { createWorkflowJobDefiner } from "@prostgles/app";
    import type { workflows } from "../workflows/workflows";
    import type { DBGeneratedSchema } from "../../generated/DBGeneratedSchema";
    const defineJob = createWorkflowJobDefiner<DBGeneratedSchema, typeof workflows>();
    const trigger = { type: "row", table: "tasks", on: { insert: true } } satisfies import("prostgles-server").RowTrigger<DBGeneratedSchema, "tasks">;
    defineJob({ ...trigger, workflow: { key: "processTask", getInput: ({ row }) => ({ title: String(row.id) }) } });
    /* @ts-expect-error The monthly workflow requires a numeric month. */
    defineJob({ ...trigger, workflow: { key: "monthly", getInput: () => ({ title: "May" }) } });
    /* @ts-expect-error Workflow inputs reject unknown fields alongside valid ones. */
    defineJob({ ...trigger, workflow: { key: "processTask", getInput: () => ({ title: "Run", extra: true }) } });
    /* @ts-expect-error A defaulted enum still restricts supplied values. */
    defineJob({ ...trigger, workflow: { key: "processTask", getInput: () => ({ title: "Run", priority: "later" }) } });
  `,
  );
  writeModule(
    "workspaces/task-overview.workspace.ts",
    `
    import type { WorkspaceInsertModel } from "@prostgles/app";
    export const taskOverviewWorkspace = {
      name: "Task overview",
      layout: {
        id: "root", type: "row", size: 1,
        items: [{ id: "tasks", type: "item", tableName: "tasks", viewType: "table", size: 1 }],
      },
      windows: [{ id: "tasks", type: "table", table_name: "tasks" }],
    } satisfies WorkspaceInsertModel;
  `,
  );
  const workspacesPath = "workspaces/workspaces.ts";
  writeModule(
    workspacesPath,
    `import { taskOverviewWorkspace } from "./task-overview.workspace";
    ${readFileSync(join(appRoot, "src", workspacesPath), "utf8").replace("= [];", "= [taskOverviewWorkspace];")}`,
  );
  writeModule(
    "accessControl/task-readers.accessControl.ts",
    `
    import type { SchemaConfigAccessControl } from "@prostgles/app";
    export const taskReadersAccessControl: SchemaConfigAccessControl[] = [];
  `,
  );
  writeModule(
    "functions/task.function.ts",
    `
    import { defineConfig, defineFunction, type FunctionOptions } from "@prostgles/app";
    export const taskFunction = defineFunction({ run: () => "ok" });
    const functions = { group: { userFilter: {}, functions: { taskFunction } } };
    const display: FunctionOptions = { title: "Task" };
    const jobDisplay: FunctionOptions = { output: "jobId" };
    const showJob = Boolean(process.env.SHOW_JOB);
    const conditionalDisplay: FunctionOptions = { output: showJob ? "jobId" : undefined };
    const queue = defineFunction({
      display: { output: showJob ? "jobId" : undefined },
      run: () => ({ jobId: null, skipped: true }),
    });
    defineConfig()({
      functions: { group: { userFilter: {}, functions: {
        taskFunction: defineFunction({ display: { outputTable: "tasks" }, run: () => "ok" }),
        labelled: defineFunction({ display, run: () => 1 }),
        queue: defineFunction({ display: jobDisplay, run: () => ({ jobId: null, skipped: true }) }),
        conditionalQueue: queue,
      } } },
    });
    /* @ts-expect-error A conditional job display still requires a valid job ID. */
    defineFunction({ display: { output: showJob ? "jobId" : undefined }, run: () => ({ jobId: 123 }) });
    defineFunction({ display: conditionalDisplay, run: () => ({ jobId: null }) });
    /* @ts-expect-error A separately declared conditional display keeps the job result contract. */
    defineFunction({ display: conditionalDisplay, run: () => ({ jobId: 123 }) });
    /* @ts-expect-error Spreading a checked function cannot change its result contract. */
    defineConfig()({ functions: { group: { userFilter: {}, functions: { queue: { ...queue, run: () => 42 } } } } });
    /* @ts-expect-error A display override must match the original run result. */
    defineConfig()({ functions: { group: { userFilter: {}, functions: { task: { ...taskFunction, display: jobDisplay } } } } });
    /* @ts-expect-error Configured functions must use a helper. */
    defineConfig()({ functions: { group: { userFilter: {}, functions: { plain: { run: () => "ok" } } } } });
    /* @ts-expect-error A separately declared display also requires the matching result. */
    defineFunction({ display: jobDisplay, run: () => "ok" });
    /* @ts-expect-error Function options belong on the function even alongside valid connection settings. */
    defineConfig()({ functions, connection: { table_options: {}, function_options: { taskFunction: { title: "Task" } } } });
  `,
  );
  writeModule(
    "functions/task.functions.ts",
    `
    import { createFunctionsDefinerWithContext, createJobControlFunctionDefiner, defineFunction, type FunctionOptions, type ProstglesContext } from "@prostgles/app";
    import type { DBGeneratedSchema } from "../../generated/DBGeneratedSchema";
    import type { services } from "../services/services";
    import { processTaskJob } from "../jobs/processTask.job";
    const defineFunctions = createFunctionsDefinerWithContext<DBGeneratedSchema, ProstglesContext<typeof services>>();
    const defineJobControl = createJobControlFunctionDefiner<DBGeneratedSchema, ProstglesContext<typeof services>>()({ processTask: processTaskJob });
    const loadDisplay: FunctionOptions = { title: "Load task", showInTableHeader: ["tasks"] };
    const processDisplay: FunctionOptions = { title: "Start task", action: { defaultValue: { icon: "Play" } } };
    export const taskFunctions = defineFunctions({
      load: defineFunction({
        inputSchema: { id: "number" },
        display: loadDisplay,
        run: ({ id }, { dbo }) => dbo.tasks.findOne({ id }),
      }),
      process: defineJobControl({
        jobName: "processTask", operation: "startOrRetry",
        display: processDisplay,
        run: ({ row }) => { row.id.toFixed(); },
      }),
    });
    /* @ts-expect-error Function titles must be strings. */
    defineFunction({ display: { title: 42 }, run: () => "ok" });
    defineFunction({ display: { output: "jobId" }, run: () => Promise.resolve({ jobId: null, id: 1 }) });
    defineFunction({ display: { output: "markdownContent" }, run: () => ({ markdownContent: "Done" }) });
    /* @ts-expect-error Markdown requires a markdownContent property. */
    defineFunction({ display: { output: "markdownContent" }, run: () => "Done" });
    /* @ts-expect-error Job IDs must be strings or null. */
    defineFunction({ unrestrictedDbAccess: true, display: { output: "jobId" }, run: () => Promise.resolve({ jobId: 1 }) });
    /* @ts-expect-error Job controls use the same display options. */
    defineJobControl({ jobName: "processTask", operation: "cancel", display: { title: 42 } });
    defineJobControl({ jobName: "processTask", operation: "cancel", display: { action: { mustConfirm: true } } });
    /* @ts-expect-error Only ordinary actions support runImmediately. */
    defineJobControl({ jobName: "processTask", operation: "cancel", display: { action: { runImmediately: false } } });
    /* @ts-expect-error Only job controls support mustConfirm. */
    defineFunction({ display: { action: { mustConfirm: true } }, run: () => "ok" });
    /* @ts-expect-error Related actions require a table referencing tasks. */
    defineJobControl({ jobName: "processTask", operation: "cancel", display: { showOnRelatedRows: [{ table: "missing_table" }] } });
  `,
  );
  writeModule(
    "functions/task.functionGroup.ts",
    `
    import { createFunctionGroupDefinerWithContext, type ProstglesContext } from "@prostgles/app";
    import type { DBGeneratedSchema } from "../../generated/DBGeneratedSchema";
    import type { services } from "../services/services";
    import { taskFunctions } from "./task.functions";
    const defineGroup = createFunctionGroupDefinerWithContext<DBGeneratedSchema, ProstglesContext<typeof services>>();
    export const taskFunctionGroup = defineGroup({
      userFilter: {},
      functions: taskFunctions,
    });
  `,
  );
  writeModule(
    "tables/aliased/aliased.tableConfig.ts",
    `
    const table = { columns: { id: "integer" } };
    export { table as aliasedTableConfig };
  `,
  );
  writeModule(
    "tables/statuses/statuses.tableConfig.ts",
    `
    import type { TableConfig } from "@prostgles/app";
    export const statusesTableConfig = {
      isLookupTable: { values: { open: {}, closed: {} } },
    } satisfies TableConfig[string];
  `,
  );
  writeModule(
    "tables/tableConfig.ts",
    `
    import type { TableConfig } from "@prostgles/app";
    import { tasksTableConfig } from "./tasks/tasks.tableConfig";
    import { aliasedTableConfig } from "./aliased/aliased.tableConfig";
    import { statusesTableConfig } from "./statuses/statuses.tableConfig";
    export const tableConfig: TableConfig = {
      tasks: tasksTableConfig,
      aliased: aliasedTableConfig,
      statuses: statusesTableConfig,
    };
  `,
  );
  const build = spawnSync("npm", ["run", "build"], {
    cwd: appRoot,
    encoding: "utf8",
  });
  expect(build.status, build.stdout + build.stderr).toBe(0);
  expect(readdirSync(join(appRoot, "build/src/workflows"))).toContain(
    "workflows.js",
  );
  const { default: builtConfig } = createRequire(join(appRoot, "package.json"))(
    "./build/src/index.js",
  ) as { default: SchemaConfig };
  expect(builtConfig.workspaces).toMatchObject([{ name: "Task overview" }]);
  const { loadCliServices } =
    await import("../../../server/dist/server/src/cli/loadCliServices");
  expect(loadCliServices(appRoot)?.services).toBe(builtConfig.services);
  const { getCliWorkflows } =
    await import("../../../server/dist/server/src/cli/getCliWorkflows");
  expect(getCliWorkflows(appRoot, builtConfig.workflows ?? {})).toEqual({
    processTask: {
      source: join("src", "workflows", "processTask.workflow.ts"),
      packageDependencies: undefined,
    },
    monthly: {
      source: join("src", "workflows", "monthly", "monthly.workflow.ts"),
      packageDependencies: { cheerio: "1.1.2" },
    },
  });

  await test.step("annotated configs preserve service types in hooks and jobs", () => {
    const originalConfig = readFileSync(join(appRoot, "src/index.ts"), "utf8");
    writeModule(
      "index.ts",
      `
      import type { SchemaConfig } from "@prostgles/app";
      import type { SessionUser } from "prostgles-server";
      import type { DBGeneratedSchema } from "../generated/DBGeneratedSchema";
      import { services } from "./services/services";
      import { jobs } from "./jobs/jobs";

      const config: SchemaConfig<DBGeneratedSchema, SessionUser, typeof services> = {
        id: "module-conventions",
        services,
        jobs: { definitions: jobs },
        tableConfigMigrations: { baseline: 0 },
      };
      const legacyMigrationOptions: SchemaConfig["tableConfigMigrations"][] = [
        /* @ts-expect-error CLI apps reject legacy version settings. */
        { version: 1 },
        /* @ts-expect-error CLI apps reject legacy migration callbacks. */
        { onMigrate: () => {} },
      ];
      void legacyMigrationOptions;
      export default config;
    `,
    );
    const annotatedBuild = spawnSync("npm", ["run", "build"], {
      cwd: appRoot,
      encoding: "utf8",
    });
    expect(
      annotatedBuild.status,
      annotatedBuild.stdout + annotatedBuild.stderr,
    ).toBe(0);
    writeModule("index.ts", originalConfig);
  });

  await test.step("composite projects retain their original source files", () => {
    const tsconfigPath = join(appRoot, "tsconfig.json");
    const originalTsconfig = readFileSync(tsconfigPath, "utf8");
    const tsconfig = JSON.parse(originalTsconfig) as {
      compilerOptions: Record<string, unknown>;
    };
    writeFileSync(
      tsconfigPath,
      JSON.stringify({
        ...tsconfig,
        compilerOptions: { ...tsconfig.compilerOptions, composite: true },
      }),
    );
    const compositeLint = spawnSync("npm", ["run", "lint", "--", "--quiet"], {
      cwd: appRoot,
      encoding: "utf8",
    });
    expect(
      compositeLint.status,
      compositeLint.stdout + compositeLint.stderr,
    ).toBe(0);
    writeFileSync(tsconfigPath, originalTsconfig);
  });

  const invalidModules = [
    ["migrations/initial.migration.ts", "export default () => {};"],
    ["migrations/0_zero.migration.ts", "export default () => {};"],
    ["migrations/2_.migration.ts", "export default () => {};"],
    ["migrations/2_wrong.ts", "export default () => {};"],
    ["migrations/nested/2_nested.migration.ts", "export default () => {};"],
    ["migrations/01_duplicate.migration.ts", "export default () => {};"],
    ["migrations/2_named.migration.ts", "export const migration = () => {};"],
    ["migrations/3_invalid.migration.ts", "export default 42;"],
    [
      "migrations/4_invalid_args.migration.ts",
      "export default (input: string) => { void input; };",
    ],
    [
      "workflows/workflows.ts",
      `export const workflows = {
      processTask: () => import("./processTask.workflow.js"),
      monthly: () => import("./monthly/monthly.workflow.js"),
      other: () => import("./processTask.workflow.js"),
    };`,
    ],
    ["workflows/missingSuffix.ts", workflowSource],
    [
      "workflows/missingDefinition.workflow.ts",
      `import { defineAgenticWorkflow } from "#prostgles/workflow";
      void defineAgenticWorkflow;`,
    ],
    ["workflows/nested/src/index.ts", workflowSource],
    [
      "workspaces/wrong-export.workspace.ts",
      "export const otherWorkspace = {};",
    ],
    [
      "workspaces/invalid.workspace.ts",
      "export const invalidWorkspace = { name: 42 };",
    ],
    [
      "tables/legacy/legacy.tableOption.ts",
      "export const legacyTableOptions = {};",
    ],
    [
      "tables/legacy/legacy.tableHook.ts",
      "export const legacyTableHooks = {};",
    ],
    [
      "tables/unknown/unknown.tableHooks.ts",
      "export const unknownTableHooks = { missing_table: { beforeEach: [] } };",
    ],
    [
      "tables/broken/broken.tableConfig.ts",
      "export const brokenTableConfig = { columns: 42 };",
    ],
    [
      "tables/broken/broken.tableOptions.ts",
      "export const brokenTableOptions = { label: 42 };",
    ],
    [
      "tables/broken/broken.tableHooks.ts",
      "export const brokenTableHooks = { beforeEach: 'invalid' };",
    ],
    [
      "tables/invalid/tasks.tableHooks.ts",
      "export const tasksTableHooks = { beforeEach: 'invalid' };",
    ],
    [
      "tables/users/users.tableHooks.ts",
      "export const usersTableHooks = { users: {}, tasks: {} };",
    ],
    [
      "tables/planning.tableHooks.ts",
      "export const tableHooks = { tasks: {} };",
    ],
    [
      "tables/tableHooks.ts",
      `import { tasksTableHooks } from "./tasks/tasks.tableHooks";
      import { usersTableOptions } from "./users/users.tableOptions";
      export const tableHooks = {
        tasks: { beforeEach: [] }, users: usersTableOptions,
        ...{ extra: tasksTableHooks }, ["computed"]: tasksTableHooks,
      };`,
    ],
    [
      "accessControl/broken.accessControl.ts",
      "export const brokenAccessControl = [{ userTypes: [42] }];",
    ],
    [
      "functions/broken.function.ts",
      "export const brokenFunction = { run: () => 42 };",
    ],
    [
      "functions/broken.functions.ts",
      "export const brokenFunctions = { load: { run: 42 } };",
    ],
    [
      "functions/broken.functionGroup.ts",
      "export const brokenFunctionGroup = { userFilter: {}, functions: { load: { run: 42 } } };",
    ],
    ["services/broken.service.ts", "export const brokenService = {};"],
    [
      "jobs/broken.job.ts",
      `export const brokenJob = { type: "manual", retention: "forever", run: 42 };`,
    ],
    ["jobs/wrong.job.ts", `export const otherJob = {};`],
    ["jobs/default.job.ts", "export default {};"],
    ["jobs/unsafe.job.ts", "export const unsafeJob: any = {};"],
    [
      "jobs/group.job.ts",
      `import { processTaskJob } from "./processTask.job";
      export const groupJob = { processTask: processTaskJob, anotherTask: processTaskJob };`,
    ],
    [
      "jobs/mixed.job.ts",
      `import { processTaskJob } from "./processTask.job";
      export const mixedJob = { ...processTaskJob, anotherTask: processTaskJob };`,
    ],
    [
      "jobs/unknown.job.ts",
      `export const unknownJob = {
        type: "row" as const, table: "missing_table" as const,
        run: () => Promise.resolve("unknown table"),
      };`,
    ],
    [
      "jobs/jobs.ts",
      `import { processTaskJob } from "./processTask.job";
      export const jobs = {
        inline: { type: "manual", retention: "forever", run: () => Promise.resolve("inline") },
        other: processTaskJob, ...{ processTask: processTaskJob },
      };`,
    ],
    [
      "tables/wrong/wrong.tableConfig.ts",
      "export const otherTableConfig = {};",
    ],
    ["tables/default/default.tableOptions.ts", "export default {};"],
    [
      "tables/unsafe/unsafe.tableConfig.ts",
      "export const unsafeTableConfig: any = 42;",
    ],
    [
      "tables/users/users.tableConfig.ts",
      `import type { TableConfig } from "@prostgles/app";
      export const usersTableConfig: TableConfig = {
        users: { columns: { id: "uuid PRIMARY KEY" } },
        projects: { columns: { id: "uuid PRIMARY KEY" } },
      };`,
    ],
    [
      "tables/tables/tables.tableOptions.ts",
      `import type { TableDisplayConfig } from "@prostgles/app";
      export const tablesTableOptions: TableDisplayConfig = {
        users: { label: "Users" }, tasks: { label: "Tasks" },
      };`,
    ],
    [
      "tables/mixed/mixed.tableOptions.ts",
      `const extraTables = { users: { label: "Users" } };
      export const mixedTableOptions = { label: "Mixed", ...extraTables };`,
    ],
    [
      "tables/mixed/mixed.tableConfig.ts",
      `export const mixedTableConfig = {
        columns: { id: "uuid PRIMARY KEY" }, users: { columns: { id: "uuid" } },
      };`,
    ],
    [
      "tables/tableConfig.ts",
      `export const tableConfig = { tasks: { columns: { id: "integer" } } };`,
    ],
    [
      "tables/tableOptions.ts",
      `import { tasksTableOptions } from "./tasks/tasks.tableOptions";
      export const tableOptions = {
        tasks: { label: "Inline" }, users: tasksTableOptions,
        ...{ extra: tasksTableOptions }, ["computed"]: tasksTableOptions,
      };`,
    ],
  ] as const;
  for (const [fileName, source] of invalidModules)
    writeModule(fileName, source);
  const lint = spawnSync("npm", ["run", "lint", "--", "--quiet"], {
    cwd: appRoot,
    encoding: "utf8",
  });
  expect(lint.status).toBe(1);
  for (const [fileName] of invalidModules)
    expect(lint.stdout).toContain(fileName);
  expect(lint.stdout).toContain("Expected named export");
  expect(lint.stdout).toContain("does not satisfy the expected type");
  expect(lint.stdout).toContain('for only "users"');
  expect(lint.stdout).toContain("imported from tasks.tableOptions.ts");
  expect(lint.stdout).toContain("imported from users.tableOptions.ts");
  expect(lint.stdout).toContain("imported from tasks.tableConfig.ts");
  expect(lint.stdout).toContain("imported from tasks.tableHooks.ts");
  expect(lint.stdout).toContain("imported from users.tableHooks.ts");
  expect(lint.stdout).toContain('Expected named export "planningTableHooks"');
  expect(lint.stdout).toContain("assemble imports in tableHooks.ts");
  expect(lint.stdout).toContain('Expected named export "wrongJob"');
  expect(lint.stdout).toContain("imported from inline.job.ts");
  expect(lint.stdout).toContain("imported from other.job.ts");
  expect(lint.stdout).toContain("map each key to () => import");
  expect(lint.stdout).toContain("Use the .workflow.ts suffix");
  expect(lint.stdout).toContain(
    "Workflow files must call defineAgenticWorkflow",
  );
  expect(lint.stdout).toContain("spreads and computed keys are not supported");
  expect(lint.stdout).toContain(
    'Expected named export "wrongExportWorkspace" matching workspace',
  );
  const invalidWorkspaceMessage =
    'Expected named export "invalidWorkspace" matching workspace';
  expect(lint.stdout).toContain(invalidWorkspaceMessage);
  expect(lint.stdout).toContain("Duplicate migration version: 1");
  expect(lint.stdout).toContain("Expected default export");
  expect(lint.stdout).toContain(
    "<positive integer>_<description>.migration.ts",
  );

  const startup = spawnSync(
    process.execPath,
    [
      join(serverRoot, "dist/server/src/cli/cli.js"),
      "start",
      "--config",
      appRoot,
      "--temp-db",
    ],
    { encoding: "utf8" },
  );
  expect(startup.status).toBe(1);
  expect(startup.stderr).toContain('Expected named export "wrongTableConfig"');
  expect(startup.stderr).toContain("broken.tableHooks.ts");
  expect(startup.stderr).toContain("broken.job.ts");
  expect(startup.stderr).toContain(invalidWorkspaceMessage);
  expect(startup.stderr).toContain("Duplicate migration version: 1");
});

test("CLI numbered migrations baseline fresh databases, apply upgrades once in numeric order and reject legacy configs and deleted history", async () => {
  const config = {
    id: "numbered-migrations",
    tableConfig: {
      records: {
        columns: { id: "integer PRIMARY KEY", name: "text NOT NULL" },
      },
    },
  };
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const migrationsPath = join(configPath, "src/migrations");
  mkdirSync(migrationsPath, { recursive: true });
  writeFileSync(
    join(configPath, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { allowJs: true, outDir: "build", types: [] },
      include: ["index.js", "src/migrations/*.js"],
    }),
  );
  writeFileSync(
    join(migrationsPath, "0001_initial.migration.js"),
    'module.exports = () => { throw new Error("Fresh databases must baseline migrations"); };',
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    logPath: test.info().outputPath("deployment.log"),
  });
  try {
    const initial = await deployment.connectProjectAs("admin");
    await initial.db.records!.insert!({ id: 1, name: "original" });
    expect(
      await initial.db.schema_version!.find!(
        {},
        {
          select: ["id", "name", "baselined"],
        },
      ),
    ).toEqual([
      { id: "1", name: "0001_initial.migration.js", baselined: true },
    ]);

    writeFileSync(
      join(migrationsPath, "10_last.migration.js"),
      `module.exports = async ({ db }) => {
        await db.none("UPDATE records SET label = label || '-ten'");
      };`,
    );
    writeFileSync(
      join(migrationsPath, "2_first.migration.js"),
      `module.exports = async ({ db }) => {
        await db.none("ALTER TABLE records ADD COLUMN label text");
        await db.none("UPDATE records SET label = name || '-two'");
      };`,
    );
    writeFileSync(
      join(configPath, "index.js"),
      `module.exports = ${JSON.stringify({
        ...config,
        tableConfig: {
          records: {
            columns: {
              ...config.tableConfig.records.columns,
              label: "text NOT NULL",
            },
          },
        },
      })};`,
    );
    for (const _sync of [1, 2]) {
      const { project } = await deployment.syncSchema();
      expect(await project.db.records!.findOne!({ id: 1 })).toEqual({
        id: 1,
        name: "original",
        label: "original-two-ten",
      });
      expect(
        await project.db.schema_version!.find!(
          {},
          {
            select: ["id", "name", "baselined"],
            orderBy: { id: 1 },
          },
        ),
      ).toEqual([
        { id: "1", name: "0001_initial.migration.js", baselined: true },
        { id: "2", name: "2_first.migration.js", baselined: false },
        { id: "10", name: "10_last.migration.js", baselined: false },
      ]);
    }
    const configSource = readFileSync(join(configPath, "index.js"), "utf8");
    for (const legacyOptions of [
      "{ version: 0, onMigrate: () => {} }",
      "{ migrations: [], onMigrate: () => {} }",
    ]) {
      writeFileSync(
        join(configPath, "index.js"),
        `${configSource}\nmodule.exports.tableConfigMigrations = ${legacyOptions};`,
      );
      await expect(deployment.syncSchema()).rejects.toMatchObject({
        message: expect.stringContaining(
          "CLI apps only support numbered migrations",
        ),
      });
    }
    writeFileSync(join(configPath, "index.js"), configSource);
    rmSync(join(migrationsPath, "2_first.migration.js"));
    await expect(deployment.syncSchema()).rejects.toMatchObject({
      error: expect.stringContaining(
        "2_first.migration.js is missing or modified",
      ),
    });
  } finally {
    await deployment.dispose();
  }
});

test("isolated clusters create one test database each and remove Docker volumes after disposal and failed setup", async () => {
  const configId = "volume-cleanup-e2e";
  const configPath = createConfigTestProject(
    { id: configId },
    test.info().outputPath("config"),
  );
  for (const failSetup of [false, true]) {
    const volumeNames: string[] = [];
    const setupError = new Error("Test seed failure");
    let deployment: TestDeployment | undefined;
    try {
      const starting = createTestDeployment({
        configPath,
        configId,
        separateProjectCluster: true,
        logPath: test.info().outputPath(`${failSetup}.log`),
        seed: async ({ stateDatabase, projectDatabase }) => {
          for (const client of [stateDatabase, projectDatabase]) {
            const { database } = client;
            if (!database) {
              throw new Error("Missing test database name");
            }
            const { rows } = await client.query(
              "SELECT datname FROM pg_database WHERE starts_with(datname, $1)",
              [TEST_DATABASE_NAMESPACE],
            );
            expect(rows).toEqual([{ datname: database }]);
            const containerName = database
              .slice(0, database.lastIndexOf("_"))
              .replaceAll("_", "-");
            const inspection = spawnSync(
              "docker",
              ["inspect", "--format", "{{json .Mounts}}", containerName],
              { encoding: "utf8" },
            );
            expect(inspection.status, inspection.stderr).toBe(0);
            const mounts = JSON.parse(inspection.stdout) as {
              Type: string;
              Name: string;
            }[];
            const volumes = mounts.filter((mount) => mount.Type === "volume");
            expect(volumes.length).toBeGreaterThan(0);
            volumeNames.push(...volumes.map((mount) => mount.Name));
          }
          if (failSetup) {
            throw setupError;
          }
        },
      });
      if (failSetup) {
        await expect(starting).rejects.toThrow(setupError.message);
      } else {
        deployment = await starting;
        await deployment.dispose();
      }
      for (const volumeName of volumeNames) {
        const inspection = spawnSync(
          "docker",
          ["volume", "inspect", volumeName],
          { encoding: "utf8" },
        );
        expect(
          inspection.status,
          `Leaked Docker volume: ${volumeName}`,
        ).not.toBe(0);
        expect(inspection.stderr).toContain("no such volume");
      }
    } finally {
      await deployment?.dispose();
      // Remove this test's volumes if the cleanup regression reappears.
      if (volumeNames.length)
        spawnSync("docker", ["volume", "rm", ...volumeNames]);
    }
  }
});

test("configured test databases are recreated and retained after success and failure", async () => {
  const configId = "persistent-databases-e2e";
  const configPath = createConfigTestProject(
    {
      id: configId,
      tableConfig: {
        retained_rows: { columns: { id: "integer PRIMARY KEY" } },
      },
    },
    test.info().outputPath("config"),
  );
  const server = await startTemporaryDatabases({
    configId,
    configPath,
    logPath: test.info().outputPath("postgres.log"),
  });
  const serverUrl = new URL(server.state.url);
  serverUrl.pathname = "";
  const prefix = "persistent-e2e";
  const stateName = `${prefix}_state_db`;
  const appName = `${prefix}_app_db`;
  const environmentPath = join(configPath, ".env");
  const writeEnvironment = (maintenanceUrl: string) =>
    writeFileSync(
      environmentPath,
      [
        `PROSTGLES_PG_SERVER_URL=${serverUrl}`,
        `PROSTGLES_STATE_DB_NAME=${server.state.name}`,
        `PROSTGLES_APP_DB_NAME=${server.project.name}`,
        `PROSTGLES_E2E_PG_SERVER_URL=${maintenanceUrl}`,
        `PROSTGLES_E2E_DB_NAMES_PREFIX=${prefix}`,
      ].join("\n"),
    );
  let deployment: TestDeployment | undefined;
  try {
    /* Each deployment recreates the configured databases before seeding. */
    for (const [index, failSetup] of [false, false, true].entries()) {
      writeEnvironment(index ? server.state.url : serverUrl.toString());
      const starting = createTestDeployment({
        configId,
        configPath,
        projectRole: index ? "owner" : "superuser",
        logPath: test.info().outputPath(`${index}.log`),
        seed: async ({ stateDatabase, projectDatabase }) => {
          for (const [client, name] of [
            [stateDatabase, stateName],
            [projectDatabase, appName],
          ] as const) {
            expect(
              (await client.query("SELECT current_database() AS name")).rows,
            ).toEqual([{ name }]);
          }
          expect(
            (await projectDatabase.query("SELECT * FROM retained_rows")).rows,
          ).toEqual([]);
          await projectDatabase.query("INSERT INTO retained_rows VALUES ($1)", [
            index,
          ]);
          if (failSetup) throw new Error("Persistent database seed failure");
        },
      });
      if (failSetup) {
        await expect(starting).rejects.toThrow(
          "Persistent database seed failure",
        );
      } else {
        deployment = await starting;
        /* A second deployment cannot claim databases that are already in use. */
        await expect(
          createTestDeployment({ configId, configPath }),
        ).rejects.toThrow("already in use");
        expect((await deployment.connectStateAs("admin")).auth.user?.type).toBe(
          "admin",
        );
        await deployment.dispose();
      }
      /* Disposal and failed setup retain the latest seeded data for inspection. */
      const persistedUrl = new URL(serverUrl);
      persistedUrl.pathname = appName;
      const persisted = new Client({
        connectionString: persistedUrl.toString(),
      });
      await persisted.connect();
      try {
        expect(
          (await persisted.query("SELECT * FROM retained_rows")).rows,
        ).toEqual([{ id: index }]);
      } finally {
        await persisted.end();
      }
    }
    /* Persistent test databases require both a server URL and a name prefix. */
    writeFileSync(
      environmentPath,
      `PROSTGLES_E2E_PG_SERVER_URL=${serverUrl}\n`,
    );
    await expect(
      createTestDeployment({ configId, configPath }),
    ).rejects.toThrow(
      "Set both PROSTGLES_E2E_PG_SERVER_URL and PROSTGLES_E2E_DB_NAMES_PREFIX",
    );
  } finally {
    await deployment?.dispose();
    await server.dispose();
  }
});

test("llmCredentials syncs multiple named keys atomically and chat creation refetches missing models", async () => {
  const requests: {
    url: string | undefined;
    authorization: string | undefined;
  }[] = [];
  let modelsStatus = 200;
  let modelsResponse: unknown = {
    object: "list",
    data: [
      { id: "custom-model" },
      { id: "custom-model-with-context", max_model_len: 32768 },
    ],
  };
  const providerServer = createHttpServer((request, response) => {
    request.resume();
    requests.push({
      url: request.url,
      authorization: request.headers.authorization,
    });
    const isModelsRequest =
      request.method === "GET" && request.url === "/v1/models";
    const status =
      request.headers.authorization === "Bearer invalid-key" ?
        401
      : modelsStatus;
    const isChatRequest =
      request.method === "POST" && request.url === "/v1/chat/completions";
    response.writeHead(
      isModelsRequest ? status
      : isChatRequest ? 200
      : 404,
      {
        "Content-Type": "application/json",
      },
    );
    response.end(
      JSON.stringify(
        isModelsRequest ? modelsResponse
        : isChatRequest ?
          {
            usage: { cost: 0.03 },
            choices: [{ message: { content: "Reply" } }],
          }
        : { error: "Unknown endpoint" },
      ),
    );
  });
  await new Promise<void>((resolve) =>
    providerServer.listen(0, "127.0.0.1", resolve),
  );
  const address = providerServer.address();
  if (!address || typeof address === "string")
    throw new Error("Missing provider port");
  const credential = {
    name: "custom-credential",
    provider: "Custom",
    providerName: "Custom CLI provider",
    endpoint: `http://127.0.0.1:${address.port}/v1/chat/completions`,
    apiKey: "custom-test-key",
  } satisfies LLMCred;
  const config = {
    id: "nested-llm-provider",
    llmCredentials: [credential],
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  let deployment: TestDeployment | undefined;
  try {
    deployment = await createTestDeployment({
      configPath,
      configId: config.id,
      users: [
        { key: "admin", type: "admin" },
        { key: "reader", type: "default" },
        { key: "firstVisitor", type: "public" },
        { key: "secondVisitor", type: "public" },
      ],
      logPath: test.info().outputPath("deployment.log"),
    });
    const state = await deployment.connectStateAs("admin");
    const { syncSchema } = deployment;
    const syncCredentials = async (
      llmCredentials: SchemaConfig["llmCredentials"],
      accessControl?: SchemaConfig["accessControl"],
    ) => {
      writeFileSync(
        join(configPath, "index.js"),
        `module.exports = ${JSON.stringify({ ...config, llmCredentials, accessControl })};`,
      );
      await syncSchema();
    };
    const providerFilter = { id: credential.providerName };
    expect(await state.db.llm_providers!.findOne(providerFilter)).toMatchObject(
      { id: credential.providerName, api_url: credential.endpoint },
    );
    const original = await state.db.llm_credentials!.findOne({
      name: credential.name,
    });
    expect(original).toMatchObject({
      name: credential.name,
      provider_id: credential.providerName,
    });
    expect(
      await state.db.llm_models!.find(
        { provider_id: credential.providerName },
        { select: { name: 1, context_length: 1 }, orderBy: { name: 1 } },
      ),
    ).toEqual([
      { name: "custom-model", context_length: 0 },
      { name: "custom-model-with-context", context_length: 32768 },
    ]);
    expect(requests).toEqual([
      { url: "/v1/models", authorization: "Bearer custom-test-key" },
    ]);
    await deployment.syncSchema();
    expect(requests).toHaveLength(1);
    expect(await state.db.llm_providers!.count(providerFilter)).toBe(1);
    expect(await state.db.llm_credentials!.count({})).toBe(1);
    const updatedCredential = {
      ...credential,
      apiKey: "replacement-key",
      providerOptions: { api_docs_url: "https://example.com/docs" },
      models: [{ name: "configured-model", context_length: 128000 }],
    } satisfies LLMCred;
    await syncCredentials([updatedCredential]);
    await deployment.syncSchema();
    expect(await state.db.llm_providers!.findOne(providerFilter)).toMatchObject(
      {
        api_docs_url: updatedCredential.providerOptions.api_docs_url,
      },
    );
    expect(
      await state.db.llm_models!.findOne({
        provider_id: credential.providerName,
        name: "configured-model",
      }),
    ).toMatchObject({ context_length: 128000 });
    expect(requests.at(-1)).toEqual({
      url: "/v1/models",
      authorization: "Bearer replacement-key",
    });
    expect(requests).toHaveLength(2);
    /* A name-only definition and another model's metadata must preserve stored fields. */
    await syncCredentials([
      {
        ...updatedCredential,
        models: [{ name: "configured-model" }],
      },
    ]);
    await syncCredentials([
      {
        ...updatedCredential,
        models: [
          { name: "custom-model", context_length: 1024 },
          { name: "configured-model", mcp_tool_support: true },
        ],
      },
    ]);
    expect(
      await state.db.llm_models!.findOne({
        provider_id: credential.providerName,
        name: "configured-model",
      }),
    ).toMatchObject({ context_length: 128000, mcp_tool_support: true });
    await syncCredentials([credential]);
    expect(
      await state.db.llm_credentials!.findOne({ name: credential.name }),
    ).toMatchObject({
      id: original?.id,
      provider_id: credential.providerName,
    });

    if (!original) throw new Error("Configured credential is missing");
    await state.sql!(
      "UPDATE llm_credentials SET name = NULL WHERE id = ${id}",
      {
        id: original.id,
      },
    );
    await state.db.llm_credentials!.insert({
      name: "manual",
      provider_id: credential.providerName,
      api_key: credential.apiKey,
      user_id: original.user_id,
    });
    const unnamedCredential = { ...credential, name: undefined };
    await syncCredentials([unnamedCredential]);
    const requestCount = requests.length;
    await deployment.syncSchema();
    expect(requests).toHaveLength(requestCount);
    expect(
      await state.db.llm_credentials!.findOne({
        name: credential.providerName,
      }),
    ).toMatchObject({ id: original.id });
    expect(await state.db.llm_credentials!.count({})).toBe(2);

    /* Cached models must not bypass credential checks or trigger chat requests. */
    modelsStatus = 401;
    await expect(
      state.db.llm_credentials!.update(
        { id: original.id },
        { api_key: "invalid-key" },
      ),
    ).rejects.toBeDefined();
    expect(requests.at(-1)).toEqual({
      url: "/v1/models",
      authorization: "Bearer invalid-key",
    });
    modelsStatus = 200;
    for (const malformedResponse of [{}, { data: [{}] }]) {
      modelsResponse = malformedResponse;
      await expect(
        state.db.llm_credentials!.update(
          { id: original.id },
          { api_key: "malformed-response-key" },
        ),
      ).rejects.toBeDefined();
    }
    expect(
      await state.sql!(
        "SELECT api_key FROM llm_credentials WHERE id = ${id}",
        { id: original.id },
        { returnType: "rows" },
      ),
    ).toEqual([{ api_key: credential.apiKey }]);
    expect(requests.every(({ url }) => url === "/v1/models")).toBe(true);

    /* Opening Ask LLM must recover after the cached model catalogue is cleared. */
    modelsResponse = { data: [{ id: "refetched-model" }] };
    await state.sql!("TRUNCATE llm_models CASCADE");
    const connection = await state.db.connections!.findOne({ name: config.id });
    if (!connection) throw new Error("Configured connection is missing");
    const requestsBeforeChat = requests.length;
    const chat = await state.db.llm_chats!.insert(
      { user_id: original.user_id, connection_id: connection.id },
      { returning: "*" },
    );
    if (!chat.model) throw new Error("Chat model was not populated");
    expect(
      await state.db.llm_models!.findOne({ id: chat.model }),
    ).toMatchObject({
      name: "refetched-model",
      provider_id: credential.providerName,
    });
    expect(requests.slice(requestsBeforeChat)).toEqual([
      { url: "/v1/models", authorization: "Bearer custom-test-key" },
    ]);
    await state.db.llm_chats!.insert({
      user_id: original.user_id,
      connection_id: connection.id,
    });
    expect(requests).toHaveLength(requestsBeforeChat + 1);

    /* Manual fetching discovers newly available models and preserves saved metadata. */
    const savedMetadata = {
      context_length: 64000,
      mcp_tool_support: true,
      pricing_info: { input: 1, output: 2 },
    };
    await state.db.llm_models!.update({ id: chat.model }, savedMetadata);
    modelsResponse = {
      data: [{ id: "refetched-model" }, { id: "available-later" }],
    };
    const requestsBeforeFetch = requests.length;
    await state.methods!.fetchModels!();
    expect(requests.slice(requestsBeforeFetch)).toEqual([
      { url: "/v1/models", authorization: "Bearer custom-test-key" },
      { url: "/v1/models", authorization: "Bearer custom-test-key" },
    ]);
    expect(
      await state.db.llm_models!.findOne({ id: chat.model }),
    ).toMatchObject(savedMetadata);
    expect(
      await state.db.llm_models!.count({
        provider_id: credential.providerName,
      }),
    ).toBe(2);
    expect(
      await state.db.llm_models!.findOne({
        provider_id: credential.providerName,
        name: "available-later",
      }),
    ).toBeTruthy();

    /* Mix built-in and custom credentials, including two keys for the same provider. */
    await state.db.llm_providers!.update(
      { id: "Ollama" },
      { api_url: credential.endpoint },
    );
    const localKey = {
      provider: "Ollama",
      apiKey: "local-key",
      isDefault: true,
    } satisfies LLMCred;
    const secondKey = {
      ...credential,
      name: "second-key",
      apiKey: "second-api-key",
      providerOptions: { api_docs_url: "https://example.com/updated-docs" },
    } satisfies LLMCred;
    await syncCredentials([localKey, unnamedCredential, secondKey]);
    const getSavedKeys = () =>
      state.sql!(
        "SELECT name, api_key, is_default FROM llm_credentials ORDER BY name",
        {},
        { returnType: "rows" },
      );
    const savedKeys = await getSavedKeys();
    expect(savedKeys).toEqual([
      {
        name: credential.providerName,
        api_key: credential.apiKey,
        is_default: false,
      },
      { name: localKey.provider, api_key: localKey.apiKey, is_default: true },
      { name: "manual", api_key: credential.apiKey, is_default: false },
      { name: secondKey.name, api_key: secondKey.apiKey, is_default: false },
    ]);
    const requestsAfterSync = requests.length;
    await syncCredentials([secondKey, localKey, unnamedCredential]);
    expect(requests).toHaveLength(requestsAfterSync);

    await expect(
      syncCredentials([localKey, { ...localKey, name: localKey.provider }]),
    ).rejects.toMatchObject({
      error: expect.stringContaining("Duplicate LLM credential name"),
    });
    await expect(
      syncCredentials([
        {
          ...unnamedCredential,
          providerOptions: { api_docs_url: "https://example.com/other-docs" },
        },
        secondKey,
      ]),
    ).rejects.toMatchObject({
      error: expect.stringContaining("Conflicting providerOptions"),
    });

    const builtIn = await state.db.llm_providers!.findOne({ id: "OpenAI" });
    await expect(
      syncCredentials([
        { ...secondKey, providerName: "OpenAI" },
        { provider: "OpenAI", apiKey: "built-in-test-key" },
      ]),
    ).rejects.toMatchObject({ error: expect.stringContaining("reserved") });
    expect(await state.db.llm_providers!.findOne({ id: "OpenAI" })).toEqual(
      builtIn,
    );
    expect(requests).toHaveLength(requestsAfterSync);

    /* A failed second key rolls back the first key rotation. */
    await expect(
      syncCredentials([
        { ...secondKey, apiKey: "rotated-key" },
        { ...localKey, apiKey: "invalid-key" },
      ]),
    ).rejects.toBeDefined();
    expect(await getSavedKeys()).toEqual(savedKeys);
    await syncCredentials(undefined);
    expect(await getSavedKeys()).toEqual(savedKeys);
    await syncCredentials([
      { ...secondKey, isDefault: true },
      { ...localKey, isDefault: false },
    ]);
    expect(
      await state.db.llm_credentials!.findOne({ is_default: true }),
    ).toMatchObject({
      name: secondKey.name,
    });

    /* A chat must send only the granted key and count its requests against that rule. */
    const prompt = await state.db.llm_prompts!.insert(
      {
        name: "Reader prompt",
        prompt: "Answer briefly",
        user_id: original.user_id,
      },
      { returning: "*" },
    );
    await syncCredentials(
      [{ ...unnamedCredential, isDefault: true }, secondKey],
      ["default", "public"].map((userType) => ({
        userTypes: [userType],
        dbPermissions: { type: "Custom", customTables: [] },
        llm_budget: { amount_usd: 0.06, interval: "90 minutes" },
        allowedCredentials: [secondKey.name],
        allowedPrompts: [prompt.name],
      })),
    );
    const reader = await deployment.connectStateAs("reader");
    const readerId = reader.auth.user?.id;
    if (!readerId) throw new Error("Missing reader");
    const readerChat = await reader.db.llm_chats!.insert(
      {
        connection_id: connection.id,
        llm_prompt_id: prompt.id,
        user_id: readerId,
      },
      { returning: "*" },
    );
    const sendMessage = (chatId = readerChat.id, client = reader) =>
      client.methods!.askLLM!({
        chatId,
        connectionId: connection.id,
        schema: "public",
        type: "new-message",
        userMessage: [{ type: "text", text: "Hello" }],
      });
    const beforeChat = requests.length;
    await sendMessage();
    expect(requests.slice(beforeChat)).toEqual([
      {
        url: "/v1/chat/completions",
        authorization: `Bearer ${secondKey.apiKey}`,
      },
    ]);
    /* A different key and concurrent chats share the remaining three cents. */
    const credentialGrants =
      await state.db.access_control_llm_credentials!.find({
        $existsJoined: {
          access_control: {
            $existsJoined: {
              access_control_user_types: { user_type: "default" },
            },
          },
        },
      });
    for (const { access_control_id, credential_id } of credentialGrants) {
      await state.methods!.updateAccessRule!({
        accessControlId: access_control_id,
        credentials: {
          add: [{ credential_id: original.id }],
          remove: [{ credential_id }],
        },
      });
    }
    const otherChat = await reader.db.llm_chats!.insert(
      {
        connection_id: connection.id,
        llm_prompt_id: prompt.id,
        user_id: readerId,
      },
      { returning: "*" },
    );
    await Promise.all([sendMessage(), sendMessage(otherChat.id)]);
    expect(requests.slice(beforeChat + 1)).toEqual([
      {
        url: "/v1/chat/completions",
        authorization: `Bearer ${unnamedCredential.apiKey}`,
      },
    ]);
    expect(JSON.stringify(await reader.db.llm_messages!.find({}))).toContain(
      "LLM budget reached",
    );
    await state.db.llm_chats!.delete({ id: otherChat.id });
    await sendMessage();
    expect(requests).toHaveLength(beforeChat + 2);
    await state.sql!(
      "UPDATE llm_usage SET charged_at = now() - interval '91 minutes' WHERE user_id = $1",
      [readerId],
    );
    await sendMessage();
    expect(requests).toHaveLength(beforeChat + 3);
    await reader.db.llm_chats!.update(
      { id: readerChat.id },
      { llm_prompt_id: null },
    );
    await expect(sendMessage()).rejects.toBeDefined();
    expect(requests).toHaveLength(beforeChat + 3);

    /* Public sessions on this IP share spend, independently of the signed-in reader. */
    const beforePublicChats = requests.length;
    for (const visitorKey of ["firstVisitor", "secondVisitor"] as const) {
      const visitor = await deployment.connectStateAs(visitorKey);
      const publicChat = await visitor.db.llm_chats!.insert(
        {
          connection_id: connection.id,
          llm_prompt_id: prompt.id,
          user_id: visitor.auth.user!.id,
        },
        { returning: "*" },
      );
      await sendMessage(publicChat.id, visitor);
      await sendMessage(publicChat.id, visitor);
      expect(requests).toHaveLength(beforePublicChats + 2);
      if (visitorKey === "firstVisitor") {
        expect(
          await state.sql!(
            "SELECT count(*)::int FROM llm_usage WHERE user_id = $1 AND public_ip IS NOT NULL",
            [publicChat.user_id],
            { returnType: "value" },
          ),
        ).toBe(2);
        /* The next visitor still shares the IP budget after this user is deleted. */
        await state.db.users!.delete({ id: publicChat.user_id });
      }
    }
  } finally {
    await deployment?.dispose();
    await new Promise<void>((resolve, reject) =>
      providerServer.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("LLM credential checks fetch models with provider-specific URLs, headers and rankings", async () => {
  const nativeModelName = `gpt-6-${DEFAULT_AGENT_MODEL}`;
  const catalogModel = {
    tool_call: true,
    limit: { context: 1000000, output: 128000 },
    cost: {
      input: 1,
      output: 5,
      cache_read: 0.1,
      cache_write: 1.25,
      tiers: [
        {
          tier: { type: "context", size: 272000 },
          input: 2,
          output: 7.5,
          cache_read: 0.2,
          cache_write: 2.5,
        },
      ],
    },
  };
  const catalogNames = [nativeModelName, "gpt-6.2-sol", "catalog-only"];
  const catalogHeaders: IncomingHttpHeaders[] = [];
  let catalogStatus = 200;
  const openAIModelMetadata = {
    created: 1700000000,
  };
  const modelCreated = new Date(
    openAIModelMetadata.created * 1_000,
  ).toISOString();
  const newlyDeprecatedModel = {
    id: "test-model",
    shutdown_date: "2099-01-01",
    created: openAIModelMetadata.created + 1,
  };
  const sayGMModelsPath = "/v1/models?api_shape=chat.completions";
  const requests: {
    url: string | undefined;
    method: string | undefined;
    headers: IncomingHttpHeaders;
  }[] = [];
  const openRouterModel = {
    id: `~openai/gpt-${DEFAULT_AGENT_MODEL}-latest`,
    canonical_slug: "openai/unavailable-native-model",
    created: 1700000000,
    context_length: 128000,
    architecture: {
      input_modalities: ["text"],
      output_modalities: ["text"],
      tokenizer: "GPT",
      instruct_type: null,
    },
    supported_parameters: ["tools"],
    pricing: { prompt: "0.000001", completion: "0.000002" },
    top_provider: { max_completion_tokens: 16000 },
  };
  const providerServer = createHttpServer((request, response) => {
    request.resume();
    if (request.url === "/catalog") {
      catalogHeaders.push(request.headers);
      response.writeHead(catalogStatus, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          openai: {
            models: Object.fromEntries(
              catalogNames.map((id) => [id, { ...catalogModel, id }]),
            ),
          },
        }),
      );
      return;
    }
    requests.push({
      url: request.url,
      method: request.method,
      headers: request.headers,
    });
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify(
        request.url === "/api/v1/models/user" ?
          {
            data: [
              openRouterModel,
              {
                ...openRouterModel,
                id: `openai/gpt-6-${DEFAULT_AGENT_MODEL}`,
                top_provider: { max_completion_tokens: null },
              },
              { ...openRouterModel, id: "qwen/qwen3.5-397b-a17b" },
            ],
          }
        : request.url === sayGMModelsPath ?
          {
            data: [
              {
                id: "chat-model",
                available: true,
                capabilities: { tools: true },
                pricing: {
                  unit: "ndollars_per_mtok",
                  dimensions: {
                    input_per_mtok_ndollars: 500_000_000,
                    output_per_mtok_ndollars: 2_000_000_000,
                  },
                },
              },
              { id: "gpt-6.2-sol", available: true },
              { id: "upcoming-model", available: false },
            ],
          }
        : request.url?.startsWith("/v1beta/models") ?
          { models: [{ name: "models/test-model", inputTokenLimit: 32768 }] }
        : request.headers.authorization === "Bearer overridden-key" ?
          { data: [newlyDeprecatedModel] }
        : {
            data: [
              { id: "test-model", ...openAIModelMetadata, shutdown_date: null },
              { id: `gpt-6-${DEFAULT_AGENT_MODEL}`, ...openAIModelMetadata },
              { id: "gpt-6.2-sol" },
              { id: "upcoming-shutdown", shutdown_date: "2099-01-01" },
              { id: "already-shut-down", shutdown_date: "2000-01-01" },
            ],
          },
      ),
    );
  });
  await new Promise<void>((resolve) =>
    providerServer.listen(0, "127.0.0.1", resolve),
  );
  const address = providerServer.address();
  if (!address || typeof address === "string")
    throw new Error("Missing provider port");
  const providerUrl = `http://127.0.0.1:${address.port}`;
  const config = { id: "llm-model-checks" };
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  redirectConfigTestFetch(configPath, {
    "https://api.openai.com/v1/models": `${providerUrl}/v1/models`,
    "https://models.dev/api.json": `${providerUrl}/catalog`,
  });
  let deployment: TestDeployment | undefined;
  try {
    deployment = await createTestDeployment({
      configId: config.id,
      configPath,
      logPath: test.info().outputPath("deployment.log"),
    });
    const state = await deployment.connectStateAs("admin");
    const nativeModelFilter = {
      provider_id: "OpenAI",
      name: nativeModelName,
    };
    expect(await state.db.llm_models!.count({ provider_id: "OpenAI" })).toBe(0);
    const savedMetadata = {
      context_length: 64000,
      mcp_tool_support: true,
      pricing_info: { input: 1, output: 2 },
    };
    await state.db.llm_models!.insert({
      ...nativeModelFilter,
      ...savedMetadata,
      chat_suitability_rank: null,
      agent_suitability_rank: null,
    });
    const catalogModelFilter = { provider_id: "OpenAI", name: "gpt-6.2-sol" };
    await state.db.llm_models!.insert(catalogModelFilter);
    /* Refresh catalog metadata while keeping ranks the catalog cannot supply. */
    await state.db.llm_models!.insertMany([
      {
        provider_id: "SayGM",
        name: "chat-model",
        chat_suitability_rank: 4,
        agent_suitability_rank: 5,
      },
      {
        provider_id: "SayGM",
        name: "gpt-6.2-sol",
        agent_suitability_rank: 6,
      },
    ]);
    for (const provider of [
      {
        id: "OpenAI",
        apiPath: "/v1/chat/completions",
        modelsPath: "/v1/models",
        headers: { authorization: "Bearer test-key" },
      },
      {
        id: "Anthropic",
        apiPath: "/v1/messages",
        modelsPath: "/v1/models",
        headers: { "x-api-key": "test-key", "anthropic-version": "2023-06-01" },
      },
      {
        id: "Google",
        apiPath: "/v1beta/models/$MODEL:generateContent?key=$KEY",
        modelsPath: "/v1beta/models?key=test-key",
        headers: {},
      },
      {
        id: "OpenRouter",
        apiPath: "/api/v1/chat/completions",
        modelsPath: "/api/v1/models/user",
        headers: { authorization: "Bearer test-key" },
      },
      {
        id: "SayGM",
        apiPath: "/v1/chat/completions",
        modelsPath: sayGMModelsPath,
        headers: { authorization: "Bearer test-key" },
      },
      {
        id: "Prostgles",
        apiPath: "/api/v1",
        modelsPath: "/api/v1/models",
        headers: { authorization: "Bearer test-key" },
      },
      {
        id: "Ollama",
        apiPath: "/v1/chat/completions",
        modelsPath: "/v1/models",
        headers: { authorization: "Bearer test-key" },
      },
      {
        id: "Hetzner",
        apiPath: "/api/v1/chat/completions",
        modelsPath: "/api/v1/models",
        headers: { authorization: "Bearer test-key" },
      },
    ]) {
      await state.db.llm_providers!.update(
        { id: provider.id },
        {
          api_url:
            (provider.id === "OpenAI" ?
              "https://api.openai.com"
            : providerUrl) + provider.apiPath,
          extra_headers: {
            "x-provider": "provider-header",
            "x-shared": "provider-value",
          },
        },
      );
      await state.db.llm_credentials!.insert({
        provider_id: provider.id,
        user_id: state.auth.user!.id,
        api_key: "test-key",
        extra_headers: {
          "x-credential": "credential-header",
          "x-shared": "credential-value",
        },
      });
      expect(requests.splice(0)).toMatchObject([
        {
          url: provider.modelsPath,
          method: "GET",
          headers: {
            ...provider.headers,
            "x-provider": "provider-header",
            "x-credential": "credential-header",
            "x-shared": "credential-value",
          },
        },
      ]);
    }
    expect(
      await state.db.llm_models!.find(
        { provider_id: "SayGM" },
        { orderBy: { name: 1 } },
      ),
    ).toMatchObject([
      {
        name: "chat-model",
        chat_suitability_rank: 4,
        agent_suitability_rank: 5,
        mcp_tool_support: true,
        pricing_info: { input: 0.5, output: 2 },
      },
      {
        name: "gpt-6.2-sol",
        chat_suitability_rank: 2,
        agent_suitability_rank: 6,
      },
    ]);
    expect(
      await state.db.llm_models!.findOne({
        provider_id: "Google",
        name: "test-model",
      }),
    ).toMatchObject({ context_length: 32768 });
    expect(
      await state.db.llm_models!.count({
        provider_id: "OpenAI",
        name: { $in: ["test-model", nativeModelFilter.name] },
        model_created: modelCreated,
      }),
    ).toBe(2);
    expect(
      await state.db.llm_models!.count({
        provider_id: "OpenAI",
        name: { $in: ["upcoming-shutdown", "already-shut-down"] },
      }),
    ).toBe(0);
    /* Refresh provider metadata and ranks while keeping locally configured values. */
    expect(await state.db.llm_models!.findOne(nativeModelFilter)).toMatchObject(
      {
        ...savedMetadata,
        chat_suitability_rank: 0,
        agent_suitability_rank:
          AGENTIC_MODEL_RANKING.indexOf(DEFAULT_AGENT_MODEL),
      },
    );
    const importedModel =
      await state.db.llm_models!.findOne(catalogModelFilter);
    if (!importedModel) throw new Error("Missing imported OpenAI model");
    expect(importedModel).toMatchObject({
      chat_suitability_rank: 2,
      mcp_tool_support: true,
      context_length: catalogModel.limit.context,
      max_completion_tokens: catalogModel.limit.output,
      pricing_info: {
        input: 1,
        output: 5,
        cachedInput: 0.1,
        cachedOutput: 1.25,
        threshold: {
          tokenLimit: 272000,
          input: 2,
          output: 7.5,
          cachedInput: 0.2,
          cachedOutput: 2.5,
        },
      },
    });
    /* Crossing the input threshold changes rates for the entire response. */
    for (const [writes, expectedCost] of [
      [0, 0.2122],
      [2, 0.4219075],
    ] as const) {
      const { cost } = parseOpenAIResponse(
        {
          id: "response",
          status: "completed",
          output: [],
          usage: {
            input_tokens: 272000 + writes,
            output_tokens: 1000,
            total_tokens: 273000 + writes,
            input_tokens_details: {
              cached_tokens: 72000,
              cache_write_tokens: writes,
              cache_write_tokens_details: { ttl_12h_tokens: writes / 2 },
            },
          },
        },
        importedModel,
      );
      expect(cost).toBeCloseTo(expectedCost, 8);
    }
    expect(await state.db.llm_models!.count({ name: "catalog-only" })).toBe(0);
    expect(catalogHeaders).toHaveLength(1);
    expect(catalogHeaders[0]?.authorization).toBeUndefined();
    expect(catalogHeaders[0]?.["x-credential"]).toBeUndefined();

    /* Refresh a catalog price while retaining a limit edited since the last fetch. */
    catalogModel.cost.output = 6;
    catalogModel.limit.context = 2000000;
    await state.db.llm_models!.update(catalogModelFilter, {
      context_length: 12345,
    });
    const openAICredential = { provider_id: "OpenAI" };
    await state.db.llm_credentials!.update(openAICredential, {
      api_key: "refresh-key",
    });
    expect(
      await state.db.llm_models!.findOne(catalogModelFilter),
    ).toMatchObject({
      context_length: 12345,
      pricing_info: { output: 6 },
    });
    expect(await state.db.llm_models!.findOne(nativeModelFilter)).toMatchObject(
      savedMetadata,
    );
    catalogStatus = 503;
    await state.db.llm_credentials!.update(openAICredential, {
      api_key: "offline-catalog-key",
    });
    expect(
      await state.db.llm_models!.findOne(catalogModelFilter),
    ).toMatchObject({
      mcp_tool_support: true,
      pricing_info: { output: 6 },
    });
    expect(requests.splice(0)).toHaveLength(2);
    await state.db.llm_credentials!.update(
      { provider_id: "OpenAI" },
      {
        extra_headers: { authorization: "Bearer overridden-key" },
      },
    );
    expect(requests.splice(0)).toMatchObject([
      {
        url: "/v1/models",
        headers: { authorization: "Bearer overridden-key" },
      },
    ]);
    /* An all-deprecated listing leaves previously imported models intact. */
    expect(
      await state.db.llm_models!.count({
        provider_id: "OpenAI",
        name: "test-model",
        model_created: modelCreated,
      }),
    ).toBe(1);
    expect(
      await state.db.llm_models!.findOne({
        provider_id: "OpenRouter",
        name: openRouterModel.id,
      }),
    ).toMatchObject({
      context_length: 128000,
      max_completion_tokens: 16000,
      extra_body: { max_tokens: 9000 },
      mcp_tool_support: true,
      pricing_info: { input: 1, output: 2, cachedInput: 0, cachedOutput: 0 },
      chat_suitability_rank: 0,
      agent_suitability_rank:
        AGENTIC_MODEL_RANKING.indexOf(DEFAULT_AGENT_MODEL),
    });
    /* Prefer OpenRouter's latest alias, while models without an alias still rank. */
    expect(
      await state.db.llm_models!.findOne({
        provider_id: "OpenRouter",
        name: `openai/gpt-6-${DEFAULT_AGENT_MODEL}`,
      }),
    ).toMatchObject({
      chat_suitability_rank: null,
      agent_suitability_rank: null,
      max_completion_tokens: 0,
      extra_body: null,
    });
    expect(
      await state.db.llm_models!.findOne({
        provider_id: "OpenRouter",
        name: "qwen/qwen3.5-397b-a17b",
      }),
    ).toMatchObject({ chat_suitability_rank: 4 });
    expect(
      await state.db.llm_models!.count({ name: "unavailable-native-model" }),
    ).toBe(0);
    expect(
      await state.db.llm_models!.count({
        provider_id: "OpenAI",
        name: openRouterModel.id,
      }),
    ).toBe(0);
  } finally {
    await deployment?.dispose();
    await new Promise<void>((resolve, reject) =>
      providerServer.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("Compose loads custom app settings from .env and applies container overrides", async () => {
  const { saveCliComposeFiles } =
    await import("../../../server/dist/server/src/cli/cliTemplateFiles");
  const appRoot = test.info().outputPath("app");
  await saveCliComposeFiles({ configId: "billing", targetPath: appRoot });
  writeFileSync(
    join(appRoot, ".env"),
    [
      "BILLING_REGION=eu-west-1",
      "NODE_ENV=development",
      "PRGL_PASSWORD=test",
      "PROSTGLES_DOCKER_DB_PASSWORD=test",
    ].join("\n"),
  );
  for (const [uiPort, dockerPort, published, target] of [
    [undefined, undefined, "3004", 3004],
    ["3000", undefined, "3000", 3000],
    [undefined, "3100", "3100", 3004],
    ["3000", "3100", "3100", 3000],
  ] as const) {
    const config = execFileSync(
      "docker",
      ["compose", "config", "--format", "json"],
      {
        cwd: appRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          [envNames.uiPort]: uiPort,
          [envNames.dockerPort]: dockerPort,
        },
      },
    );
    expect(JSON.parse(config)).toMatchObject({
      services: {
        app: {
          environment: {
            BILLING_REGION: "eu-west-1",
            NODE_ENV: "production",
            [envNames.uiPort]: String(target),
          },
          ports: [{ published, target }],
        },
      },
    });
  }
});

test("Compose and the app derive both Docker networks from the instance ID", async () => {
  const { saveCliComposeFiles } =
    await import("../../../server/dist/server/src/cli/cliTemplateFiles");
  const appRoot = test.info().outputPath("app");
  await saveCliComposeFiles({ configId: "billing", targetPath: appRoot });
  for (const [project, configuredInstanceId] of [
    ["billing", ""],
    ["support", ""],
    ["support", "support_CI"],
  ] as const) {
    const instanceId = configuredInstanceId || project;
    const compose = execFileSync(
      "docker",
      ["compose", "-p", project, "config", "--format", "json"],
      {
        cwd: appRoot,
        encoding: "utf8",
        env: {
          ...process.env,
          [envNames.instanceId]: configuredInstanceId,
          [envNames.dockerDbPassword]: "test",
          [envNames.adminPassword]: "test",
        },
      },
    );
    const { networkName, internalNetworkName, mcpHostname } = getDockerRuntime({
      [envNames.isDocker]: "yes",
      [envNames.instanceId]: instanceId,
    });
    expect(networkName).toBe(`${instanceId}-runtime`);
    expect(internalNetworkName).toBe(`${instanceId}-runtime-internal`);
    expect(JSON.parse(compose)).toMatchObject({
      networks: {
        runtime: { name: networkName },
        internal: { name: internalNetworkName, internal: true },
      },
      services: {
        [mcpHostname]: {
          environment: { PROSTGLES_INSTANCE_ID: instanceId },
          networks: { runtime: null, internal: null },
        },
      },
    });
  }
});

test("runs a generated config project with temporary databases and Docker Compose with GlitchTip", async () => {
  test.setTimeout(900_000);

  const serverRoot = resolve(__dirname, "../../../server");
  const testRoot = test.info().outputPath("project");
  mkdirSync(testRoot, { recursive: true });
  writeFileSync(
    join(testRoot, "package.json"),
    JSON.stringify({ private: true }),
  );
  const configId = `compose-${Date.now()}`;
  const appRoot = join(testRoot, configId);
  const packageArchive = join(testRoot, "prostgles.tgz");
  const workflowInputRoot = join(testRoot, "workflow-inputs");
  mkdirSync(workflowInputRoot);
  writeFileSync(join(workflowInputRoot, "receipt.txt"), "selected receipt");
  const serviceContainer = `${configId}-service-my-service`;
  const webSearchContainer = `${configId}-service-web-search-searxng`;
  const freePort = await new Promise<number>((resolvePromise, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a Compose test port."));
        return;
      }
      server.close((error) =>
        error ? reject(error) : resolvePromise(address.port),
      );
    });
  });
  const environment = {
    ...process.env,
    [envNames.dockerPort]: String(freePort),
    [envNames.workflowInputRoot]: workflowInputRoot,
    [envNames.instanceId]: configId,
    [envNames.composeProfiles]: glitchTipServiceName,
    [envNames.glitchTipPort]: "0",
    [envNames.glitchTipUrl]: "https://reports.example.com/errors",
    [envNames.sentryDsn]: "",
    [envNames.dockerSentryDsn]: "",
  };
  const run = (command: string, args: string[], options: RunOptions = {}) =>
    new Promise<{ stderr: string; stdout: string }>(
      (resolvePromise, reject) => {
        const child = spawn(command, args, {
          cwd: options.cwd ?? appRoot,
          env: environment,
          stdio: options.capture ? "pipe" : "inherit",
        });
        let stdout = "";
        let stderr = "";
        child.stdout?.on("data", (chunk: Buffer) => {
          stdout += chunk.toString();
        });
        child.stderr?.on("data", (chunk: Buffer) => {
          stderr += chunk.toString();
        });
        child.once("error", reject);
        child.once("close", (exitCode) => {
          if (exitCode === 0) {
            resolvePromise({ stderr, stdout });
          } else {
            reject(
              new Error(
                `${command} ${args.join(" ")} failed (${exitCode})\n${stderr}${stdout}`,
              ),
            );
          }
        });
      },
    );
  const waitFor = async (
    check: () => Promise<boolean>,
    label: string,
    timeout = 120_000,
  ) => {
    const startedAt = Date.now();
    while (Date.now() - startedAt < timeout) {
      if (await check()) return;
      await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
    }
    throw new Error(`Timed out waiting for ${label}`);
  };

  let composeStarted = false;
  try {
    // Build and install the npm archive used by the generated app.
    await run(
      process.execPath,
      [join(serverRoot, "scripts", "preparePackage.mjs")],
      { cwd: serverRoot },
    );
    await run(
      "npm",
      ["pack", "--ignore-scripts", "--pack-destination", testRoot],
      { capture: true, cwd: serverRoot },
    );
    const packedFileName = readdirSync(testRoot).find((fileName) =>
      fileName.endsWith(".tgz"),
    );
    if (!packedFileName) throw new Error("npm pack did not create an archive.");
    copyFileSync(join(testRoot, packedFileName), packageArchive);

    await run(
      "npm",
      [
        "install",
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        packageArchive,
      ],
      { cwd: testRoot, capture: true },
    );
    // Verify that every service includes its source assets in the package.
    const servicesPath = "src/ServiceManager/services";
    for (const service of readdirSync(join(serverRoot, servicesPath), {
      withFileTypes: true,
    }).filter((entry) => entry.isDirectory())) {
      const srcPath = join(servicesPath, service.name, "src");
      const asset = readdirSync(join(serverRoot, srcPath), {
        withFileTypes: true,
      }).find((entry) => entry.isFile());
      expect(asset, `No files found in ${srcPath}`).toBeDefined();
      const relativePath = join(srcPath, asset!.name);
      expect(
        readFileSync(
          join(testRoot, "node_modules/@prostgles/app", relativePath),
        ),
      ).toEqual(readFileSync(join(serverRoot, relativePath)));
    }
    // Scaffold a CLI app and configure functions backed by both service types.
    await run(
      process.execPath,
      [
        join(
          testRoot,
          "node_modules/@prostgles/app/dist/server/src/cli/cli.js",
        ),
        "create",
        appRoot,
        "--skip-install",
      ],
      { cwd: testRoot },
    );
    /* Reproduce deployments that stage project files as owner-readable only. */
    chmodSync(join(appRoot, "src/services/myService/src/Dockerfile"), 0o600);
    copyFileSync(packageArchive, join(appRoot, "prostgles.tgz"));
    const packageFile = join(appRoot, "package.json");
    const packageConfig = JSON.parse(readFileSync(packageFile, "utf8")) as {
      dependencies: Record<string, string>;
    };
    packageConfig.dependencies["@prostgles/app"] = "file:./prostgles.tgz";
    writeFileSync(packageFile, `${JSON.stringify(packageConfig, null, 2)}\n`);

    await run("npm", ["install", "--no-audit", "--no-fund"], { capture: true });
    const runtimeEnvName = "TEST_APP_RUNTIME_ONLY";
    appendFileSync(join(appRoot, ".env"), `\n${runtimeEnvName}=${configId}\n`);
    writeFileSync(
      join(appRoot, "src/index.ts"),
      `import { createFunctionGroupDefinerWithContext, defineConfig, defineFunction } from "@prostgles/app";
       import type { ProstglesContext } from "@prostgles/app";
       import { services } from "./services/services";

       if (process.env[${JSON.stringify(runtimeEnvName)}] !== ${JSON.stringify(configId)}) {
         throw new Error("The app config requires a runtime environment variable");
       }

       const defineFunctionGroup = createFunctionGroupDefinerWithContext<void, ProstglesContext<typeof services>>();

       export default defineConfig()({
         id: ${JSON.stringify(configId)},
         services,
         llmCredentials: undefined,
         tableConfig: {},
         functions: {
           public: defineFunctionGroup({
             userFilter: {},
             functions: {
               extract: defineFunction({
                 inputSchema: { text: "string" },
                 run: async ({ text }, ctx) => {
                   const data = await ctx.context.startAgent({
                     prompt: "Extract a summary",
                     input: text,
                     outputSchema: { summary: { type: "string" } },
                     autoApproveAllTools: true,
                   });
                   const summary: string = data.summary;
                   // @ts-expect-error Result fields must retain their inferred type.
                   const invalid: number = data.summary;
                   void invalid;
                   return summary;
                 },
               }),
               serviceGreeting: defineFunction({
                 run: async (_, { context }) => {
                   const service = await context.serviceManager.getServiceWithRetries("myService");
                   return await service.endpoints["/hey"](undefined);
                 },
               }),
               webSearch: defineFunction({
                 run: async (_, { context }) => {
                   const service = await context.serviceManager.getServiceWithRetries("webSearchSearxng");
                   const result = await service.endpoints["/search"]({ q: "prostgles", engines: "bing", format: "json" });
                   return "Web search returned " + result.results.length + " results";
                 },
               }),
             },
           }),
         },
         workspaces: [{
           name: "Service workspace",
           layout: {
             id: "root", type: "tab", size: 1, activeTabKey: "web-search",
             items: [{ id: "web-search", type: "item", tableName: null, viewType: "method", size: 1 }],
           },
           windows: [{ id: "web-search", type: "method", method_name: "webSearch", name: "Web search" }],
         }],
       });`,
    );
    writeFileSync(
      join(appRoot, "e2e/tests/admin/workspace.spec.ts"),
      `import { test, expect } from "../fixtures";
       import { defineE2EConfig, openTable, getTableWindow, insertRow,
         clickInsertRow, fillSmartForm, fillSmartFormAndInsert,
         setOrAddWorkspace, getDashboardUtils, type PageWIds,
       } from "@prostgles/app/testing/ui";
       test("admin creates a business workspace using packaged UI helpers", async ({ app }) => {
         const page: PageWIds = app.page;
         for (const helper of [test, expect, openTable, getTableWindow, insertRow,
           clickInsertRow, fillSmartForm, fillSmartFormAndInsert,
           setOrAddWorkspace, getDashboardUtils]) {
           expect(typeof helper).toBe("function");
         }
         expect(defineE2EConfig().testDir).toBe("./tests");
         await app.open();
         await getDashboardUtils(page).openConnection(${JSON.stringify(configId)});
         await setOrAddWorkspace(page, "Review queue");
         await expect(app.page.getByTestId("WorkspaceMenu.list")).toContainText("Review queue");
       });`,
    );
    writeFileSync(
      join(appRoot, "e2e/tests/admin/service.spec.ts"),
      `import { test, expect } from "../fixtures";
       import assert from "node:assert/strict";
       import { setOrAddWorkspace } from "@prostgles/app/testing/ui";
       test("runs configured functions using built-in and app services", async ({ app, deployment }) => {
         const { methods, db: { services } } = await deployment.connectStateAs("admin");
         assert(methods);
         assert(services);
         try {
           // Start the built-in web search service through the state API.
           await methods.toggleService!({ serviceName: "webSearchSearxng", enable: true });
           await expect.poll(async () => await services.findOne({ name: "webSearchSearxng" }))
             .toMatchObject({ status: "running", connection_id: null });
           // Run the configured function view, then verify it survives a reload.
           await app.open();
           await setOrAddWorkspace(app.page, "Service workspace");
           const controls = app.page.getByTestId("W_MethodControls");
           await expect(controls).toBeVisible();
           await controls.getByText("Run", { exact: true }).click();
           await expect(controls).toContainText("Web search returned ");
           await app.page.reload();
           await expect(controls).toBeVisible();
           await controls.getByText("Run", { exact: true }).click();
           await expect(controls).toContainText("Web search returned ");
           // Start the app's custom service and call it through a published function.
           await methods.toggleService!({ serviceName: "myService", enable: true });
           await expect.poll(async () => await services.findOne({ name: "myService" }))
             .toMatchObject({ status: "running" });
           const project = await deployment.connectProjectAs("admin");
           expect(await project.methods!.serviceGreeting!(undefined)).toBe("Hello from myService!");
         } finally {
           // Verify both services can be stopped through the state API.
           for (const serviceName of ["webSearchSearxng", "myService"]) {
             await methods.toggleService!({ serviceName, enable: false });
             await expect.poll(async () => await services.findOne({ name: serviceName }))
               .toMatchObject({ status: "stopped" });
           }
         }
       });`,
    );
    // Run the generated browser tests and verify their recorded artifacts.
    await run("npm", ["run", "test:e2e"], { capture: true });
    const artifacts = readdirSync(join(appRoot, "e2e/test-results"), {
      recursive: true,
    }).map(String);
    expect(artifacts.some((file) => file.endsWith(".webm"))).toBe(true);
    expect(artifacts.some((file) => file.endsWith("trace.zip"))).toBe(true);
    expect(
      readFileSync(join(appRoot, "e2e/playwright-report/index.html"), "utf8"),
    ).toContain("Playwright");
    // Check temporary database startup, dev reload, and shutdown cleanup.
    await checkTemporaryDatabases(appRoot, configId, freePort);

    // Build and start the generated Docker Compose deployment.
    composeStarted = true;
    await run("docker", ["compose", "up", "--detach", "--build"]);
    await waitFor(
      async () =>
        await fetch(`http://127.0.0.1:${freePort}/dbs`)
          .then(async (response) => {
            const body = (await response.json()) as {
              initState?: { state?: string };
            };
            return body.initState?.state === "ok";
          })
          .catch(() => false),
      "the generated app",
    );

    /* The app can run a workflow through the broker with no host Docker socket. */
    const appServerPath = "./node_modules/@prostgles/app/dist/server/src";
    const brokerCheckArgs = [
      "compose",
      "exec",
      "-T",
      COMPOSE_APP_SERVICE_NAME,
      "node",
      "-e",
      `const assert = require("node:assert/strict");
       const { existsSync } = require("node:fs");
       const { callBroker } = require("${appServerPath}/DockerBroker/client");
       const { createContainer } = require("${appServerPath}/McpHub/DockerSandbox/createContainer");
       (async () => {
         assert.equal(existsSync("/var/run/docker.sock"), false);
         await assert.rejects(callBroker("stop", { service: "db" }), /not registered/);
         await assert.rejects(callBroker("sandbox", { files: {}, networkMode: "host" }), /Invalid sandbox/);
         /* A trailing dot keeps BusyBox from appending the runner's DNS search suffix. */
         const files = { Dockerfile: 'FROM busybox:1.37.0\\nCMD ["nslookup", "${COMPOSE_APP_SERVICE_NAME}"]' };
         const job = await createContainer("workflow-check", { files, networkMode: "bridge-internal", memory: "2g" });
         assert.equal(job.exitCode, 0, JSON.stringify(job.log));
         assert.match(job.command, / --memory 2g /);
         const inputJob = {
           files: { Dockerfile: 'FROM busybox:1.37.0\\nCMD ["cat", "/inputs/receipt"]' },
           volumes: [{ host: "/workflow-inputs/receipt.txt", container: "/inputs/receipt", readOnly: true }],
         };
         const receipt = await callBroker("sandbox", inputJob);
         assert.equal(receipt.exitCode, 0, JSON.stringify(receipt.log));
         assert.match(JSON.stringify(receipt.log), /selected receipt/);
         inputJob.volumes[0].host = "/unrelated/receipt.txt";
         await assert.rejects(callBroker("sandbox", inputJob), /Invalid workflow input/);
         const service = "myService";
         try {
           const built = await callBroker("build", { service, options: {} });
           assert.equal(built.exitCode, 0, JSON.stringify(built.log));
           const running = callBroker("run", { service, options: {} });
           const { getDockerRuntime } = require("${appServerPath}/dockerRuntime");
           const { containerName } = getDockerRuntime().getServiceNames(service);
           const ready = async () => {
             for (let i = 0; i < 60; i++) {
               if (await fetch("http://" + containerName + ":8080/health").then(r => r.ok, () => false)) return;
               await new Promise(resolve => setTimeout(resolve, 250));
             }
             throw new Error("Service did not become healthy");
           };
           await Promise.race([ready(), running.then(result => { throw new Error(JSON.stringify(result.log)); })]);
           await callBroker("stop", { service });
           await running;
         } finally { await callBroker("stop", { service }); }
       })().catch(error => { console.error(error); process.exitCode = 1; });`,
    ];
    await run("docker", brokerCheckArgs, { capture: true });

    // Verify the app image includes working PostgreSQL backup/restore tools.
    const backupRestore = await run(
      "docker",
      [
        "compose",
        "exec",
        "--no-TTY",
        "app",
        "sh",
        "-ec",
        `
        for program in psql pg_dump pg_restore pg_dumpall; do
          which "$program"
          "$program" --version
        done
        app_url=$(node -p 'const url = new URL(process.env.${envNames.pgServerUrl}); url.pathname = process.env.${envNames.appDbName}; url.href')
        psql "$app_url" -v ON_ERROR_STOP=1 -c "CREATE TABLE backup_restore_check (value text); INSERT INTO backup_restore_check VALUES ('backup-restored');"
        pg_dump "$app_url" --format=c --table=backup_restore_check --file=/tmp/backup-check.dump
        psql "$app_url" -v ON_ERROR_STOP=1 -c "DROP TABLE backup_restore_check;"
        pg_restore --dbname="$app_url" --exit-on-error /tmp/backup-check.dump
        psql "$app_url" -At -v ON_ERROR_STOP=1 -c "SELECT value FROM backup_restore_check;"
        psql "$app_url" -v ON_ERROR_STOP=1 -c "DROP TABLE backup_restore_check;"
        rm /tmp/backup-check.dump
      `,
      ],
      { capture: true },
    );
    expect(backupRestore.stdout).toContain("backup-restored");

    // Verify the database image supports process and SQL query monitoring.
    const monitoring = await run(
      "docker",
      [
        "compose",
        "exec",
        "--no-TTY",
        "db",
        "sh",
        "-ec",
        `
        ps -eo pid,comm
        top -b -n 1
        psql -U postgres -d prostgles_state -At -v ON_ERROR_STOP=1 -c "SHOW shared_preload_libraries; SHOW max_connections; CREATE EXTENSION IF NOT EXISTS pg_stat_statements; SELECT count(*) FROM pg_stat_statements;"
      `,
      ],
      { capture: true },
    );
    expect(monitoring.stdout).toContain("pg_stat_statements");
    expect(monitoring.stdout.split("\n")).toContain("200");

    await test.step("GlitchTip preserves the tenant DSN across redeploys and records CLI startup errors", async () => {
      const compose = async (...args: string[]) => {
        const { stdout } = await run("docker", ["compose", ...args], {
          capture: true,
        });
        return stdout.trim();
      };
      const readDsn = () =>
        compose(
          "exec",
          "-T",
          COMPOSE_APP_SERVICE_NAME,
          "cat",
          glitchTipDsnPath,
        );
      const dsn = await readDsn();
      const port = String(glitchTipContainerPort);
      expect(new URL(dsn).host).toBe(`${glitchTipServiceName}:${port}`);

      await compose(
        "rm",
        "-sf",
        COMPOSE_APP_SERVICE_NAME,
        glitchTipInitServiceName,
      );
      await compose("up", "--wait", "--no-build", COMPOSE_APP_SERVICE_NAME);
      expect(await readDsn()).toBe(dsn);

      /* Fail a second CLI process without changing the running app's database. */
      await expect(
        compose(
          "exec",
          "-T",
          "-e",
          `${envNames.pgServerUrl}=`,
          COMPOSE_APP_SERVICE_NAME,
          "npm",
          "start",
        ),
      ).rejects.toThrow(`${envNames.pgServerUrl} is required`);

      const token = getConfigEnvironment(appRoot)[envNames.glitchTipAuthToken];
      if (!token) {
        throw new Error(`Missing ${envNames.glitchTipAuthToken}`);
      }
      const host = await compose("port", glitchTipServiceName, port);
      const issuesUrl = new URL(
        `http://${host}/api/0/projects/${configId}/${configId}/issues/`,
      );
      expect(issuesUrl.hostname).toBe("127.0.0.1");
      await expect
        .poll(
          async (): Promise<unknown> => {
            const response = await fetch(issuesUrl, {
              headers: { Authorization: `Bearer ${token}` },
            });
            expect(
              response.ok,
              `Issue search failed with ${response.status}`,
            ).toBe(true);
            return response.json();
          },
          { timeout: 120_000 },
        )
        .toContainEqual(
          expect.objectContaining({
            title: expect.stringContaining("startup"),
          }),
        );
    });
  } catch (error) {
    if (composeStarted) {
      await run("docker", ["compose", "logs", "--no-color"]).catch(
        () => undefined,
      );
    }
    throw error;
  } finally {
    await run(
      "docker",
      ["rm", "--force", serviceContainer, webSearchContainer],
      {
        capture: true,
      },
    ).catch(() => undefined);
    if (composeStarted) {
      await run("docker", [
        "compose",
        "down",
        "--volumes",
        "--rmi",
        "local",
        "--remove-orphans",
      ]).catch(() => undefined);
    }
    const brokerServiceImage = getDockerRuntime({
      ...environment,
      [envNames.brokerProcess]: "yes",
    }).getServiceNames("myService").imageName;
    await run(
      "docker",
      ["image", "rm", serviceContainer, webSearchContainer, brokerServiceImage],
      { capture: true },
    ).catch(() => undefined);
    rmSync(testRoot, { force: true, recursive: true });
  }
});

const checkTemporaryDatabases = async (
  appRoot: string,
  configId: string,
  port: number,
) => {
  const { createTestDeployment } = createRequire(join(appRoot, "package.json"))(
    "@prostgles/app/testing",
  ) as typeof import("../../../server/dist/server/src/testing");
  const deployment = await createTestDeployment({
    configId,
    configPath: appRoot,
    logPath: test.info().outputPath("deployment.log"),
  });
  try {
    await checkConfiguredLlmCredential(appRoot, deployment);
  } finally {
    await deployment.dispose();
  }
  expect(readFileSync(deployment.databaseLogPath, "utf8")).toContain(
    "database system is shut down",
  );

  const sourcePath = join(appRoot, "src/index.ts");
  const source = readFileSync(sourcePath, "utf8");
  const envPath = join(appRoot, ".env");
  const environment = readFileSync(envPath, "utf8");
  writeFileSync(
    envPath,
    `${environment}\nPROSTGLES_PG_SERVER_URL=invalid\nPROSTGLES_STATE_DB_NAME=invalid\nPROSTGLES_APP_DB_NAME=invalid\n`,
  );
  try {
    for (const mode of ["dev", "start"] as const) {
      const child = spawn("npm", ["run", mode, "--", "--temp-db"], {
        cwd: appRoot,
        detached: true,
        env: {
          ...process.env,
          [envNames.uiPort]: String(port),
          [envNames.pgServerUrl]: "invalid",
          [envNames.appPgServerUrl]: "invalid",
          [envNames.stateDbName]: "invalid",
          [envNames.appDbName]: "invalid",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let logs = "";
      const isReady = () => {
        if (child.exitCode !== null) throw new Error(logs.slice(-4000));
        return logs.includes("Server started");
      };
      child.stdout.on("data", (chunk) => {
        logs += chunk.toString();
      });
      child.stderr.on("data", (chunk) => {
        logs += chunk.toString();
      });
      const exited = new Promise<void>((resolve) =>
        child.once("exit", () => resolve()),
      );
      const containers = () => {
        const result = spawnSync(
          "docker",
          [
            "ps",
            "-aq",
            "--filter",
            `name=prostgles-test-${configId.slice(0, 20)}`,
          ],
          { encoding: "utf8" },
        );
        expect(result.status).toBe(0);
        return result.stdout.trim();
      };
      try {
        await expect.poll(isReady, { timeout: 90_000 }).toBe(true);
        const container = containers();
        expect(container).not.toBe("");
        if (mode === "dev") {
          logs = "";
          writeFileSync(
            sourcePath,
            `${source}\nconsole.log("TEMP_RELOADED");\n`,
          );
          await expect.poll(isReady, { timeout: 60_000 }).toBe(true);
          expect(logs).toContain("TEMP_RELOADED");
          expect(containers()).toBe(container);
        }
      } finally {
        if (child.pid && child.exitCode === null)
          process.kill(-child.pid, "SIGTERM");
        await exited;
        writeFileSync(test.info().outputPath(`${mode}.log`), logs);
        writeFileSync(sourcePath, source);
        await expect.poll(containers, { timeout: 30_000 }).toBe("");
      }
    }
    const logDirectory = join(appRoot, ".prostgles/test-logs");
    const databaseLogs = readdirSync(logDirectory).filter((name) =>
      name.endsWith(".postgres.log"),
    );
    expect(databaseLogs).toHaveLength(2);
    for (const name of databaseLogs) {
      copyFileSync(join(logDirectory, name), test.info().outputPath(name));
      expect(readFileSync(join(logDirectory, name), "utf8")).toContain(
        "database system is shut down",
      );
    }
  } finally {
    writeFileSync(envPath, environment);
  }
};

const checkConfiguredLlmCredential = async (
  appRoot: string,
  deployment: TestDeployment,
) => {
  const state = await deployment.connectStateAs("admin");
  const sourcePath = join(appRoot, "src/index.ts");
  const source = readFileSync(sourcePath, "utf8");
  const credentialsLine =
    'llmCredentials: [{ provider: "OpenAI", name: "cli-test", apiKey: "cli-test-key" }],';
  const getCredentials = () =>
    state.sql!(
      "SELECT provider_id, name, api_key FROM llm_credentials ORDER BY id",
      {},
      { returnType: "rows" },
    );
  const initial = [
    {
      provider_id: "OpenAI",
      name: "cli-test",
      api_key: "cli-test-key",
    },
  ];
  const sync = async (replacement: string) => {
    writeFileSync(
      sourcePath,
      source.replace("llmCredentials: undefined,", replacement),
    );
    await deployment.syncSchema();
  };
  const provider = createHttpServer((request, response) => {
    if (request.method !== "GET" || request.url !== "/v1/models") {
      response.writeHead(404).end();
    } else if (request.headers.authorization === "Bearer invalid-key") {
      response.writeHead(401).end("Invalid API key");
    } else {
      response.end(JSON.stringify({ data: [] }));
    }
  });
  try {
    await new Promise<void>((resolve) =>
      provider.listen(0, "127.0.0.1", resolve),
    );
    const address = provider.address();
    if (!address || typeof address === "string")
      throw new Error("Missing provider port");
    expect(await getCredentials()).toEqual([]);
    await state.sql!(
      "UPDATE llm_providers SET api_url = ${url} WHERE id = 'OpenAI'",
      { url: `http://127.0.0.1:${address.port}/v1/chat/completions` },
    );
    await sync(credentialsLine);
    expect(await getCredentials()).toEqual(initial);
    await expect(
      sync(credentialsLine.replace("cli-test-key", "invalid-key")),
    ).rejects.toBeDefined();
    expect(await getCredentials()).toEqual(initial);
    await sync(credentialsLine.replace("cli-test-key", "replacement-key"));
    expect(await getCredentials()).toEqual([
      { ...initial[0], api_key: "replacement-key" },
    ]);
    await sync("");
    expect(await getCredentials()).toEqual([
      { ...initial[0], api_key: "replacement-key" },
    ]);
  } finally {
    await provider[Symbol.asyncDispose]();
    writeFileSync(sourcePath, source);
    state.disconnect();
  }
};
