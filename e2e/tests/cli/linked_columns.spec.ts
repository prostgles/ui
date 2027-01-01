import * as assert from "node:assert/strict";
import { appendFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { ROW_ACTIONS_COLUMN } from "../../../server/node_modules/prostgles-client";
import { pickKeys } from "prostgles-types";
import { createActionColumn } from "../../../server/dist/server/src/schemaConfig";
import type { ColumnConfig } from "../../../common/ColumnConfig/ColumnConfig";
import type { FunctionOptions } from "../../../common/functionOptions";
import {
  jobQueuedAgoColumn,
  jobSummaryColumn,
  jobTitleColumn,
  type TableOptions,
} from "../../../common/managedTableSchema";
import {
  COLUMN_COLOR_DESCRIPTION,
  COLUMN_COLOR_PALETTE,
} from "../../../common/ColumnConfig/chipColors";
import { getTableIdentityColumns } from "../../../client/src/dashboard/W_Table/ColumnMenu/ColumnDisplayFormat/getTableIdentityColumns";
import type { DBSchemaTableWJoins } from "../../../client/src/dashboard/Dashboard/dashboardUtils";
import { sidKeyName, USER_TYPES } from "../../../common/authTypesAndConstants";
import type { WorkspaceInsertModel } from "../../../common/DashboardTypes";
import { getProstglesMCPFullToolName } from "../../../common/mcpUtils";
import {
  createTestDeployment,
  type TestDeployment,
} from "../../../server/dist/server/src/testing";
import type {
  JobSummary,
  SchemaConfig,
} from "../../../server/dist/server/src/schemaConfig";
import { getTableConfigMigrations } from "../../../server/dist/server/src/tableConfig/tableConfigMigrations";
import ts from "../../../server/node_modules/typescript";
import { expect, test } from "../utils/fixtures";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { trackTableRequests } from "../utils/trackTableRequests";
import {
  getDashboardUtils,
  getMonacoValue,
  getSearchListItem,
} from "../utils/utils";

const refreshSummary = {
  title: "Users refreshed",
  description: "One inactive user skipped.",
} satisfies JobSummary;
const targetJobDescription = "Checks the target and saves the result.";
const capacityBytes = 9_007_199_254_740_993_123_456n;
const styledUserDisplay = {
  output: "markdownContent",
  title: "Styled user",
  action: {
    defaultValue: {
      text: "Shared action",
      color: "warn",
      variant: "outline",
      icon: "Play",
      disabledInfo: "Waiting for work",
      isLoading: true,
    },
    conditions: [
      {
        filter: {
          $and: [{ fieldName: "name", type: "=", value: "Alice" }],
        },
        value: {
          text: "Shared Alice",
          color: "green",
          icon: "AccountCheck",
          cardPlacement: "header",
        },
      },
    ],
  },
  defaultArgs: { note: "Shared note", amount: 0, enabled: false },
  outputTable: "users",
} satisfies FunctionOptions;
const startTargetAction = {
  defaultValue: { text: "Start target" },
  job: { runningText: "Processing target" },
} satisfies FunctionOptions["action"];
const cardTargetTitle = "Card target";
const rerunTargetDisplay = {
  title: "Rerun target",
  action: {
    mustConfirm: true,
    conditions: [
      {
        filter: {
          $and: [{ fieldName: "title", type: "=", value: cardTargetTitle }],
        },
        value: { text: "Process again" },
      },
    ],
  },
} satisfies FunctionOptions;
const workspaceName = "Linked columns";
const jobReader = "job_reader";
const config = {
  id: "linked-columns-e2e",
  userTypes: { [jobReader]: { description: "Read jobs and their targets" } },
  accessControl: [
    {
      userTypes: [jobReader],
      dbPermissions: {
        type: "Custom",
        customTables: [
          { tableName: "job_targets", select: true },
          { tableName: "action_jobs", select: true },
        ],
      },
    },
    {
      userTypes: [USER_TYPES.DEFAULT],
      dbsPermissions: {
        viewPublishedWorkspaces: { workspaceNames: [workspaceName] },
      },
      dbPermissions: {
        type: "Custom",
        customTables: [
          { tableName: "users", select: true },
          { tableName: "tasks", select: true },
          { tableName: "job_sources", select: true },
          {
            tableName: "job_targets",
            select: {
              fields: "*",
              forcedFilterDetailed: {
                $and: [{ fieldName: "should_fail", type: "=", value: false }],
              },
            },
          },
        ],
      },
    },
  ],
  connection: {
    table_options: {
      job_targets: {
        referenceDisplay: {
          columns: [
            {
              name: "label",
              format: {
                type: "Mapped",
                params: {
                  column: "title",
                  values: { "First target": { title: "Mapped target" } },
                },
              },
            },
          ],
        },
        columns: {
          job_id: {
            renderAs: {
              type: "ActionColumns",
              params: { actions: [{ methodsForJobColumn: "job_id" }] },
            },
          },
        },
      },
      users: {
        label: "Users",
        icon: "Account",
        card: { headerColumn: "name", subHeaderColumn: "email" },
      },
      tasks: {
        label: "Tasks",
        card: {
          avatarColumn: "avatar_url",
          headerColumn: "title",
          subHeaderColumn: "status",
          summaryFields: ["due"],
          layoutSections: [{ items: ["id", "user_id", "content_type"] }],
        },
        columns: {
          status: {
            label: "Task state",
            style: {
              type: "Conditional",
              conditions: [
                {
                  operator: "=",
                  condition: "open",
                  chipColor: "#dbeafe",
                  textColor: "#1e40af",
                },
              ],
            },
          },
          avatar_url: {
            renderAs: {
              type: "Media",
              params: {
                contentType: {
                  mode: "From column",
                  contentTypeColumnName: "content_type",
                },
              },
            },
          },
        },
      },
    },
  },
  tableConfig: {
    categories: {
      columns: {
        tenant_id: "integer NOT NULL",
        code: "text NOT NULL",
        label: "text",
        active: "boolean NOT NULL DEFAULT FALSE",
      },
      constraints: { primary_key: "PRIMARY KEY (tenant_id, code)" },
    },
    category_items: {
      columns: {
        id: "serial PRIMARY KEY",
        tenant_id: "integer",
        category_code: "text",
        user_id: "integer",
        __managed_category_code: "text",
      },
      constraints: {
        category:
          "FOREIGN KEY (tenant_id, category_code) REFERENCES categories (tenant_id, code)",
      },
    },
    job_targets: {
      columns: {
        id: "serial PRIMARY KEY",
        title: "text",
        label: "text",
        alternate_key: "uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()",
        job_id: "uuid",
        blocked: "boolean NOT NULL DEFAULT TRUE",
        cancel_blocked: "boolean NOT NULL DEFAULT FALSE",
        should_fail: "boolean NOT NULL DEFAULT FALSE",
        action: createActionColumn("startTargetJob", {
          text: "Start target",
          details: "**Job instructions**",
          disabledInfo: "",
          isLoading: false,
        }),
      },
      constraints: { job: "FOREIGN KEY (job_id) REFERENCES action_jobs(id)" },
    },
    job_sources: {
      columns: {
        name: "text PRIMARY KEY",
        target_id: "integer REFERENCES job_targets(id)",
        /* The job control must infer target_id even with a direct link to a run. */
        other_job_id: "uuid REFERENCES action_jobs(id)",
      },
    },
    users: {
      columns: {
        id: "serial PRIMARY KEY",
        name: "text NOT NULL",
        email: "text NOT NULL UNIQUE",
        manager_id: "integer REFERENCES users(id)",
        capacity_bytes: "numeric",
        action: createActionColumn("startUserAction", {
          text: "Start",
          icon: "Play",
        }),
        review_action: createActionColumn("inspectEmail"),
      },
    },
    tasks: {
      columns: {
        user_id: "integer NOT NULL REFERENCES users(id)",
        title: "text NOT NULL",
        status: "text NOT NULL",
        due: "date",
        avatar_url: "text",
        content_type: "text",
        id: "serial PRIMARY KEY",
      },
    },
  },
  workspaces: [
    {
      name: workspaceName,
      layout: {
        id: "root",
        type: "tab",
        size: 1,
        activeTabKey: "users",
        items: [
          {
            id: "users",
            type: "item",
            tableName: "users",
            viewType: "table",
            size: 1,
          },
        ],
      },
      windows: [
        {
          id: "users",
          type: "table",
          table_name: "users",
          columns: [{ name: "name", width: 150 }],
        },
      ],
    },
  ],
} satisfies SchemaConfig;

// Seed saved UI state separately from the public dashboard input format.
const configuredColumns = [
  { name: "id", show: false },
  { name: "name", show: true },
  { name: "email", show: false },
  { name: "manager_id", show: false },
  { name: "capacity_bytes", show: false },
  { name: "action", show: false },
  { name: "review_action", show: false },
  {
    name: "Task status",
    show: true,
    nested: {
      path: [{ table: "tasks", on: [{ id: "user_id" }] }],
      display: { type: "values", labels: "none" },
      columns: [
        {
          name: "Open",
          display: "drillable-records",
          show: true,
          computedConfig: {
            funcDef: {
              key: "$countAll",
              label: "Open",
              subLabel: "",
              isAggregate: true,
            },
            column: undefined,
            tsDataType: "string",
            udt_name: "int8",
            aggregateOptions: {
              filter: {
                $and: [
                  {
                    fieldName: "status",
                    type: "$eq",
                    value: "open",
                  },
                ],
              },
            },
          },
        },
        {
          name: "Closed",
          display: "drillable-records",
          show: true,
          computedConfig: {
            funcDef: {
              key: "$countAll",
              label: "Closed",
              subLabel: "",
              isAggregate: true,
            },
            column: undefined,
            tsDataType: "string",
            udt_name: "int8",
            aggregateOptions: {
              filter: {
                $and: [
                  {
                    fieldName: "status",
                    type: "$eq",
                    value: "closed",
                  },
                ],
              },
            },
          },
        },
        { name: "id", show: false },
        { name: "user_id", show: false },
        { name: "title", show: false },
        { name: "status", show: false },
        { name: "due", show: false },
        { name: "avatar_url", show: false },
        { name: "content_type", show: false },
      ],
    },
  },
  {
    name: "Manager",
    show: true,
    nested: {
      path: [{ table: "users", on: [{ manager_id: "id" }] }],
      display: { type: "drillable-records" },
      columns: [
        { name: "id", show: false },
        { name: "name", show: true },
        { name: "email", show: true },
        { name: "manager_id", show: false },
        { name: "action", show: false },
      ],
    },
  },
  {
    name: "Tasks",
    show: true,
    nested: {
      path: [{ table: "tasks", on: [{ id: "user_id" }] }],
      display: { type: "drillable-records" },
      sort: { key: "id", asc: true },
      columns: [
        { name: "id", show: true },
        { name: "user_id", show: false },
        { name: "title", show: true },
        { name: "status", show: true },
        { name: "due", show: false },
        { name: "avatar_url", show: false },
        { name: "content_type", show: false },
      ],
    },
  },
] satisfies ColumnConfig[];

const usersWindowFilter = {
  table_name: "users",
  $existsJoined: { workspaces: { name: config.workspaces[0]!.name } },
};

let configPath: string;
let deployment: TestDeployment;
let disposeDeployment: TestDeployment["dispose"] | undefined;
let sessionId: string;
let aliceLookup: { id: number };

const aliceActionResult = (note?: string) =>
  JSON.stringify({ received: aliceLookup, note }, null, 2);

test.beforeAll(async () => {
  test.setTimeout(120_000);
  configPath = createConfigTestProject(config, test.info().outputPath("app"));
  appendFileSync(
    `${configPath}/index.js`,
    `
    module.exports.tableConfig.computed_events = {
      columns: { id: "int PRIMARY KEY", owner_id: "int", label: "text", score: "int" },
      getJoins: () => [{
        tables: ["users", "computed_events"],
        on: [
          { id: "owner_id" },
          {
            $joinName: "scored",
            $params: { minimum: { type: "number", title: "Minimum score" }, label: { enum: ["alpha", "beta"], optional: true } },
            $sql: ({ left, right, params, asValue }) => left("id") + " = " + right("owner_id") + " AND " + right("score") + " >= " + asValue(params.minimum) + (params.label ? " AND " + right("label") + " = " + asValue(params.label) : ""),
          },
        ],
      }],
    };
    const { defineFunction, createJobControlFunctionDefiner } = require(${JSON.stringify(require.resolve("../../../server/dist/server/src/schemaConfig"))});
    module.exports.functions = {
      admins: { userFilter: { type: "admin" }, functions: {
        inspectUser: {
          inputSchema: { user: { type: "RowLookup", table: "users" } },
          run: async ({ user }) => ({ received: user }),
        },
        inspectEmail: {
          inputSchema: { email: { type: "ValueLookup", table: "users", column: "email" } },
          run: async ({ email }) => ({ received: email }),
        },
        styledUser: defineFunction({
          display: ${JSON.stringify(styledUserDisplay)},
          inputSchema: { user: { type: "RowLookup", table: "users" }, note: "string", amount: "number", enabled: "boolean" },
          run: async ({ user, note, amount, enabled }, { dbo }) => {
            if (note !== "Shared note" || amount !== 0 || enabled !== false) {
              throw new Error("Function defaults missing");
            }
            const { name } = await dbo.users.findOne({ id: user.id });
            return { received: user, markdownContent: "**Reviewed** " + name };
          },
        }),
        styledEmail: defineFunction({
          display: {
            action: { defaultValue: {
              text: "Shared email", icon: "Email", cardPlacement: "header", color: "indigo", variant: "outline",
            } },
          },
          inputSchema: { email: { type: "ValueLookup", table: "users", column: "email" } },
          run: async ({ email }) => ({ received: email }),
        }),
        filteredUser: {
          inputSchema: { user: { type: "RowLookup", table: "users", filter: {
            $and: [
              { email: { $ilike: "alice@%" } },
              { name: { $ne: { $prostglesContext: { objectName: "user", objectPropertyName: "id" } } } },
            ],
          } } },
          run: async ({ user }) => ({ received: user }),
        },
        filteredEmail: {
          inputSchema: { email: { type: "ValueLookup", table: "users", column: "email", filter: {
            $existsJoined: { path: [{ table: "tasks", on: [{ id: "user_id" }] }], filter: { status: "open" } },
          } } },
          run: async ({ email }) => ({ received: email }),
        },
        unrelated: { inputSchema: { text: "string" }, run: async ({ text }) => text },
        showTargetRun: defineFunction({
          display: { title: "Show target run", showInTableHeader: ["users"], output: "jobId" },
          run: async (_, { dbo }) => {
            const target = await dbo.job_targets.findOne({ title: "Returned job" });
            return { jobId: target.job_id };
          },
        }),
        ambiguousUser: defineFunction({
          display: { action: { runImmediately: true } },
          inputSchema: {
            user: { type: "RowLookup", table: "users" },
            email: { type: "ValueLookup", table: "users", column: "email", optional: true },
          },
          run: async ({ user }) => ({ received: user }),
        }),
        reviewUserWithNote: defineFunction({
          display: { output: "markdownContent", action: { runImmediately: true } },
          inputSchema: { user: { type: "RowLookup", table: "users" }, note: "string" },
          run: async ({ user, note }) => {
            if (note === "error") throw new Error("Review failed");
            if (note === "false") return false;
            if (note === "0") return 0;
            if (note === "void") return;
            if (note === "markdown") return { markdownContent: "## Review complete" };
            if (note === "empty") return { markdownContent: "" };
            return { received: user, note };
          },
        }),
        markUser: {
          inputSchema: { user: { type: "RowLookup", table: "users" } },
          run: async ({ user }, { dbo }) => {
            await dbo.users.update({ id: user.id }, { action: { text: "Marked" } });
          },
        },
        startUserAction: defineFunction({
          display: { action: { runImmediately: true } },
          inputSchema: { user: { type: "RowLookup", table: "users" } },
          run: async ({ user }, { dbo }) => {
            const { email } = await dbo.users.findOne({ id: user.id });
            await dbo.users.update({ id: user.id }, { action: {
              text: "Stop", methodName: "stopUserAction", isLoading: true,
              details: "**Processing** " + email,
            } });
          },
        }),
        stopUserAction: defineFunction({
          display: { action: { runImmediately: true } },
          inputSchema: { id: { type: "ValueLookup", table: "users", column: "id" } },
          run: async ({ id }, { dbo }) => {
            await dbo.users.update({ id }, { action: {
              text: "Retry", details: "Stopped. Ready to **retry**.",
            } });
          },
        }),
      } },
      shared: { userFilter: {}, functions: {
        queueRefresh: defineFunction({
          display: {
            title: "Queue refresh",
            showInTableHeader: ["users"],
            action: { runImmediately: true },
            output: "jobId",
            outputTable: "users",
          },
          run: async (_, { dbo, jobs }) => {
            if (!(await dbo.job_targets.count({ blocked: true }))) {
              return { jobId: null, skipped: true };
            }
            return jobs.start("queuedRefresh");
          },
        }),
      } },
    };
    module.exports.jobs = {
      tableName: "action_jobs",
      definitions: {
        refreshUsers: {
          type: "manual",
          retention: "forever",
          run: async ({ dbo, progressMessage, signal }) => {
            await progressMessage("Refreshing users");
            while (await dbo.job_targets.count({ blocked: true })) {
              signal.throwIfAborted();
              await new Promise(resolve => setTimeout(resolve, 20));
            }
            return { summary: ${JSON.stringify(refreshSummary)} };
          },
        },
        processTarget: {
          display: { title: "Process target", icon: "Cog", color: "indigo" },
          type: "row", table: "job_targets", on: { update: ["job_id"] }, jobIdColumn: "job_id",
          run: async ({ row, dbo, signal, progressWithMessage, fail }) => {
            await progressWithMessage(1, 2, "Working on target");
            while ((await dbo.job_targets.findOne({ id: row.id })).blocked) {
              while (signal.aborted && (await dbo.job_targets.findOne({ id: row.id })).cancel_blocked) {
                await new Promise(resolve => setTimeout(resolve, 20));
              }
              signal.throwIfAborted();
              await new Promise(resolve => setTimeout(resolve, 20));
            }
            if ((await dbo.job_targets.findOne({ id: row.id })).should_fail) fail("Target failed");
            await progressWithMessage(2, 2, "Target processed");
          },
        },
      },
    };
    /* The returned job publishes its controls separately from the header's combined control. */
    module.exports.jobs.definitions.queuedRefresh = module.exports.jobs.definitions.refreshUsers;
    const defineJobControl = createJobControlFunctionDefiner()(module.exports.jobs.definitions);
    module.exports.functions.admins.functions.startRefresh = defineJobControl({
      jobName: "queuedRefresh",
      operation: ["startOrRetry", "rerun"],
      display: { title: "Refresh users", action: { defaultValue: { icon: "Refresh" } } },
    });
    module.exports.functions.admins.functions.stopRefresh = defineJobControl({
      jobName: "queuedRefresh",
      operation: "cancel",
      display: { action: {
        job: { runningText: "Stop refresh" },
        defaultValue: { cardPlacement: "header" },
      } },
    });
    module.exports.functions.admins.functions.refreshUsers = defineJobControl({
      jobName: "refreshUsers",
      operation: ["startOrRetry", "cancel", "rerun"],
      display: {
        title: "Refresh users",
        showInTableHeader: ["users"],
        action: { defaultValue: { text: "", icon: "Refresh", variant: "faded" } },
      },
    });
    for (const [name, operation] of [["startTargetJob", "startOrRetry"], ["rerunTargetJob", "rerun"], ["cancelTargetJob", "cancel"]]) {
      module.exports.functions.shared.functions[name] = defineJobControl({
        jobName: "processTarget",
        description: ${JSON.stringify(targetJobDescription)},
        operation,
        display: operation === "startOrRetry" ? { action: ${JSON.stringify(startTargetAction)} }
          : operation === "rerun" ? ${JSON.stringify(rerunTargetDisplay)} : { action: { mustConfirm: true } },
      });
    }
  `,
  );
  deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    users: [
      { key: "admin", type: USER_TYPES.ADMIN },
      { key: "member" },
      { key: jobReader, type: jobReader },
    ],
    logPath: test.info().outputPath("linked-columns-server.log"),
    seed: async ({ projectDatabase, stateDatabase }) => {
      const session = await stateDatabase.query(
        "SELECT id FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'admin')",
      );
      sessionId = session.rows[0].id;
      await projectDatabase.query(`
        INSERT INTO users (name, email) VALUES
          ('Bob', 'bob@example.com'),
          ('Alice', 'alice@example.com');
        INSERT INTO tasks (user_id, title, status) VALUES
          (2, 'Open one', 'open'),
          (2, 'Open two', 'open'),
          (2, 'Closed one', 'closed'),
          (1, 'Bob closed', 'closed'),
          (1, 'Bob also closed', 'closed');
        UPDATE tasks SET due = DATE '2026-01-01' + id WHERE status = 'open';
        INSERT INTO computed_events VALUES (1, 2, 'alpha', 10), (2, 2, 'beta', 20), (3, 1, 'bob', 30);
      `);
      const {
        rows: [alice],
      } = await projectDatabase.query<{ id: number }>(
        `UPDATE users SET manager_id = 1, capacity_bytes = ${capacityBytes}
         WHERE name = 'Alice' RETURNING id`,
      );
      assert.ok(alice);
      aliceLookup = alice;
    },
  });
  disposeDeployment = deployment.dispose;
  const state = await deployment.connectStateAs("admin");
  try {
    await state.db.workspaces!.update(
      { name: workspaceName },
      { layout_mode: "editable" },
    );
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
    });
  } finally {
    state.disconnect();
  }
});

test.afterAll(async () => {
  await disposeDeployment?.();
  if (configPath) rmSync(configPath, { recursive: true, force: true });
});

test("related row actions share target job progress, filters and permissions in tables and cards", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const sourceOptions = {
    card: {
      headerColumn: "name",
      summaryFields: ["inspect", "preview"],
    },
    columns: {
      target_id: { show: false },
      inspect: {
        format: { type: "Action", params: { methodName: "inspectSource" } },
      },
      preview: {
        nested: {
          path: [{ table: "job_targets", on: [{ target_id: "id" }] }],
          columns: [
            {
              name: "preview",
              format: {
                type: "Action",
                params: { methodName: "previewTarget" },
              },
            },
          ],
        },
      },
    },
  } satisfies Partial<TableOptions>;
  /* Keep the extra target actions local to this scenario. */
  appendFileSync(
    sourcePath,
    `
    module.exports.connection.table_options.job_sources = ${JSON.stringify(sourceOptions)};
    module.exports.tableConfig.job_sources.columns.stored_inspect = ${JSON.stringify(
      createActionColumn("inspectSource", { text: "Stored inspection" }),
    )};
    Object.assign(module.exports.functions.shared.functions.startTargetJob.display, ${JSON.stringify(
      {
        showOnRelatedRows: [{ table: "job_sources" }],
        showInTableHeader: ["job_sources"],
      } satisfies FunctionOptions,
    )});
    module.exports.functions.admins.functions.releaseTarget = defineFunction({
      inputSchema: { id: { type: "ValueLookup", table: "job_targets", column: "id", filter: { title: "Shared target" } } },
      display: {
        showOnRelatedRows: [{ table: "job_sources", via: "target_id" }],
        action: {
          runImmediately: true,
          defaultValue: { text: "Released" },
          conditions: [{
            filter: { $and: [{ fieldName: "blocked", type: "=", value: true }] },
            value: { text: "Release target" },
          }],
        },
      },
      run: async ({ id }, { dbo }) => dbo.job_targets.update({ id }, { blocked: false }),
    });
    Object.assign(module.exports.functions.shared.functions, {
      previewTarget: defineFunction({
        inputSchema: { row: { type: "RowLookup", table: "job_targets", filter: { title: "Shared target" } } },
        display: { showOnRelatedRows: [{ table: "job_sources", via: "target_id" }] },
        run: async ({ row }, { dbo }) =>
          (await dbo.job_targets.findOne({ id: row.id })).title,
      }),
      inspectSource: {
        inputSchema: { row: { type: "RowLookup", table: "job_sources" } },
        run: async ({ row }) => row.name,
      },
      linkSource: {
        inputSchema: { row: { type: "RowLookup", table: "job_sources", filter: { target_id: null } } },
        run: async ({ row }) => row.name,
      },
    });
    `,
  );
  const { project } = await deployment.syncSchema();
  const original = await state.db.windows!.findOne(usersWindowFilter);
  assert.ok(original);
  const [shared, restricted, memberTarget] = await project.db.job_targets!
    .insertMany!(
    [
      { title: "Shared target" },
      { title: "Restricted", should_fail: true, blocked: false },
      { title: "Member target", blocked: false },
    ],
    { returning: { id: 1 } },
  );
  assert.ok(shared && restricted && memberTarget);
  const sources = project.db.job_sources!;
  const startTarget = { name: "Start target", exact: true };
  const releaseTarget = { name: "Release target", exact: true };
  const rows = page.getByTestId("TableBody").getByRole("row");
  const cards = page.getByTestId("CardView.row");
  const popup = page.getByTestId("ActionPopup");
  const start = popup.getByRole("button", { name: "Start", exact: true });
  const startFromHeader = async (targetTitle: string) => {
    await page
      .getByTestId("Window.W_QuickMenu")
      .getByRole("button", { name: "Process target", exact: true })
      .click();
    await popup.locator("fieldset").getByRole("button").click();
    await page.getByRole("option", { name: targetTitle }).click();
    await start.click();
  };
  const options = {
    ...original.options,
    refresh: { type: "Realtime", throttleSeconds: 0 },
  } as const;
  try {
    await sources.insertMany!([
      { name: "First source", target_id: shared.id },
      { name: "Second source", target_id: shared.id },
      { name: "Restricted source", target_id: restricted.id },
      { name: "Unlinked source" },
    ]);
    await state.db.windows!.update(
      { id: original.id },
      { table_name: "job_sources", columns: null, options },
    );
    await page
      .context()
      .addCookies(deployment.storageStateAs("member").cookies);
    await page.goto(deployment.dashboardUrl);
    await expect(rows).toHaveCount(4);
    const restrictedRow = rows.filter({ hasText: "Restricted source" });
    await expect(rows.getByRole("button", startTarget)).toHaveCount(2);
    await expect(restrictedRow.getByRole("button", startTarget)).toHaveCount(0);
    await expect(rows.getByRole("button", releaseTarget)).toHaveCount(0);

    /* Members can start a job and see its ID without access to the jobs table. */
    await startFromHeader("Member target");
    await expect(popup).toContainText("Job details unavailable");
    const memberRun = await project.db.job_targets!.findOne!(
      { id: memberTarget.id },
      { select: { job_id: 1 } },
    );
    assert.ok(memberRun && typeof memberRun.job_id === "string");
    await expect(popup.getByLabel("Action result")).toContainText(
      memberRun.job_id,
    );
    await expect(start).toHaveCount(0);

    await page.goto("about:blank");
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const first = rows.filter({ hasText: "First source" });
    await expect(restrictedRow.getByRole("button", startTarget)).toBeVisible();
    /* A header can start a row without a job ID and follow its returned run. */
    await startFromHeader("Restricted");
    await expect(popup).toContainText("Target failed");
    await expect(popup.getByRole("button", { name: "Retry" })).toBeEnabled();
    await popup.getByTestId("Popup.close").click();

    await first.getByRole("button", startTarget).click();
    await start.click();
    await expect(popup).toContainText("Working on target");
    await popup.getByTestId("Popup.close").click();

    for (const records of [rows, cards]) {
      if (records === cards) {
        await state.db.windows!.update(
          { id: original.id },
          { options: { ...options, viewAs: { type: "card" } } },
        );
      }
      for (const source of ["First source", "Second source"]) {
        await expect(
          records.filter({ hasText: source }).getByRole("button", startTarget),
        ).toHaveAttribute("aria-busy", "true");
      }
      const button = (name: string) =>
        records.getByRole("button", { name, exact: true });
      await expect(button(releaseTarget.name)).toHaveCount(2);
      const unlinked = records.filter({ hasText: "Unlinked source" });
      await expect(unlinked.getByRole("button", startTarget)).toHaveCount(0);
      await expect(button("linkSource")).toHaveCount(1);
      await expect(
        unlinked.getByRole("button", { name: "linkSource" }),
      ).toBeVisible();
      /* Explicit local and nested placements only replace their own defaults. */
      await expect(button("inspectSource")).toHaveCount(4);
      await expect(button("Stored inspection")).toHaveCount(4);
      await expect(button("previewTarget")).toHaveCount(2);
    }

    const second = cards.filter({ hasText: "Second source" });
    await second.getByRole("button", startTarget).click();
    await expect(popup.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "1",
    );
    await expect(
      popup.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeEnabled();
    await popup.getByTestId("Popup.close").click();
    await second.getByRole("button", releaseTarget).click();
    await expect(cards.getByRole("button", { name: "Released" })).toHaveCount(
      2,
    );
    const firstControl = cards
      .filter({ hasText: "First source" })
      .getByRole("button", startTarget);
    await expect(firstControl).not.toHaveAttribute("aria-busy", "true");
    await firstControl.click();
    await expect(
      popup.getByRole("button", { name: "Rerun", exact: true }),
    ).toBeEnabled();
  } finally {
    await page.goto("about:blank");
    await state.db.windows!.update(
      { id: original.id },
      {
        table_name: original.table_name,
        columns: original.columns,
        options: original.options,
      },
    );
    await sources.delete!({});
    await project.db.job_targets!.delete!({
      id: { $in: [shared.id, restricted.id, memberTarget.id] },
    });
    project.disconnect();
    state.disconnect();
    writeFileSync(sourcePath, originalSource);
    (await deployment.syncSchema()).project.disconnect();
  }
});

test("linked column cells open filtered aggregates and linked records", async ({
  page,
}) => {
  const project = await deployment.connectProjectAs("admin");
  try {
    const info = await project.db.users!.getInfo!();
    const columns = await project.db.users!.getColumns!();
    expect(info.uniqueColumnGroups).toContainEqual(["id"]);
    const table = { ...info, columns } as DBSchemaTableWJoins;
    const composite = {
      ...table,
      uniqueColumnGroups: [["id", "email"], ["email"]],
      columns: table.columns.map((c) => ({
        ...c,
        is_pkey: c.name === "id" || c.name === "email",
      })),
    };
    expect(getTableIdentityColumns(composite).map((c) => c.name)).toEqual([
      "email",
    ]);
    const columnConfig: ColumnConfig[] = [
      { name: "id", show: false },
      { name: "email", show: true },
    ];
    const alternateKeys = { ...table, uniqueColumnGroups: [["id"], ["email"]] };
    expect(
      getTableIdentityColumns(alternateKeys, columnConfig).map((c) => c.name),
    ).toEqual(["email"]);
    expect(
      getTableIdentityColumns(
        {
          ...table,
          uniqueColumnGroups: [["id", "email"]],
        },
        columnConfig,
      ),
    ).toEqual([]);
    expect(getTableIdentityColumns(table, [])).toEqual([]);
    const aggregate = configuredColumns.find((c) => c.name === "Task status")!
      .nested!.columns[0]!;
    expect(
      getTableIdentityColumns(alternateKeys, [
        { ...aggregate, name: "id", show: true },
        { name: "email", show: true },
      ]).map((c) => c.name),
    ).toEqual(["email"]);
    for (const permission of ["select", "filter"] as const) {
      const restricted = {
        ...composite,
        columns: composite.columns.map((c) =>
          c.name === "id" ? { ...c, [permission]: false } : c,
        ),
      };
      expect(getTableIdentityColumns(restricted).map((c) => c.name)).toEqual([
        "email",
      ]);
      expect(
        getTableIdentityColumns({
          ...restricted,
          uniqueColumnGroups: [["id", "email"]],
        }),
      ).toEqual([]);
    }
  } finally {
    project.disconnect();
  }
  await page
    .context()
    .addCookies([
      { name: sidKeyName, value: sessionId, url: deployment.endpoint },
    ]);
  await page.goto(deployment.endpoint);
  await page
    .locator(`[data-key=${JSON.stringify(config.id)}]`)
    .getByTestId("Connection.openConnection")
    .click({ timeout: 30_000 });

  const users = page.locator('[data-table-name="users"]');
  const alice = users
    .getByTestId("TableBody")
    .getByRole("row")
    .filter({ hasText: "Alice" });
  const aggregateButtons = alice.getByTestId("LinkedColumn.OpenRecords");
  await expect(aggregateButtons).toHaveText(["2", "1"]);

  // The root row editor must also work when both unique columns are hidden.
  await alice.getByTestId("dashboard.window.viewEditRow").click();
  await expect(
    page.getByTestId("SmartForm").locator('[data-key="name"] input'),
  ).toHaveValue("Alice");

  /* Inserting from the section header refreshes its count without closing the parent. */
  const tasksSection = page.locator(
    '[data-command="JoinedRecords.Section"][data-key="tasks"]',
  );
  const tasksSectionToggle = tasksSection.getByTestId(
    "JoinedRecords.SectionToggle",
  );
  await expect(tasksSectionToggle).toHaveText("Tasks3");
  /* A narrow section truncates the label while keeping the count visible. */
  await tasksSectionToggle.evaluate((button) => {
    button.style.maxWidth = "100px";
  });
  await expect(
    tasksSectionToggle.getByRole("status", { name: "Record count" }),
  ).toBeInViewport({ ratio: 1 });
  await tasksSectionToggle.evaluate((button) => {
    button.style.removeProperty("max-width");
  });
  await tasksSection.hover();
  await tasksSection.getByTestId("JoinedRecords.AddRow").click();
  const insertedTaskForm = page.locator(
    '[data-command="SmartForm"][data-key="tasks"]',
  );
  await insertedTaskForm
    .locator('[data-key="title"] input')
    .fill("Footer count regression");
  await insertedTaskForm.locator('[data-key="status"] input').fill("open");
  await insertedTaskForm.getByTestId("SmartForm.insert").click();
  await expect(tasksSectionToggle).toHaveText("Tasks4");
  await tasksSectionToggle.click();
  /* Joined sections show configured summary fields and omit detail-only join fields. */
  const joinedTaskCard = tasksSection
    .locator(".SmartCard")
    .filter({ hasText: "Open one" });
  await expect(
    joinedTaskCard.getByRole("button", { name: "Open one", exact: true }),
  ).toBeVisible();
  await expect(joinedTaskCard.locator("label")).toHaveText(["Due"]);
  await expect(joinedTaskCard).not.toContainText("Alice");
  await tasksSection
    .locator(".SmartCard")
    .filter({ hasText: "Footer count regression" })
    .getByTestId("SmartCard.viewEditRow")
    .click();
  await insertedTaskForm.getByTestId("SmartForm.delete").click();
  await page.getByTestId("SmartForm.delete.confirm").click();
  await expect(tasksSectionToggle).toHaveText("Tasks3");
  await expect(insertedTaskForm).toHaveCount(0);
  await page.getByTestId("Popup.close").last().click();

  await aggregateButtons.nth(0).click();
  const aggregatePopup = page.getByTestId("Popup.content").last();
  await expect(aggregatePopup).toContainText("Open one");
  await expect(aggregatePopup).toContainText("Open two");
  await expect(aggregatePopup).not.toContainText("Closed one");
  /* Collapsing search hides the controls while keeping the linked records filtered. */
  const aggregateHeader = page.getByTestId("Popup.header").last();
  await expect(
    aggregateHeader.getByRole("status", { name: "Record count" }),
  ).toHaveText("2");
  await expect(
    aggregateHeader.getByTestId("dashboard.window.rowInsertTop"),
  ).toHaveCount(0);
  const filterToggle = aggregateHeader.getByTestId(
    "SmartCardList.toggleFilterBar",
  );
  const searchInput = aggregateHeader.locator(".SmartSearch input");
  const aggregateFilters = aggregatePopup
    .getByTestId("GroupedFilterControl")
    .first();
  const sortButton = aggregateHeader.getByRole("button", {
    name: "Sort by...",
    exact: true,
  });
  await expect(filterToggle).toHaveAttribute("aria-expanded", "false");
  await expect(filterToggle.locator("svg.text-action")).toBeVisible();
  await expect(searchInput).toBeHidden();
  await expect(sortButton).toBeHidden();
  await expect(aggregateFilters).toBeHidden();
  await filterToggle.click();
  await expect(searchInput).toBeFocused();
  await expect(sortButton).toBeVisible();
  await expect(sortButton).toHaveClass(/btn-icon/);
  const sortBounds = await sortButton.boundingBox();
  const searchBounds = await searchInput.boundingBox();
  const toggleBounds = await filterToggle.boundingBox();
  const fullscreenBounds = await aggregateHeader
    .getByTestId("Popup.toggleFullscreen")
    .boundingBox();
  const closeBounds = await aggregateHeader
    .getByTestId("Popup.close")
    .boundingBox();
  assert.ok(
    sortBounds &&
      searchBounds &&
      toggleBounds &&
      fullscreenBounds &&
      closeBounds,
  );
  expect(sortBounds.x + sortBounds.width).toBeLessThanOrEqual(searchBounds.x);
  expect(searchBounds.x + searchBounds.width).toBeLessThanOrEqual(
    toggleBounds.x,
  );
  expect(searchBounds.y + searchBounds.height / 2).toBeCloseTo(
    toggleBounds.y + toggleBounds.height / 2,
    0,
  );
  expect(fullscreenBounds.x - toggleBounds.x - toggleBounds.width).toBeCloseTo(
    closeBounds.x - fullscreenBounds.x - fullscreenBounds.width,
    0,
  );
  await expect(aggregateFilters.locator(".SmartSearch")).toHaveCount(0);
  await expect(aggregateFilters.getByTestId("FilterWrapper")).toHaveCount(0);
  const statusFilter = aggregateFilters.getByRole("button", {
    name: /Task state/,
  });
  await expect(statusFilter.getByTestId("FilterWrapper_FieldName")).toHaveText(
    "Task state",
  );
  await expect(statusFilter).toContainText("open");
  await expect(statusFilter.locator("button")).toHaveCount(0);
  await statusFilter.focus();
  await expect(statusFilter).toBeFocused();
  await expect(statusFilter).toHaveCSS("outline-width", "2px");
  await statusFilter.press("Enter");
  await expect(aggregateFilters.locator(".SmartSearch input")).toHaveValue(
    "open",
  );
  const fieldButton = aggregateFilters.getByTestId("FilterWrapper_Field");
  await expect(fieldButton).toHaveText("Task state");
  await expect(fieldButton).toHaveCSS("padding-left", "8px");
  const filterGroup = aggregateFilters.locator(":scope > .b").first();
  await expect(filterGroup).toHaveCSS("border-color", "rgb(210, 214, 220)");
  await fieldButton.click();
  await expect(statusFilter).toBeVisible();
  await expect(aggregateFilters).toHaveCSS("flex-direction", "row");
  await expect(aggregateFilters).toHaveCSS("flex-wrap", "wrap");
  await filterToggle.click();
  await expect(aggregateFilters).toBeHidden();
  await expect(searchInput).toBeHidden();
  await expect(sortButton).toBeHidden();
  /* Only adjacent cards have a divider. */
  const aggregateList = aggregatePopup.getByTestId("SmartCardList");
  const aggregateCards = aggregateList.locator(".SmartCard");
  await expect(aggregateList).toHaveCSS("padding", "0px");
  await expect(aggregateCards).toHaveCount(2);
  await expect(aggregateCards.first()).toHaveCSS("border-width", "0px");
  await expect(aggregateCards.last()).toHaveCSS("border-width", "1px 0px 0px");
  /* Linked cards inherit title/chip styles, show summary fields and open the row editor. */
  const openCard = aggregateCards.filter({ hasText: "Open one" });
  await expect(openCard.getByText("Open one", { exact: true })).toHaveCSS(
    "font-weight",
    "700",
  );
  await expect(
    openCard
      .locator('[style*="background-color"]')
      .filter({ hasText: /^open$/ }),
  ).toHaveCSS("background-color", "rgb(219, 234, 254)");
  await expect(openCard.locator("label")).toHaveText(["Due"]);
  await expect(openCard).not.toContainText("user_id");
  await expect(openCard).toHaveCSS("border-radius", "0px");
  await expect(openCard.locator(".SmartCardHeaderRow")).toHaveCSS(
    "padding-top",
    "20px",
  );
  await openCard.getByRole("button", { name: "Open one", exact: true }).click();
  const taskDetails = page.getByTestId("Popup.content").last();
  await expect(taskDetails.locator(".SmartCard")).toHaveCount(1);
  await expect(taskDetails.locator("label")).toHaveText([
    "Due",
    "Id",
    "User Id",
    "Content Type",
  ]);
  await page.getByTestId("Popup.close").last().click();
  await openCard.getByTestId("SmartCard.viewEditRow").click();
  await expect(
    page.getByTestId("SmartForm").locator('[data-key="title"] input'),
  ).toHaveValue("Open one");
  await test.step("foreign-key selects support arrow keys after clicking without a search input", async () => {
    const assigneeSelect = page
      .getByTestId("SmartForm")
      .locator('[data-key="user_id"]')
      .getByTestId("SmartFormFieldForeignKey");
    await assigneeSelect.click();
    const selectPopup = page.getByTestId("Popup.content").last();
    const assigneeOptions = selectPopup.getByRole("option");
    await expect(assigneeOptions).toHaveCount(2);
    await expect(selectPopup.getByTestId("SearchList.Input")).toHaveCount(0);
    await expect(assigneeOptions.first()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(assigneeOptions.last()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(assigneeOptions.first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(assigneeOptions.last()).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(assigneeOptions.first()).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(assigneeSelect).toContainText("Alice");
    await expect(assigneeSelect).toHaveRole("button");
  });
  await page.getByTestId("Popup.close").last().click();

  // A layout update must not remount the cells and discard the open popup.
  const state = await deployment.connectStateAs("admin");
  try {
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns.map((column) =>
        column.name === "Tasks" ? { ...column, width: 240 } : column,
      ),
    });
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Tasks" }),
    ).toHaveCSS("width", "240px");
    await expect(aggregatePopup).toContainText("Open one");
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
    });
    state.disconnect();
  }
  await page.getByTestId("Popup.close").last().click();

  await aggregateButtons.nth(1).click();
  await expect(aggregatePopup).toContainText("Closed one");
  await expect(aggregatePopup).not.toContainText("Open one");
  await expect(aggregateCards).toHaveCSS("border-width", "0px");
  await page.getByTestId("Popup.close").last().click();

  const taskButtons = alice
    .getByTestId("LinkedColumn.OpenRecord")
    .filter({ hasText: /Open one|Open two|Closed one/ });
  await expect(taskButtons).toHaveCount(3);
  await expect(taskButtons).toContainText([
    "Open one",
    "Open two",
    "Closed one",
  ]);
  /* Single linked records open detailed cards with section fields and an inline close button. */
  await taskButtons.filter({ hasText: "Open two" }).click();
  const cards = page.getByTestId("SmartCardList").locator(".SmartCard");
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Open two");
  await expect(cards.getByText("open", { exact: true })).toBeVisible();
  await expect(cards.locator("label")).toHaveText([
    "Due",
    "Id",
    "User Id",
    "Content Type",
  ]);
  await expect(
    page.getByTestId("Popup.content").last().locator(".SmartCardListControls"),
  ).toHaveCount(0);
  await expect(page.getByTestId("Popup.header")).toHaveCount(0);
  await expect(
    cards.getByRole("button", { name: "Close", exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("SmartForm")).toHaveCount(0);
  await page.getByTestId("Popup.close").last().click();

  const managerButton = alice
    .getByTestId("LinkedColumn.OpenRecord")
    .filter({ hasText: "Bob" });
  await expect(managerButton.locator("svg")).toHaveCount(1);
  await expect(managerButton).toContainText("Bob");
  await expect(managerButton).toContainText("bob@example.com");
  await managerButton.click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("Bob");
  await expect(cards).toContainText("bob@example.com");
  await page.getByTestId("Popup.close").last().click();

  /* The preference restores smart forms and persists across reloads. */
  await page.getByTestId("dashboard.menu.settingsToggle").click();
  const cardToggle = page.getByRole("checkbox", {
    name: "Open linked records as cards",
    exact: true,
  });
  await expect(cardToggle).toBeChecked();
  await cardToggle.uncheck();
  await page.getByTestId("Popup.close").last().click();
  await taskButtons.filter({ hasText: "Open two" }).click();
  const form = page.getByTestId("SmartForm");
  await expect(form.locator('[data-key="title"] input')).toHaveValue(
    "Open two",
  );
  await expect(form.locator('[data-key="status"] input')).toHaveValue("open");
  await page.getByTestId("Popup.close").last().click();
  await page.reload();
  await managerButton.click();
  await expect(form.locator('[data-key="name"] input')).toHaveValue("Bob");
  await expect(form.locator('[data-key="email"] input')).toHaveValue(
    "bob@example.com",
  );
  await page.getByTestId("Popup.close").last().click();

  await page.getByTestId("dashboard.menu.settingsToggle").click();
  await expect(cardToggle).not.toBeChecked();
  await cardToggle.check();
  await page.getByTestId("Popup.close").last().click();
  await managerButton.click();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("bob@example.com");
  await expect(form).toHaveCount(0);
  await page.getByTestId("Popup.close").last().click();

  await users
    .locator('[role="columnheader"][data-key="name"]')
    .click({ button: "right" });
  await page.getByText("Style", { exact: true }).click();
  const rootToggle = page
    .getByRole("switch")
    .filter({ hasText: "Drill down to records" });
  await expect(rootToggle.getByRole("checkbox")).toBeDisabled();
  await expect(rootToggle).toHaveAttribute(
    "title",
    "Drill-down is only available for linked values.",
  );
  await page.getByTestId("Popup.close").last().click();

  // Card fields and their dependencies are selected before choosing a layout.
  await users.getByTestId("AddColumnMenu").click();
  await page
    .getByTestId("SearchList.List")
    .locator('[data-key="Referenced"]')
    .click();
  await expect(
    page.getByTestId("JoinPathSelectorV2").getByText("Tasks", { exact: true }),
  ).toBeVisible();
  await page
    .getByTestId("JoinPathSelectorV2")
    .locator('[data-key="tasks"]')
    .click();
  await expect(page.getByTestId("LinkedColumn.ColumnList.toggle")).toHaveText(
    "7 selected",
  );
  await page
    .getByTestId("LinkedColumn")
    .getByRole("button", { name: "Cancel", exact: true })
    .click();

  await users.getByTestId("dashboard.window.menu").click();
  await page.getByText("Columns", { exact: true }).click();
  const tasksColumn = page
    .getByTestId("SearchList.List")
    .locator('[data-key="Tasks"]');
  await tasksColumn.getByTestId("W_TableMenu_ColumnList.options").click();
  await page.getByTestId("W_TableMenu_ColumnList.style").click();
  await expect(page.getByText("Click action", { exact: true })).toHaveCount(0);
  const recordLayoutToggle = page
    .getByRole("switch")
    .filter({ hasText: "Drill down to records" });
  await expect(recordLayoutToggle.getByRole("checkbox")).toBeDisabled();
  await expect(recordLayoutToggle.getByRole("checkbox")).toBeChecked();
  await expect(recordLayoutToggle).toHaveAttribute(
    "title",
    "The drillable-records layout already opens each row's record.",
  );
  await expect(page.getByText("Button style", { exact: true })).toBeVisible();
  await page.getByText("Column options", { exact: true }).click();
  await page.getByTestId("W_TableMenu_ColumnList.linkedColumnOptions").click();
  await page
    .getByTestId("LinkedColumn")
    .getByText("More options", { exact: true })
    .click();
  await page.getByTestId("LinkedColumn.layoutType").click();
  await page
    .getByTestId("SearchList.List")
    .locator('[data-key="values"]')
    .click();
  await page.getByTestId("LinkedColumn.ColumnList.toggle").click();
  for (const name of ["title", "status", "id"]) {
    await page
      .getByTestId("Popup.content")
      .last()
      .getByTestId("SearchList.List")
      .locator(`[data-key="${name}"]`)
      .click();
  }
  await page.getByTestId("Popup.close").last().click();
  await expect(page.getByTestId("LinkedColumn.ColumnList.toggle")).toHaveText(
    "0 selected",
  );
  await page.getByTestId("LinkedColumn.layoutType").click();
  await page
    .getByTestId("SearchList.List")
    .locator('[data-key="drillable-records"]')
    .click();
  await expect(page.getByTestId("LinkedColumn.ColumnList.toggle")).toHaveText(
    "0 selected",
  );
  await page.getByTestId("LinkedColumn.ColumnList.toggle").click();
  const titleColumn = page
    .getByTestId("Popup.content")
    .last()
    .getByTestId("SearchList.List")
    .locator('[data-key="title"]');
  await titleColumn.getByTestId("W_TableMenu_ColumnList.options").click();
  await expect(page.getByTestId("W_TableMenu_ColumnList.format")).toBeVisible();
  await page.getByTestId("W_TableMenu_ColumnList.style").click();
  await expect(page.getByText("Style mode", { exact: true })).toBeVisible();
  const nestedToggle = page
    .getByRole("switch")
    .filter({ hasText: "Drill down to records" });
  await expect(nestedToggle.getByRole("checkbox")).toBeDisabled();
  await expect(nestedToggle).toHaveAttribute(
    "title",
    "Use the values layout to configure drill-down for individual columns.",
  );
});

test("linked record details stay in place when realtime rows reorder and leave the page", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const tableWindow = await state.db.windows!.findOne(usersWindowFilter);
  if (!tableWindow) throw new Error("Expected the users table window");
  const newUsers = Array.from({ length: 25 }, (_, index) => ({
    name: `Aardvark ${index}`,
    email: `reorder-${index}@example.com`,
  }));
  try {
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
      sort: [{ key: "name", asc: true }],
      options: {
        ...tableWindow.options,
        viewAs: { type: "table" },
        refresh: { type: "Realtime", throttleSeconds: 0 },
      },
    });
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${tableWindow.workspace_id}`,
    );
    const rows = page
      .locator('[data-table-name="users"]')
      .getByTestId("TableBody")
      .getByRole("row");
    const taskButton = rows
      .getByTestId("LinkedColumn.OpenRecord")
      .filter({ hasText: "Open two" });
    await expect(rows.first()).toContainText("Alice");
    await taskButton.click();
    const detail = page.locator(".DetailedCardPopup");
    await expect(detail.locator(".SmartCardHeader")).toContainText("Open two");
    await expect(detail).toBeInViewport();
    const originalBounds = await detail.boundingBox();

    await project.db.users!.insert!(newUsers.slice(0, 1));
    await expect(rows.nth(1)).toContainText("Alice");
    await expect.poll(() => detail.boundingBox()).toEqual(originalBounds);

    await project.db.users!.insert!(newUsers.slice(1));
    await expect(taskButton).toHaveCount(0);
    await expect(detail.locator(".SmartCardHeader")).toContainText("Open two");
    await expect.poll(() => detail.boundingBox()).toEqual(originalBounds);
    await project.db.tasks!.update!(
      { title: "Open two" },
      { title: "Updated task" },
    );
    await expect(detail.locator(".SmartCardHeader")).toContainText(
      "Updated task",
    );
    await detail.getByTestId("Popup.close").click();
    await expect(detail).toHaveCount(0);
  } finally {
    await project.db.tasks!.update!(
      { title: "Updated task" },
      { title: "Open two" },
    );
    await project.db.users!.delete!({
      "email.$in": newUsers.map(({ email }) => email),
    });
    await state.db.windows!.update(usersWindowFilter, {
      columns: tableWindow.columns,
      sort: tableWindow.sort,
      options: tableWindow.options,
    });
    project.disconnect();
    state.disconnect();
  }
});

test("computed linked columns discover parameters, persist edits and drill into aggregates", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  expect(originalWindow).toBeTruthy();
  try {
    expect(project.joins).toContainEqual({
      tables: ["users", "computed_events"],
      on: "scored",
      paramsSchema: {
        minimum: { type: "number", title: "Minimum score" },
        label: { enum: ["alpha", "beta"], optional: true },
      },
      supportsMultiHop: true,
    });
    expect(project.joins).toContainEqual({
      tables: ["users", "computed_events"],
      on: [{ id: "owner_id" }],
      supportsMultiHop: true,
    });
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        { name: "id", show: false },
        { name: "name", show: true },
      ],
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.dashboardUrl);
    const users = page.locator('[data-table-name="users"]');
    await users.getByTestId("AddColumnMenu").click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="Referenced"]')
      .click();
    const selector = page.getByTestId("JoinPathSelectorV2");
    await expect(
      selector.locator('[data-key="computed_events"]'),
    ).toBeVisible();
    await selector.locator('[data-key="computed_events (scored)"]').click();
    const parameterEditor = page.getByTestId("JoinPathParameters");
    await expect(
      parameterEditor.getByRole("button", { name: "Apply parameters" }),
    ).toBeDisabled();
    await parameterEditor.locator('input[type="number"]').fill("15");
    await parameterEditor
      .getByRole("button", { name: "Apply parameters" })
      .click();
    await page.getByTestId("LinkedColumn.Add").click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return (window!.columns as ColumnConfig[]).find(
          (column) => column.nested,
        )?.nested?.path;
      })
      .toEqual([
        { table: "computed_events", on: "scored", params: { minimum: 15 } },
      ]);
    const createdWindow = await state.db.windows!.findOne(usersWindowFilter);
    const createdColumn = (createdWindow!.columns as ColumnConfig[]).find(
      (column) => column.nested,
    )!;
    await page.reload();
    const alice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    await expect(alice).toContainText("beta");
    await expect(alice).not.toContainText("alpha");
    await users.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    await page
      .getByTestId("SearchList.List")
      .locator(`[data-key=${JSON.stringify(createdColumn.name)}]`)
      .getByTestId("W_TableMenu_ColumnList.options")
      .click();
    await page
      .getByTestId("W_TableMenu_ColumnList.linkedColumnOptions")
      .click();
    await expect(page.getByTestId("JoinPathSelectorV2")).toContainText(
      "Computed Events (scored)",
    );
    await page.getByRole("button", { name: "Edit parameters" }).click();
    await expect(parameterEditor.locator('input[type="number"]')).toHaveValue(
      "15",
    );
    await parameterEditor.locator('input[type="number"]').fill("0");
    await parameterEditor
      .getByRole("button", { name: "Apply parameters" })
      .click();
    await page.getByTestId("LinkedColumn.Add").click();
    const editedColumn = {
      ...createdColumn,
      nested: {
        ...createdColumn.nested!,
        path: [
          { table: "computed_events", on: "scored", params: { minimum: 0 } },
        ],
      },
    };
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return (window!.columns as ColumnConfig[]).find(
          (column) => column.nested,
        );
      })
      .toEqual(editedColumn);
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        { name: "id", show: false },
        { name: "name", show: true },
        {
          ...editedColumn,
          nested: {
            ...editedColumn.nested,
            display: { type: "values", labels: "none" },
            columns: [
              ...editedColumn.nested.columns.map((column) => ({
                ...column,
                show: false,
              })),
              {
                name: "Count",
                show: true,
                display: "drillable-records",
                computedConfig: {
                  column: undefined,
                  tsDataType: "string",
                  udt_name: "int8",
                  funcDef: {
                    key: "$countAll",
                    label: "Count",
                    subLabel: "",
                    isAggregate: true,
                  },
                },
              },
            ],
          },
        },
      ] satisfies ColumnConfig[],
    });
    await page.reload();
    await expect(alice.getByTestId("LinkedColumn.OpenRecords")).toHaveText("2");
    await alice.getByTestId("LinkedColumn.OpenRecords").click();
    const records = page.getByTestId("Popup.content").last();
    await expect(records).toContainText("alpha");
    await expect(records).toContainText("beta");
    await expect(records).not.toContainText("bob");
    await page.getByTestId("Popup.close").last().click();
    await users.getByTestId("dashboard.window.toggleFilterBar").click();
    await users.getByTestId("SmartAddFilter").click();
    await page.getByTestId("SmartAddFilter.JoinTo").click();
    await page
      .getByTestId("JoinPathSelectorV2")
      .locator('[data-key="computed_events (scored)"]')
      .click();
    await parameterEditor.locator('input[type="number"]').fill("15");
    await parameterEditor
      .getByRole("button", { name: "Apply parameters" })
      .click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="label"]')
      .last()
      .click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return window!.filter;
      })
      .toEqual([
        expect.objectContaining({
          type: "$existsJoined",
          path: [
            { table: "computed_events", on: "scored", params: { minimum: 15 } },
          ],
        }),
      ]);
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalWindow!.columns,
      filter: originalWindow!.filter,
      options: originalWindow!.options,
    });
    state.disconnect();
    project.disconnect();
  }
});

/* Newer Chromium versions report flex-start and flex-end as flow-start and flow-end. */
const flexStart = /^(flex|flow)-start$/;
const flexEnd = /^(flex|flow)-end$/;

test("cards align header controls and wrap content-sized actions only when space is limited", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  let project = await deployment.connectProjectAs("admin");
  const connection = await state.db.connections!.findOne({ name: config.id });
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalAlice = await project.db.users!.findOne!({ name: "Alice" });
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const sync = async () => {
    await page.goto("about:blank");
    ({ project } = await deployment.syncSchema());
  };
  const emailLabel = "Contact email";
  const columns: ColumnConfig[] = [
    { name: "name", show: true },
    { name: "email", show: true, label: emailLabel },
    { name: "id", show: true },
    { name: "manager_id", show: false },
    { name: "action", show: false },
    { name: "review_action", show: false },
    {
      name: "inspect",
      show: true,
      format: { type: "Action", params: { methodName: "inspectUser" } },
    },
    {
      name: "actions",
      show: true,
      format: {
        type: "ActionColumns",
        params: {
          actions: [{ columnName: "action" }, { methodName: "inspectEmail" }],
        },
      },
    },
  ];
  const options = {
    ...originalWindow!.options,
    showFilters: false,
    viewAs: { type: "card", maxCardRowHeight: 1, maxCardWidth: "700px" },
  } as const;
  try {
    await state.db.windows!.update(usersWindowFilter, { columns, options });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const card = page
      .locator('[data-table-name="users"]')
      .getByTestId("CardView.row")
      .filter({ hasText: "Alice" });
    const header = card.locator(".CardHeader");
    const body = card.locator(".CardBody");
    const actions = card.locator(".CardAction");
    const actionGroup = card.locator(".CardActions");
    const fields = body.locator(":scope > div:not(.CardActions)");
    /* Card view keeps row insertion available when the filter bar is hidden. */
    const insertRowButton = page
      .locator('[data-table-name="users"]')
      .getByTestId("Window.W_QuickMenu")
      .getByTestId("dashboard.window.rowInsert");
    await expect(insertRowButton).toBeVisible();
    await insertRowButton.click();
    await expect(page.getByTestId("SmartForm")).toBeVisible();
    await page.getByTestId("SmartForm.close").click();
    await state.db.windows!.update(usersWindowFilter, {
      options: { ...options, hideInsertButton: true },
    });
    await expect(insertRowButton).toHaveCount(0);
    await state.db.windows!.update(usersWindowFilter, { options });
    await expect(insertRowButton).toBeVisible();
    const em = await card.evaluate((el) =>
      parseFloat(getComputedStyle(el).fontSize),
    );
    await expect(card).toHaveCSS("border-radius", "0px");
    await expect(header).toHaveCSS("padding-top", `${1.25 * em}px`);
    await expect(body).toHaveCSS("padding-left", `${1.25 * em}px`);
    await expect(card).toHaveCSS("margin-top", "0px");
    expect(await card.evaluate((element) => element.clientWidth)).toBe(
      await card.evaluate((element) => element.parentElement!.clientWidth),
    );
    const inspectUser = card.getByRole("button", {
      name: "inspectUser",
      exact: true,
    });
    await expect(inspectUser).toBeVisible();
    await expect(actions).toHaveCount(2);
    await expect(card.locator(".CardView_content")).toHaveCSS(
      "flex-direction",
      "column",
    );
    const fieldBox = await fields.boundingBox();
    const actionBox = await actionGroup.boundingBox();
    expect(actionBox!.x).toBeGreaterThanOrEqual(fieldBox!.x + fieldBox!.width);
    expect(actionBox!.y).toBeLessThan(fieldBox!.y + fieldBox!.height);
    expect(actionBox!.y + actionBox!.height).toBeGreaterThan(fieldBox!.y);
    expect(actionBox!.width).toBeLessThan(
      (await body.boundingBox())!.width - 2.5 * em,
    );
    expect((await inspectUser.boundingBox())!.width).toBeLessThan(
      actionBox!.width / 2,
    );
    await inspectUser.click();
    await expect(page.getByTestId("ActionPopup")).toBeVisible();
    await page.getByTestId("Popup.close").last().click();

    const originalViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 900 });
    await expect(async () => {
      const narrowFieldBox = (await fields.boundingBox())!;
      const wrappedActionBox = (await actionGroup.boundingBox())!;
      expect(wrappedActionBox.y).toBeGreaterThanOrEqual(
        narrowFieldBox.y + narrowFieldBox.height,
      );
      expect(wrappedActionBox.width).toBeCloseTo(
        (await body.boundingBox())!.width - 2.5 * em,
        0,
      );
    }).toPass({ timeout: 5_000 });
    await page.setViewportSize(originalViewport);

    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((column) =>
        column.name === "id" ? { ...column, show: false } : column,
      ),
    });
    await expect(card.locator(".CardView_content")).toHaveCSS(
      "flex-direction",
      "row",
    );
    expect((await body.boundingBox())!.x).toBeGreaterThanOrEqual(
      (await header.boundingBox())!.x + (await header.boundingBox())!.width,
    );
    await card.screenshot({ path: test.info().outputPath("compact-card.png") });

    const longName = `Alice${"LongUnbrokenName".repeat(40)}`;
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: longName },
    );
    /* Details without a layout stay compact even with a long title. */
    await card.getByRole("button", { name: longName, exact: true }).click();
    const unconfiguredDetails = page.getByRole("dialog").last();
    await expect(unconfiguredDetails.locator(".SmartCard")).toBeVisible();
    const detailsHeader = unconfiguredDetails.locator(".SmartCardHeader");
    await expect(detailsHeader.getByTitle("Name", { exact: true })).toHaveText(
      longName,
    );
    await expect(
      detailsHeader.getByTitle(emailLabel, { exact: true }),
    ).toHaveText(originalAlice!.email);
    expect(
      (await unconfiguredDetails.boundingBox())!.width,
    ).toBeLessThanOrEqual(700);
    await page.getByTestId("Popup.close").last().click();
    await page.setViewportSize({ width: 420, height: 900 });
    await expect(card.locator(".CardView_content")).toHaveCSS(
      "flex-direction",
      "column",
    );
    await expect(header).toContainText(longName);
    const summaryTitle = card.getByRole("button", {
      name: longName,
      exact: true,
    });
    await expect(summaryTitle).toHaveCSS("white-space", "nowrap");
    await expect(summaryTitle.locator(":scope > span")).toHaveCSS(
      "text-overflow",
      "ellipsis",
    );
    expect(
      await summaryTitle
        .locator(":scope > span")
        .evaluate((element) => element.scrollWidth > element.clientWidth),
    ).toBe(true);
    await card.hover();
    const controls = card.locator(".CardHeader_controls");
    const titleBox = await header.locator(":scope > .flex-col").boundingBox();
    const controlsBox = await controls.boundingBox();
    expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(controlsBox!.x);
    expect(controlsBox!.x + controlsBox!.width).toBeLessThanOrEqual(
      (await header.boundingBox())!.x + (await header.boundingBox())!.width,
    );
    expect(
      await card.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await card.getByTestId("dashboard.window.viewEditRow").click();
    await expect(page.getByTestId("Popup.content").last()).toBeVisible();
    await page.getByTestId("Popup.close").last().click();
    await card.screenshot({ path: test.info().outputPath("narrow-card.png") });
    await page.setViewportSize(originalViewport);

    /* Explicit lists keep IDs out of summaries and place actions in details. */
    await state.db.connections!.update(
      { id: connection!.id },
      {
        table_options: {
          ...connection!.table_options,
          users: {
            ...connection!.table_options?.users,
            referenceDisplay: { columns: [{ name: "name" }] },
            columns: {
              ...connection!.table_options?.users?.columns,
              email: {
                style: { type: "Fixed", textColor: "#1e40af" },
              },
              manager_id: { idx: 0 },
              id: { idx: 1 },
              inspect: {
                format: columns.find((column) => column.name === "inspect")!
                  .format,
              },
              actions: {
                format: columns.find((column) => column.name === "actions")!
                  .format,
              },
            },
            card: {
              ...connection!.table_options?.users?.card,
              summaryFields: ["manager_id"],
              layoutSections: [
                {
                  items: [
                    "action",
                    "review_action",
                    { key: "inspect", labelPlacement: "hidden" },
                    { key: "actions", labelPlacement: "hidden" },
                  ],
                },
              ],
            },
          },
        },
      },
    );
    const updatedConnection = await state.db.connections!.findOne({
      id: connection!.id,
    });
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(updatedConnection!.table_options)};
        module.exports.functions.admins.functions.inspectEmail.display = {
          action: { conditions: [{
            filter: { $and: [{ fieldName: "email", type: "=", value: "alice@example.com" }] },
            value: { text: "Inspect recipient", cardPlacement: "header" }
          }] }
        };`,
    );
    await sync();
    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((column) =>
        column.name === "manager_id" ? { ...column, show: true } : column,
      ),
      options,
    });
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    await expect(body.locator('[data-card-field="id"]')).toHaveCount(0);
    await expect(body.locator(":scope > div > .text-2")).toHaveText(
      "Manager Id",
    );
    await expect(body.locator(":scope > div > .o-auto")).toHaveText(["Bob"]);
    /* Other automatic actions remain in the summary beside the explicit layout. */
    await expect(actions).toHaveCount(1);
    await expect(inspectUser).toHaveCount(0);
    const recipientButton = { name: "Inspect recipient", exact: true };
    await expect(header.getByRole("button", recipientButton)).toHaveText(
      recipientButton.name,
    );

    /* Detail sections include empty fields; unlisted fields need expansion. */
    await card.getByRole("button", { name: longName, exact: true }).click();
    const details = page.getByTestId("Popup.content").last();
    const detailFields = details.locator(".SmartCardCol");
    await expect(details.locator(".SmartCard")).toHaveCount(1);
    await expect(details.getByRole("button", recipientButton)).toHaveText(
      recipientButton.name,
    );
    await expect(details.getByTestId("GroupedFilterControl")).toHaveCount(0);
    /* The card owns its title and keeps Close inside its top-right corner on narrow screens. */
    await expect(page.getByTestId("Popup.header")).toHaveCount(0);
    await expect(details.getByText(longName, { exact: true })).toHaveCount(1);
    await page.setViewportSize({ width: 420, height: 900 });
    const detailCard = details.locator(".SmartCard");
    const detailPopup = page.getByRole("dialog").last();
    await expect(detailPopup).toHaveCSS("border-width", "0px");
    await expect(detailPopup).toHaveCSS("box-shadow", "none");
    await expect(details).toHaveCSS("padding", "0px");
    await expect(detailCard).toHaveCSS("border-width", "1px");
    await expect(detailCard).toHaveCSS("border-radius", `${em}px`);
    await expect(detailCard.locator(".SmartCardContent")).toHaveCSS(
      "padding-left",
      `${1.25 * em}px`,
    );
    const closeDetails = detailCard.getByRole("button", {
      name: "Close",
      exact: true,
    });
    await expect(closeDetails).toBeInViewport({ ratio: 1 });
    const detailCardBox = (await detailCard.boundingBox())!;
    const closeDetailsBox = (await closeDetails.boundingBox())!;
    const detailHeaderBox = (await details
      .locator(".SmartCardHeader")
      .boundingBox())!;
    expect(closeDetailsBox.y - detailCardBox.y).toBeCloseTo(1.25 * em + 1);
    const closeRightInset =
      detailCardBox.x +
      detailCardBox.width -
      closeDetailsBox.x -
      closeDetailsBox.width;
    expect(closeRightInset).toBeCloseTo(0.875 * em + 1);
    expect(detailHeaderBox.x + detailHeaderBox.width).toBeLessThanOrEqual(
      closeDetailsBox.x,
    );
    await expect(page.getByTestId("SmartForm")).toHaveCount(0);
    await expect(detailFields.locator("label")).toHaveText(["Manager Id"]);
    await expect(details.locator(".SmartCardHeader")).toContainText(longName);
    await expect(details.getByText(longName, { exact: true })).toHaveCSS(
      "white-space",
      "normal",
    );
    await expect(details.locator(".SmartCardHeader")).toHaveCSS(
      "display",
      "flex",
    );
    await expect(details.getByText(longName, { exact: true })).toHaveCSS(
      "text-align",
      "left",
    );
    await expect(details.locator(".RecordSummary_subHeader")).toHaveCSS(
      "justify-content",
      flexStart,
    );
    await expect(details.getByText(longName, { exact: true })).toHaveCSS(
      "font-weight",
      "700",
    );
    await expect(
      details.getByText(originalAlice!.email, { exact: true }),
    ).toHaveCSS("color", "rgb(30, 64, 175)");
    await expect(detailFields.nth(0)).toContainText("Bob");
    const detailActions = details.locator(".SmartCardFooter > .CardActions");
    await expect(details.locator(".SmartCardContent .CardActions")).toHaveCount(
      0,
    );
    await expect(
      detailActions.getByRole("button", recipientButton),
    ).toHaveCount(0);
    await expect(detailActions).toHaveCSS("justify-content", flexEnd);
    await expect(detailActions.locator(".CardAction")).toHaveCount(4);
    await expect(detailActions).toBeInViewport({ ratio: 1 });
    await expect(detailActions.locator("label")).toHaveCount(0);
    await expect(
      detailActions.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
    await closeDetails.click();
    await expect(detailCard).toHaveCount(0);
    await page.setViewportSize(originalViewport);

    await page
      .locator('[data-table-name="users"]')
      .getByTestId("CardView.row")
      .locator(".CardHeader")
      .getByRole("button", { name: "Bob", exact: true })
      .click();
    await expect(detailActions.locator(".CardAction")).toHaveCount(5);
    await expect(details).toContainText("bob@example.com");
    await expect(details).not.toContainText(originalAlice!.email);
    await page.getByTestId("Popup.close").last().click();

    /* Multiple sublabels share a row and keep separators with their values when wrapped. */
    appendFileSync(
      sourcePath,
      '\nmodule.exports.connection.table_options.users.card.subHeaderColumns = ["email", "id"];',
    );
    await sync();
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    await card.getByRole("button", { name: longName, exact: true }).click();
    for (const cardHeader of [header, details.locator(".SmartCardHeader")]) {
      const subHeader = cardHeader.locator(".RecordSummary_subHeader");
      const emailValue = subHeader.getByText(originalAlice!.email, {
        exact: true,
      });
      const idValue = subHeader.getByText(String(originalAlice!.id), {
        exact: true,
      });
      const separator = subHeader.getByText("·", { exact: true });
      await expect(emailValue).toHaveCSS("color", "rgb(30, 64, 175)");
      await expect(idValue).toBeVisible();
      await expect(separator).toHaveCount(1);
      const emailBox = (await emailValue.boundingBox())!;
      const idBox = (await idValue.boundingBox())!;
      expect(idBox.x).toBeGreaterThan(emailBox.x);
      expect(idBox.y).toBeLessThan(emailBox.y + emailBox.height);
      expect(idBox.y + idBox.height).toBeGreaterThan(emailBox.y);

      await subHeader.evaluate((element, width) => {
        element.style.width = `${width}px`;
      }, Math.ceil(emailBox.width));
      const wrappedEmailBox = (await emailValue.boundingBox())!;
      const wrappedIdBox = (await idValue.boundingBox())!;
      const separatorBox = (await separator.boundingBox())!;
      expect(wrappedIdBox.y).toBeGreaterThanOrEqual(
        wrappedEmailBox.y + wrappedEmailBox.height,
      );
      expect(separatorBox.x).toBeLessThan(wrappedIdBox.x);
      expect(separatorBox.y).toBeLessThan(wrappedIdBox.y + wrappedIdBox.height);
      expect(separatorBox.y + separatorBox.height).toBeGreaterThan(
        wrappedIdBox.y,
      );
      expect(
        await subHeader.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    }
    await page.getByTestId("Popup.close").last().click();
    /* Linked summary cards keep detail-section actions beside Edit, even when their section is collapsed. */
    await state.db.windows!.update(usersWindowFilter, {
      table_name: "tasks",
      options: { ...options, viewAs: { type: "table" } },
      columns: [
        { name: "title", show: true },
        {
          name: "assignees",
          show: true,
          nested: {
            path: [{ table: "users", on: [{ user_id: "id" }] }],
            columns: [
              {
                name: "count",
                show: true,
                display: "drillable-records",
                computedConfig: {
                  funcDef: {
                    key: "$countAll",
                    label: "Count",
                    subLabel: "",
                    isAggregate: true,
                  },
                  column: undefined,
                  tsDataType: "string",
                  udt_name: "int8",
                },
              },
            ],
          },
        },
      ],
    });
    await page
      .getByRole("row")
      .filter({ hasText: "Open one" })
      .getByTestId("LinkedColumn.OpenRecords")
      .click();
    const summary = page.getByTestId("SmartCardList").locator(".SmartCard");
    const summaryAction = summary.getByRole("button", recipientButton);
    await expect(summaryAction).toHaveText(recipientButton.name);
    await expect(
      summary.locator(".SmartCardContent").getByRole("button", recipientButton),
    ).toHaveCount(0);
    const summaryActionBox = (await summaryAction.boundingBox())!;
    const editBox = (await summary
      .getByTestId("SmartCard.viewEditRow")
      .boundingBox())!;
    expect(summaryActionBox.x + summaryActionBox.width).toBeLessThanOrEqual(
      editBox.x,
    );
    expect(Math.abs(summaryActionBox.y - editBox.y)).toBeLessThan(4);
    /* Refreshing a card must preserve its open row editor through header transitions. */
    const listHeader = page.getByTestId("Popup.header").first();
    await listHeader.getByTestId("SmartCardList.toggleFilterBar").click();
    const listSortButton = listHeader.locator("button.select-button");
    await summary.getByTestId("SmartCard.viewEditRow").click();
    const rowEditor = page.getByTestId("SmartForm").last();
    const nameInput = rowEditor.getByRole("textbox", {
      name: "Name",
      exact: true,
    });
    await nameInput.fill("Unsaved card edit");
    for (const [email, sortColumn] of [
      ["paused@example.com", "id"],
      ["alice@example.com", "name"],
    ] as const) {
      await project.db.users!.update!({ id: originalAlice!.id }, { email });
      /* The linked-record list is static; sorting refreshes it without closing the editor. */
      await listSortButton.dispatchEvent("click");
      await page
        .getByTestId("SearchList.List")
        .locator(`[data-key="${sortColumn}"]`)
        .click();
      await expect(summaryAction).toHaveCount(
        email === "alice@example.com" ? 1 : 0,
      );
      await expect(nameInput).toHaveValue("Unsaved card edit");
    }
    /* Closing the linked list unmounts the card while its draft is open. */
    await page.getByTestId("Popup.close").first().dispatchEvent("click");
    await expect(summary).toHaveCount(0);
    await expect(nameInput).toHaveValue("Unsaved card edit");
    await page.getByTestId("Popup.close").last().click();
    await page.getByTestId("SmartForm.close.confirm").click();
  } finally {
    writeFileSync(sourcePath, originalSource);
    await sync();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        options: originalWindow!.options,
      },
    );
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: "Alice", email: originalAlice!.email },
    );
    state.disconnect();
    project.disconnect();
  }
});

test("sectioned cards order fields independently of table visibility and reveal unlisted fields", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const originalViewport = page.viewportSize()!;
  const sync = async () => {
    await page.goto("about:blank");
    await deployment.syncSchema();
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
  };
  try {
    appendFileSync(
      sourcePath,
      `\nmodule.exports.connection.table_options.users = ${JSON.stringify({
        card: {
          headerColumn: "name",
          summaryFields: ["email"],
          layoutSections: [
            {
              header: "Reporting",
              columns: 2,
              items: [
                { key: "manager_id", labelPlacement: "hidden", columnSpan: 2 },
              ],
            },
            {
              header: "Identity",
              columns: 1,
              items: [{ key: "id", labelPlacement: "inline" }],
            },
            { header: "Unavailable", items: ["dropped_column"] },
          ],
        },
        columns: {
          name: { show: false },
          email: { show: false },
          name_copy: {
            label: "Name copy",
            show: false,
            computedConfig: {
              column: "name",
              funcDef: {
                key: "$upper",
                label: "Uppercase",
                subLabel: "",
                isAggregate: false,
              },
              tsDataType: "string",
              udt_name: "text",
            },
          },
        },
      })};`,
    );
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        "name",
        "email",
        "id",
        "manager_id",
        "action",
        "review_action",
      ].map((name) => ({ name, show: name === "id" })),
      options: {
        ...originalWindow!.options,
        viewAs: { type: "card", cardCellMinWidth: "50%" },
      },
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await sync();
    const card = page
      .locator('[data-table-name="users"]')
      .getByTestId("CardView.row")
      .filter({ hasText: "Alice" });
    await expect(card.locator(".CardHeader")).toContainText("Alice");
    await expect(card.locator("[data-card-field]")).toHaveCount(2);
    const defaultActions = card.locator('[data-card-field="Actions"]');
    await expect(defaultActions).toBeVisible();
    await expect(
      defaultActions.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
    await expect(card.locator('[data-card-field="email"]')).toContainText(
      "alice@example.com",
    );
    await expect(card.locator('[data-card-field="email"]')).toHaveCSS(
      "min-width",
      "50%",
    );

    /* Editing table columns from card mode must preserve table visibility. */
    await page
      .locator('[data-table-name="users"]')
      .getByTestId("dashboard.window.menu")
      .click();
    await page.getByText("Columns", { exact: true }).click();
    const columnList = page.getByTestId("SearchList.List");
    await expect(
      columnList.locator('[data-key="id"]').getByRole("checkbox"),
    ).toBeChecked();
    for (const name of ["name", "email"]) {
      await expect(
        columnList.locator(`[data-key="${name}"]`).getByRole("checkbox"),
      ).not.toBeChecked();
    }
    await columnList.locator('[data-key="name"] .LABELWRAPPER').click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return window!.columns?.map(({ name, show }) => ({ name, show }));
      })
      .toEqual(
        expect.arrayContaining([
          { name: "id", show: true },
          { name: "name", show: true },
          { name: "email", show: false },
        ]),
      );
    await page.getByTestId("Popup.close").last().click();
    await card.getByRole("button", { name: "Alice", exact: true }).click();
    const details = page.getByTestId("Popup.content").last();
    const sections = details.locator(".SmartCardSection");
    await expect(details.locator(".SmartCardSummaryFields")).toContainText(
      "alice@example.com",
    );
    const footerActions = details.locator(".SmartCardFooter");
    await expect(footerActions.getByRole("group")).toHaveCSS(
      "justify-content",
      flexEnd,
    );
    await expect(
      footerActions.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
    await expect(sections.locator("h3")).toHaveText(["Reporting", "Identity"]);
    await expect(sections.first()).toHaveCSS("border-top-width", "1px");
    await expect(sections.nth(1)).toHaveCSS("border-top-width", "1px");
    await expect(sections.locator("h3").first()).toHaveCSS(
      "text-align",
      "left",
    );
    const reportingField = sections.nth(0).locator(".SmartCardCol");
    await expect(reportingField).toHaveCount(1);
    await expect(reportingField).toContainText("Bob");
    await expect(reportingField.locator("label")).toHaveCount(0);
    await expect(reportingField).toHaveCSS("grid-column", "span 2");
    await expect(sections.nth(1).locator(".SmartCardCol")).toHaveCSS(
      "flex-direction",
      "row",
    );
    await expect(details.getByText("Name copy", { exact: true })).toHaveCount(
      0,
    );
    const moreDetails = details.getByRole("button", { name: "More details" });
    await moreDetails.click();
    await expect(sections.locator("h3")).toHaveText([
      "Reporting",
      "Identity",
      "Additional fields",
    ]);
    await expect(sections.last()).toContainText("Name copy");
    await expect(sections.last()).toContainText("ALICE");
    await expect(
      sections.last().getByRole("button", { name: "inspectUser", exact: true }),
    ).toHaveCount(0);
    await expect(moreDetails).toHaveAttribute("aria-expanded", "true");
    await moreDetails.click();
    await expect(moreDetails).toHaveAttribute("aria-expanded", "false");
    await expect(sections).toHaveCount(2);
    await test.info().attach("sectioned-card", {
      body: await details.screenshot(),
      contentType: "image/png",
    });

    /* Collapse spans within narrow cards without changing field order or overflowing. */
    await page.setViewportSize({ width: 420, height: 700 });
    await expect(reportingField).toHaveCSS("grid-column", "1 / -1");
    await expect
      .poll(() =>
        details
          .locator(".SmartCardSections")
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      )
      .toBe(true);
    await details.getByTestId("Popup.close").click();
    await card.getByRole("button", { name: "Alice", exact: true }).click();
    await expect(details.getByText("Name copy", { exact: true })).toHaveCount(
      0,
    );
    await details.getByTestId("Popup.close").click();

    /* Inline sections size fields to content, preserve labels and wrap when narrow. */
    appendFileSync(
      sourcePath,
      `
      const userCard = module.exports.connection.table_options.users.card;
      Object.assign(userCard, ${JSON.stringify({
        summaryFields: [],
        excludeFromAdditional: ["name_copy", "manager_id"],
        layoutSections: [
          {
            header: "Overview",
            layout: "inline",
            items: [
              { key: "id", labelPlacement: "inline" },
              { key: "manager_id", labelPlacement: "hidden" },
              "email",
              "name_copy",
            ],
          },
        ],
      })});`,
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await sync();
    await card.getByRole("button", { name: "Alice", exact: true }).click();
    const inlineSection = sections.locator(".SmartCardSectionFields");
    await expect(details.locator(".SmartCardSummaryFields")).toHaveCount(0);
    await expect(sections.first()).toHaveCSS("border-top-width", "0px");
    const inlineFields = inlineSection.locator(".SmartCardCol");
    await expect(inlineFields).toHaveCount(4);
    await expect(inlineSection).toHaveCSS("display", "flex");
    await expect(inlineSection).toHaveCSS("flex-wrap", "wrap");
    await expect(inlineFields.nth(0)).toHaveCSS("flex-direction", "row");
    await expect(inlineFields.nth(1).locator("label")).toHaveCount(0);
    await expect(inlineFields.nth(2).locator("label")).toHaveText("Email");
    await expect(inlineFields.nth(3)).toContainText("ALICE");
    const getFieldBounds = () =>
      inlineFields.evaluateAll((elements) =>
        elements.map((element) => {
          const { top, width } = element.getBoundingClientRect();
          return { top, width };
        }),
      );
    await expect
      .poll(
        async () =>
          new Set((await getFieldBounds()).map(({ top }) => top)).size,
      )
      .toBe(1);
    const [idBounds, , emailBounds] = await getFieldBounds();
    expect(emailBounds!.width).toBeGreaterThan(idBounds!.width);

    await page.setViewportSize({ width: 320, height: 700 });
    await expect
      .poll(
        async () =>
          new Set((await getFieldBounds()).map(({ top }) => top)).size,
      )
      .toBeGreaterThan(1);
    const [firstField, secondField] = await getFieldBounds();
    expect(firstField!.top).toBe(secondField!.top);
    await expect
      .poll(() =>
        inlineSection.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      )
      .toBe(true);
    await details.getByTestId("Popup.close").click();

    /* Empty lists keep the header and default actions visible. */
    appendFileSync(
      sourcePath,
      `
      userCard.layoutSections = [];
      `,
    );
    await sync();
    await expect(card.locator("[data-card-field]")).toHaveCount(1);
    await expect(defaultActions).toBeVisible();
    await card.getByRole("button", { name: "Alice", exact: true }).click();
    await expect(details.locator(".CardActions .CardAction")).toHaveCount(1);
    await expect(
      details.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
    await moreDetails.click();
    await expect(details.locator(".SmartCardSection h3")).toHaveText(
      "Additional fields",
    );
    await expect(details.locator(".SmartCardSection")).toContainText(
      "alice@example.com",
    );
    await expect(details.locator(".SmartCardSection")).not.toContainText(
      "Name copy",
    );
    await expect(details.locator(".SmartCardSection")).not.toContainText("Bob");
    await details.getByTestId("Popup.close").click();

    /* Switching back to table defaults keeps the generated actions column. */
    await state.db.windows!.update(usersWindowFilter, {
      columns: null,
      options: { ...originalWindow!.options, viewAs: { type: "table" } },
    });
    await expect(
      page.locator('[role="columnheader"][data-key="Actions"]'),
    ).toBeVisible();
  } finally {
    writeFileSync(sourcePath, originalSource);
    await page.goto("about:blank");
    await deployment.syncSchema();
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalWindow!.columns,
      options: originalWindow!.options,
    });
    await page.setViewportSize(originalViewport);
    state.disconnect();
  }
});

test("configured card views preserve their display settings and quick filters", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const workspace = {
    ...config.workspaces[0]!,
    name: "Configured cards",
    windows: [
      {
        id: "users",
        type: "table",
        table_name: "users",
        viewAs: { type: "card", hideEmptyCardCells: false },
        filterOperand: "OR",
        quickFilterGroups: {
          People: {
            toggledFilterName: "Alice",
            filters: {
              Alice: { fieldName: "name", type: "$eq", value: "Alice" },
            },
          },
        },
      },
    ],
  } satisfies WorkspaceInsertModel;
  const [cardWindow] = workspace.windows;
  if (!cardWindow) throw new Error("Card workspace window is missing");
  try {
    appendFileSync(
      sourcePath,
      `\nmodule.exports.workspaces.push(${JSON.stringify(workspace)});`,
    );
    await deployment.syncSchema();
    const savedWorkspace = await state.db.workspaces!.findOne({
      name: workspace.name,
    });
    const savedWindow = await state.db.windows!.findOne({
      workspace_id: savedWorkspace!.id,
    });
    expect(savedWindow!.options).toMatchObject({
      viewAs: cardWindow.viewAs,
      filterOperand: "OR",
      quickFilterGroups: cardWindow.quickFilterGroups,
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${savedWorkspace!.id}`,
    );
    const cards = page.getByTestId("CardView.row");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("alice@example.com");
    await expect(page.getByTestId("QuickFilterGroupsControl")).toContainText(
      "Alice",
    );
  } finally {
    await page.goto("about:blank");
    writeFileSync(sourcePath, originalSource);
    await deployment.syncSchema();
    await state.db.windows!.delete({
      $existsJoined: { workspaces: { name: workspace.name } },
    });
    await state.db.workspaces!.delete({ name: workspace.name });
    state.disconnect();
  }
});

test("sectioned cards fetch Kanban grouping and ordering fields outside the summary", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  try {
    appendFileSync(
      sourcePath,
      `\nmodule.exports.connection.table_options.tasks.card = ${JSON.stringify({
        headerColumn: "title",
        summaryFields: ["due"],
        layoutSections: [{ items: ["status", "user_id"] }],
      })};`,
    );
    await deployment.syncSchema();
    await state.db.windows!.update(usersWindowFilter, {
      table_name: "tasks",
      columns: ["id", "title", "due", "status", "user_id"].map((name) => ({
        name,
        show: false,
      })),
      options: {
        ...originalWindow!.options,
        viewAs: {
          type: "card",
          cardGroupBy: "status",
          cardOrderBy: "user_id",
        },
      },
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const tasks = page.locator(`[data-box-id="${originalWindow!.id}"]`);
    const groups = tasks.getByTestId("CardView.group");
    await expect(groups).toHaveCount(2);
    await expect(
      tasks.locator('[data-key="open"]').getByTestId("CardView.row"),
    ).toHaveCount(2);
    await expect(
      tasks.locator('[data-key="closed"]').getByTestId("CardView.row"),
    ).toContainText(["Bob", "Bob", "Closed one"]);
    await expect(
      tasks.locator('[data-card-field="status"], [data-card-field="user_id"]'),
    ).toHaveCount(0);

    /* The ordering key must be fetched as well as used by the server's ORDER BY. */
    await tasks.getByTestId("dashboard.window.menu").click();
    await page.getByText("Current query", { exact: true }).click();
    await page
      .getByRole("button", { name: "Show Prostgles API query" })
      .click();
    const query = await getMonacoValue(page, ".table-menu");
    expect(query).toContain('"status": 1');
    expect(query).toContain('"user_id": 1');
    await page.getByTestId("Popup.close").last().click();
  } finally {
    await page.goto("about:blank");
    writeFileSync(sourcePath, originalSource);
    await deployment.syncSchema();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        options: originalWindow!.options,
      },
    );
    state.disconnect();
  }
});

test("unconfigured cards reserve summary slots for headers and keep overflow in details", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  let project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const extraColumns: ColumnConfig[] = Array.from(
    { length: 8 },
    (_, index) => ({
      name: `extra_${index}`,
      label: `Extra ${index}`,
      show: true,
      computedConfig: {
        column: "title",
        funcDef: {
          key: "$upper",
          label: "Uppercase",
          subLabel: "",
          isAggregate: false,
        },
        tsDataType: "string",
        udt_name: "text",
      },
    }),
  );
  const columns: ColumnConfig[] = [
    ...["id", "user_id", "due", "content_type"].map((name) => ({
      name,
      show: true,
    })),
    ...extraColumns,
    ...["title", "status", "avatar_url"].map((name) => ({ name, show: true })),
  ];
  try {
    writeFileSync(
      sourcePath,
      originalSource +
        '\nmodule.exports.connection.table_options.tasks.columns = {};\nmodule.exports.connection.table_options.tasks.card = { headerColumn: "title", avatarColumn: "avatar_url", subHeaderColumn: "status" };',
    );
    ({ project } = await deployment.syncSchema());
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "tasks",
        columns,
        options: { ...originalWindow!.options, viewAs: { type: "card" } },
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const tasks = page.locator(`[data-box-id="${originalWindow!.id}"]`);
    const card = tasks
      .getByTestId("CardView.row")
      .filter({ hasText: "Open one" });
    const fields = card.locator("[data-card-field]");
    /* Avatar, title and status consume three slots even though they occur last and the avatar is empty. */
    await expect(card.locator(".CardHeader")).toContainText("Open one");
    await expect(card.locator(".CardHeader")).toContainText("open");
    await expect(fields).toHaveCount(6);
    await expect(card.locator('[data-card-field="content_type"]')).toHaveCount(
      0,
    );
    await expect(card.locator('[data-card-field="extra_2"]')).toBeVisible();
    await expect(card.locator('[data-card-field="extra_3"]')).toHaveCount(0);
    const cardBox = (await card.boundingBox())!;
    await card.getByRole("button", { name: "Open one", exact: true }).click();
    const details = page.getByTestId("Popup.content").last();
    await expect(details.locator(".SmartCardCol")).toHaveCount(12);
    await expect(details.locator(".SmartCardHeader")).toContainText("Open one");
    await expect(details.locator(".SmartCardHeader")).toContainText("open");
    await expect(details.locator("label")).toContainText(["Extra 7"]);

    /* Only shift the popup away from the card's corner enough to fit. */
    const originalViewport = page.viewportSize()!;
    const detailPopup = page.getByRole("dialog").last();
    const initialBox = (await detailPopup.boundingBox())!;
    expect(initialBox.x).toBeCloseTo(
      Math.min(cardBox.x, originalViewport.width - initialBox.width),
    );
    expect(initialBox.y).toBeCloseTo(
      Math.min(cardBox.y, originalViewport.height - initialBox.height),
    );

    /* Detailed cards fit a short viewport while their body scrolls independently of the header. */
    await page.setViewportSize({ width: 420, height: 140 });
    const detailHeader = details.locator(".SmartCardHeader");
    const detailContent = details.locator(".SmartCardContent");
    await expect
      .poll(() =>
        detailContent.evaluate(
          (element) => element.scrollHeight > element.clientHeight,
        ),
      )
      .toBe(true);
    const popupBox = (await detailPopup.boundingBox())!;
    expect(popupBox.x).toBeCloseTo(Math.min(cardBox.x, 420 - popupBox.width));
    expect(popupBox.y).toBe(0);
    expect(popupBox.x + popupBox.width).toBeLessThanOrEqual(420);
    expect(popupBox.y + popupBox.height).toBeLessThanOrEqual(140);
    const headerBox = (await detailHeader.boundingBox())!;
    await detailContent.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    expect(
      await detailContent.evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    /* Repositioning must preserve the independently scrolled card body. */
    await detailPopup.evaluate(async (element) => {
      element.style.width = `${element.clientWidth - 1}px`;
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    });
    expect(
      await detailContent.evaluate((element) => element.scrollTop),
    ).toBeGreaterThan(0);
    expect((await detailHeader.boundingBox())!.y).toBe(headerBox.y);
    await expect(details.getByTestId("Popup.close")).toBeInViewport();
    await page.getByTestId("Popup.close").last().click();
    await page.setViewportSize(originalViewport);

    /* Hidden headers still count toward the limit. Action-only columns are extra. */
    const userActions = {
      path: [{ table: "users", on: [{ user_id: "id" }] }],
      columns: [
        {
          name: "inspect",
          format: { type: "Action", params: { methodName: "inspectUser" } },
        },
      ],
    } satisfies ColumnConfig["nested"];
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "user_actions", nested: userActions },
          ...columns.map((column) =>
            ["title", "avatar_url"].includes(column.name) ?
              { ...column, show: false }
            : column,
          ),
          {
            name: "user_details",
            nested: {
              ...userActions,
              columns: [{ name: "name" }, ...userActions.columns],
            },
          },
        ],
      },
    );
    await expect(
      card.getByRole("button", { name: "inspectUser" }),
    ).toBeVisible();
    await expect(fields).toHaveCount(7);
    await expect(card.locator('[data-card-field="extra_2"]')).toBeVisible();
    await expect(card.locator('[data-card-field="extra_3"]')).toHaveCount(0);
    await expect(card.locator('[data-card-field="user_details"]')).toHaveCount(
      0,
    );
  } finally {
    await page.goto("about:blank");
    writeFileSync(sourcePath, originalSource);
    await deployment.syncSchema();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        options: originalWindow!.options,
      },
    );
    state.disconnect();
    project.disconnect();
  }
});

test("record titles and avatars support font overrides, hidden names and conditional colors", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  let project = await deployment.connectProjectAs("admin");
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const connection = await state.db.connections!.findOne({ name: config.id });
  const sync = async () => {
    ({ project } = await deployment.syncSchema());
  };
  const windowId = originalWindow!.id;
  const plainColumns = configuredColumns.filter((column) => !column.nested);
  try {
    await state.db.windows!.update({ id: windowId }, { columns: plainColumns });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const aliceName = users
      .getByRole("cell", { name: "Alice", exact: true })
      .getByText("Alice", { exact: true });
    await expect(aliceName).toHaveCSS("font-weight", "700");

    await users
      .getByRole("columnheader", { name: "Name", exact: true })
      .click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    const fontWeight = page
      .locator(".Select")
      .filter({ has: page.getByText("Font weight", { exact: true }) });
    await fontWeight.getByRole("button").click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="normal"]')
      .click();
    const styleMode = page
      .locator(".Select")
      .filter({ has: page.getByText("Style mode", { exact: true }) });
    await styleMode.getByRole("button").click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="Fixed"]')
      .click();
    await expect(fontWeight).toContainText("Normal");
    await page.getByTestId("Popup.close").last().click();
    await expect(aliceName).toHaveCSS("font-weight", "400");
    await page.reload();
    await expect(aliceName).toHaveCSS("font-weight", "400");

    // Defaults are validated and persisted, and hidden condition fields are fetched.
    await project.db.users!.update!(
      { name: "Alice" },
      { name: "  Alice Mary Brown  " },
    );
    await state.db.connections!.update(
      { id: connection!.id },
      {
        table_options: {
          ...connection!.table_options,
          users: {
            ...connection!.table_options?.users,
            card: {
              ...connection!.table_options?.users?.card,
              avatarColumn: "name",
            },
            columns: {
              name: {
                renderAs: { type: "Avatar" },
                style: {
                  type: "Conditional",
                  fontWeight: "normal",
                  column: "manager_id",
                  conditions: [
                    {
                      operator: "=",
                      condition: 1,
                      chipColor: "#123456",
                      textColor: "#ffffff",
                    },
                    { operator: "=", condition: 1, chipColor: "#ff0000" },
                  ],
                  defaultStyle: { chipColor: "#abcdef", textColor: "#000000" },
                },
              },
            },
          },
        },
      },
    );
    const updatedConnection = await state.db.connections!.findOne({
      id: connection!.id,
    });
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(updatedConnection!.table_options)};`,
    );
    await sync();
    await state.db.windows!.update({ id: windowId }, { columns: plainColumns });
    await page.reload();
    const aliceAvatar = users.getByRole("img", {
      name: "Alice Mary Brown",
      exact: true,
    });
    await expect(aliceAvatar).toHaveText("AB");
    await expect(aliceAvatar).toHaveCSS("border-radius", "50%");
    await expect(aliceAvatar).toHaveCSS("background-color", "rgb(18, 52, 86)");
    await expect(aliceAvatar).toHaveCSS("font-weight", "400");
    const bobAvatar = users.getByRole("img", { name: "Bob", exact: true });
    await expect(bobAvatar).toHaveText("B");
    await expect(bobAvatar).toHaveCSS("background-color", "rgb(171, 205, 239)");
    await users
      .getByRole("columnheader", { name: "Name", exact: true })
      .click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    const conditionColumn = page
      .locator(".Select")
      .filter({ has: page.getByText("Condition column", { exact: true }) });
    await conditionColumn.getByRole("button").click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="id"]')
      .click();
    await page.getByTestId("Popup.close").last().click();
    await expect(bobAvatar).toHaveCSS("background-color", "rgb(18, 52, 86)");
    await expect(aliceAvatar).toHaveCSS(
      "background-color",
      "rgb(171, 205, 239)",
    );

    await state.db.windows!.update(
      { id: windowId },
      {
        options: { ...originalWindow!.options, viewAs: { type: "card" } },
      },
    );
    await expect(
      users
        .getByTestId("CardView.row")
        .getByRole("img", { name: "Alice Mary Brown", exact: true }),
    ).toHaveText("AB");
    await state.db.windows!.update(
      { id: windowId },
      {
        options: originalWindow!.options,
        columns: [
          ...plainColumns,
          configuredColumns.find((column) => column.name === "Manager")!,
        ],
      },
    );
    await expect(
      users
        .getByRole("cell")
        .getByTestId("LinkedColumn.OpenRecord")
        .getByRole("img", { name: "Bob", exact: true }),
    ).toHaveText("B");

    /* References open the detailed card directly, including a shared avatar/title column. */
    await users
      .getByRole("cell")
      .getByTestId("LinkedColumn.OpenRecord")
      .filter({ has: page.getByRole("img", { name: "Bob", exact: true }) })
      .click();
    const detailHeader = page
      .getByTestId("Popup.content")
      .last()
      .locator(".SmartCardHeader");
    await expect(detailHeader.getByRole("img")).toHaveCount(1);
    await expect(detailHeader).toContainText("Bob");
    await expect(detailHeader.getByRole("button")).toHaveCount(0);
    await page.getByTestId("Popup.close").last().click();

    // Use existing text fields as first/last names; both stay hidden in the table.
    await project.db.tasks!.update!(
      { title: "Open one" },
      { avatar_url: " Ada ", content_type: "Lovelace" },
    );
    const avatarColumn: ColumnConfig = {
      name: "title",
      show: true,
      format: {
        type: "Avatar",
        params: {
          firstNameColumn: "avatar_url",
          lastNameColumn: "content_type",
        },
      },
      style: {
        type: "Conditional",
        column: "status",
        conditions: [
          { operator: "=", condition: "open", chipColor: "#123456" },
        ],
      },
    };
    const hiddenTaskColumns = [
      "id",
      "user_id",
      "status",
      "due",
      "avatar_url",
      "content_type",
    ].map((name) => ({ name, show: false }));
    await state.db.windows!.update(
      { id: windowId },
      {
        table_name: "tasks",
        columns: [avatarColumn, ...hiddenTaskColumns],
      },
    );
    await page.reload();
    const tasks = page.locator(`[data-box-id="${windowId}"]`);
    const adaAvatar = tasks.getByRole("img", {
      name: "Ada Lovelace",
      exact: true,
    });
    await expect(adaAvatar).toHaveText("AL");
    await expect(adaAvatar).toHaveCSS("background-color", "rgb(18, 52, 86)");
    await expect(tasks.getByRole("img")).toHaveCount(1);
    await expect(
      tasks.getByRole("columnheader").filter({ hasText: "Content type" }),
    ).toHaveCount(0);
    await tasks
      .getByRole("columnheader", { name: "Title", exact: true })
      .click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    await expect(
      page.getByText("First name column", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Last name column", { exact: true }),
    ).toBeVisible();
    await page.getByTestId("Popup.close").last().click();
    await page.reload();
    await expect(adaAvatar).toHaveText("AL");

    const computedColumn: ColumnConfig = {
      ...avatarColumn,
      computedConfig: {
        column: "title",
        isColumn: true,
        funcDef: {
          key: "$upper",
          label: "Uppercase",
          subLabel: "",
          isAggregate: false,
        },
        tsDataType: "string",
        udt_name: "text",
      },
    };
    await state.db.windows!.update(
      { id: windowId },
      { columns: [computedColumn, ...hiddenTaskColumns] },
    );
    await page.reload();
    await expect(adaAvatar).toHaveText("AL");
    await expect(adaAvatar).toHaveCSS("background-color", "rgb(18, 52, 86)");
    await expect(tasks.getByRole("img")).toHaveCount(1);
    await expect(
      tasks.getByRole("columnheader").filter({ hasText: "Content type" }),
    ).toHaveCount(0);

    // Diff dependencies must retain the computed title and fetch the hidden field.
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: [
          {
            ...computedColumn,
            format: {
              type: "JSON Diff",
              params: { oldColumn: "title", newColumn: "content_type" },
            },
          },
          ...hiddenTaskColumns,
        ],
      },
    );
    await page.reload();
    await expect(
      tasks.getByTitle("View JSON diff").filter({ hasText: "Lovelace" }),
    ).toContainText("OPEN ONE");

    /* Stopwatch formats fetch hidden timestamps without replacing computed values. */
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: [
          {
            ...computedColumn,
            format: {
              type: "Stopwatch",
              params: { startColumn: "due", endColumn: "due" },
            },
          },
          ...hiddenTaskColumns,
        ],
      },
    );
    await page.reload();
    await expect(tasks.locator(".Stopwatch")).toHaveText(["0.0s", "0.0s"]);
    await expect(
      tasks.getByRole("columnheader", { name: "Due", exact: true }),
    ).toHaveCount(0);
    await tasks
      .getByRole("columnheader", { name: "Uppercase(title)", exact: true })
      .click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    await expect(page.getByText("Start column", { exact: true })).toBeVisible();
    await expect(
      page.getByText("Finish column", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Show more", exact: true }).click();
    await expect(page.getByLabel("Show tenths of a second")).toBeChecked();
    await page.getByTestId("Popup.close").last().click();

    /* URL formats keep the computed label and fetch a hidden URL column. */
    const taskUrl = "https://example.com/tasks/1";
    await project.db.tasks!.update!(
      { title: "Open one" },
      { avatar_url: taskUrl },
    );
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: [
          {
            ...computedColumn,
            format: { type: "URL", params: { urlColumn: "avatar_url" } },
          },
          ...hiddenTaskColumns,
        ],
      },
    );
    await page.reload();
    const taskLink = tasks.getByRole("link", { name: "OPEN ONE", exact: true });
    await expect(taskLink).toHaveAttribute("href", taskUrl);
    await expect(taskLink).toHaveAttribute("target", "_blank");
    await expect(
      tasks.getByRole("columnheader").filter({
        hasNot: page.getByTestId("AddColumnMenu"),
      }),
    ).toHaveCount(1);
    await tasks
      .getByRole("columnheader", { name: "Uppercase(title)", exact: true })
      .click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    await expect(page.getByText("URL column", { exact: true })).toBeVisible();

    /* Fixed link text persists without changing the hidden URL destination. */
    await page.getByRole("button", { name: "Show more", exact: true }).click();
    await page.getByLabel("Link text", { exact: true }).fill("View task");
    const fixedTextLink = tasks.getByRole("link", {
      name: "View task",
      exact: true,
    });
    await expect(fixedTextLink).toHaveAttribute("href", taskUrl);
    await page.getByTestId("Popup.close").last().click();
    await page.reload();
    await expect(fixedTextLink).toHaveAttribute("href", taskUrl);
    await expect(fixedTextLink).toHaveAttribute("target", "_blank");

    /* Clearing fixed text restores the computed column label. */
    await tasks
      .getByRole("columnheader", { name: "Uppercase(title)", exact: true })
      .click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    await page.getByLabel("Link text", { exact: true }).fill("");
    await expect(taskLink).toHaveAttribute("href", taskUrl);

    /* A template encodes the selected URL column and preserves the computed label. */
    await page.getByRole("button", { name: "Show more", exact: true }).click();
    await page
      .getByLabel("URL template", { exact: true })
      .fill("https://example.com/search?q={value}");
    const searchTerm = "Énergie & Solar + 50% #1";
    await project.db.tasks!.update!(
      { title: "Open one" },
      { avatar_url: searchTerm },
    );
    await expect(taskLink).toHaveAttribute(
      "href",
      `https://example.com/search?q=${encodeURIComponent(searchTerm)}`,
    );
    await page.getByTestId("Popup.close").last().click();

    /* Missing destinations leave the entity label as plain text. */
    for (const missingUrl of [null, ""]) {
      await project.db.tasks!.update!(
        { title: "Open one" },
        { avatar_url: missingUrl },
      );
      await expect(taskLink).toHaveCount(0);
      await expect(tasks.getByText("OPEN ONE", { exact: true })).toBeVisible();
    }

    /* Existing URL formats still use their own column as the destination. */
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: [
          { ...computedColumn, format: { type: "URL" } },
          ...hiddenTaskColumns,
        ],
      },
    );
    await expect(taskLink).toHaveAttribute("href", "OPEN ONE");

    /* Fixed text also works when the rendered column supplies the URL. */
    const fixedTextColumn: ColumnConfig = {
      name: "avatar_url",
      show: true,
      format: { type: "URL", params: { linkText: "View task" } },
    };
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: [
          fixedTextColumn,
          { name: "title", show: false },
          ...hiddenTaskColumns.filter(({ name }) => name !== "avatar_url"),
        ],
      },
    );
    await expect(fixedTextLink).toHaveCount(0);
    await project.db.tasks!.update!(
      { title: "Open one" },
      { avatar_url: taskUrl },
    );
    await expect(fixedTextLink).toHaveAttribute("href", taskUrl);

    /* Summary renderers use their source columns even when the displayed value is null. */
    const summaryFormats: Record<string, ColumnConfig["format"]> = {
      initials: { type: "Avatar", params: { firstNameColumn: "title" } },
      changes: {
        type: "JSON Diff",
        params: { oldColumn: "status", newColumn: "content_type" },
      },
      text_changes: {
        type: "Text Diff",
        params: { oldColumn: "status", newColumn: "content_type" },
      },
      task_link: {
        type: "URL",
        params: { urlColumn: "avatar_url", linkText: "View task" },
      },
      elapsed: {
        type: "Stopwatch",
        params: { startColumn: "due", endColumn: "due", showTenths: false },
      },
      empty: undefined,
    };
    appendFileSync(
      sourcePath,
      `\nmodule.exports.connection.table_options.tasks = ${JSON.stringify({
        card: {
          headerColumn: "title",
          subHeaderColumn: "task_link",
          summaryFields: Object.keys(summaryFormats).filter(
            (name) => name !== "task_link",
          ),
        },
        columns: Object.fromEntries(
          Object.entries(summaryFormats).map(([name, format]) => [
            name,
            {
              label: name,
              format,
              computedConfig: {
                ...computedColumn.computedConfig,
                column: "content_type",
                isColumn: false,
              },
            },
          ]),
        ),
      })};`,
    );
    await sync();
    await project.db.tasks!.update!(
      { title: "Open one" },
      { content_type: null },
    );
    await state.db.windows!.update(
      { id: windowId },
      {
        table_name: "users",
        columns: [{ name: "name", show: true, format: { type: "NONE" } }],
      },
    );
    await page.reload();
    await users
      .getByRole("row")
      .filter({ hasText: "Alice Mary Brown" })
      .getByTestId("dashboard.window.viewEditRow")
      .click();
    const tasksSection = page.locator(
      '[data-command="JoinedRecords.Section"][data-key="tasks"]',
    );
    await tasksSection.getByTestId("JoinedRecords.SectionToggle").click();
    const taskSummary = tasksSection
      .locator(".SmartCard")
      .filter({ hasText: "Open one" });
    await expect(taskSummary.getByRole("img", { name: "Open one" })).toHaveText(
      "OO",
    );
    await expect(taskSummary.getByTitle("View JSON diff")).toBeVisible();
    await expect(taskSummary.getByTitle("View Text diff")).toBeVisible();
    await expect(
      taskSummary
        .locator(".SmartCardHeader")
        .getByRole("link", { name: "View task" }),
    ).toHaveAttribute("href", taskUrl);
    await expect(taskSummary.locator(".Stopwatch")).toHaveText("0s 0ms");
    await expect(taskSummary.locator("label")).toHaveText([
      "initials",
      "changes",
      "text_changes",
      "elapsed",
    ]);
    const unstartedTaskSummary = tasksSection
      .locator(".SmartCard")
      .filter({ hasText: "Closed one" });
    await expect(unstartedTaskSummary).toBeVisible();
    await expect(unstartedTaskSummary.locator(".Stopwatch")).toHaveCount(0);
    await page.getByTestId("SmartForm.close").click();
  } finally {
    writeFileSync(sourcePath, originalSource);
    await sync();
    await state.db.windows!.update(
      { id: windowId },
      {
        table_name: "users",
        columns: originalWindow!.columns,
        options: originalWindow!.options,
      },
    );
    await project.db.users!.update!(
      { email: "alice@example.com" },
      { name: "Alice" },
    );
    await project.db.tasks!.update!(
      { title: "Open one" },
      { avatar_url: null, content_type: null },
    );
    state.disconnect();
    project.disconnect();
  }
});

test("table column defaults compose custom linked and computed columns", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const connection = await state.db.connections!.findOne({ name: config.id });
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const tableOptions = {
    ...connection!.table_options,
    users: {
      ...connection!.table_options?.users,
      columns: {
        name: {
          label: "Person",
          width: 180,
          style: { fontWeight: "bold" as const },
        },
        email: { show: false },
        greeting: {
          label: "Greeting",
          show: true,
          computedConfig: {
            tsDataType: "string" as const,
            udt_name: "text",
            funcDef: {
              key: "$template_string",
              label: "Template",
              subLabel: "",
            },
            args: { $template_string: "Hello {name}" },
          },
        },
        assigned_tasks: {
          label: "Assigned tasks",
          nested: {
            path: [{ table: "tasks", on: [{ id: "user_id" }] }],
            columns: [{ name: "title", show: true }],
            limit: 5,
          },
        },
        user_actions: {
          label: "User actions",
          format: {
            type: "ActionColumns" as const,
            params: { actions: [{ methodName: "inspectUser" }] },
          },
        },
      },
    },
  };
  const sync = async () => {
    await page.goto("about:blank");
    await deployment.syncSchema();
  };
  const updateDefaults = async () => {
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(tableOptions)};`,
    );
    await sync();
  };
  const openDashboard = () =>
    page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
  try {
    await updateDefaults();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: null },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await openDashboard();
    const users = page.locator('[data-table-name="users"]');
    const alice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Hello Alice" });
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Person" }),
    ).toBeVisible();
    /* Fresh tables hide level 3 fields unless their defaults explicitly show them. */
    const emailHeader = users.locator(
      '[role="columnheader"][data-key="email"]',
    );
    await expect(emailHeader).toHaveCount(0);
    await expect(
      users.locator('[role="columnheader"][data-key="id"]'),
    ).toBeVisible();
    await expect(
      users.locator('[role="columnheader"][data-key="greeting"]'),
    ).toBeVisible();
    await expect(alice).toContainText("Open one");
    await expect(alice).toContainText("Open two");
    await expect(
      alice.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
    const saved = await state.db.windows!.findOne({ id: originalWindow!.id });
    expect(
      saved!.columns!.find(({ name }) => name === "assigned_tasks"),
    ).toEqual({
      name: "assigned_tasks",
      show: true,
    });
    // Saved windows inherit changed defaults while retaining explicit overrides.
    tableOptions.users.columns.name.label = "Updated person";
    tableOptions.users.columns.greeting.label = "Updated greeting";
    tableOptions.users.columns.assigned_tasks.label = "Updated tasks";
    await updateDefaults();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: saved!.columns!.map((column) =>
          column.name === "greeting" ? { ...column, label: "My greeting" }
          : column.name === "email" ? { ...column, show: true }
          : column,
        ),
      },
    );
    await openDashboard();
    /* Saved visibility takes precedence over level 3 defaults. */
    await expect(emailHeader).toBeVisible();
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Updated person" }),
    ).toBeVisible();
    await expect(
      users.getByRole("columnheader").filter({ hasText: "My greeting" }),
    ).toBeVisible();
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Updated tasks" }),
    ).toBeVisible();
    await expect(alice).toContainText("Open one");
    /* Explicit selections inherit presentation without adding other defaults. */
    const selectedColumns: ColumnConfig[] = [
      { name: "name" },
      {
        name: "manager_id",
        label: "Manager",
      },
      { name: "user_actions" },
    ];
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: selectedColumns },
    );
    await openDashboard();
    const selectedAlice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    await expect(users.getByRole("columnheader")).toHaveCount(4);
    await expect(
      users.locator('[role="columnheader"][data-key="name"]'),
    ).toContainText("Updated person");
    const manager = selectedAlice.getByTestId("LinkedColumn.OpenRecord");
    await expect(manager).toHaveText("Bob");
    /* Bold linked values truncate within the button without an extra wrapper. */
    const managerText = manager.locator(":scope > .text-ellipsis");
    await expect(managerText).toHaveCSS("font-weight", "700");
    await manager.evaluate((button) => {
      button.style.maxWidth = "20px";
    });
    await expect(managerText).toHaveCSS("text-overflow", "ellipsis");
    expect(
      await managerText.evaluate((text) => text.scrollWidth > text.clientWidth),
    ).toBe(true);
    await expect(
      selectedAlice.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
    await manager.click();
    const managerCards = page
      .getByTestId("SmartCardList")
      .locator(".SmartCard");
    await expect(managerCards).toHaveCount(1);
    await expect(managerCards).toContainText("Bob");
    await page.getByTestId("Popup.close").last().click();
    await openDashboard();
    await expect(manager).toHaveText("Bob");

    /* Explicit raw formats and hidden actions override inherited rendering. */
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: selectedColumns.map((column) =>
          column.name === "manager_id" ? { ...column, format: { type: "NONE" } }
          : column.name === "user_actions" ? { ...column, show: false }
          : column,
        ),
      },
    );
    await expect(manager).toHaveCount(0);
    await expect(
      selectedAlice.getByRole("cell", { name: "1", exact: true }),
    ).toBeVisible();
    await expect(
      selectedAlice.getByRole("button", { name: "inspectUser", exact: true }),
    ).toHaveCount(0);

    /* Omitted fields stay hidden; an empty selection restores all defaults. */
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: [{ name: "name" }] },
    );
    await expect(users.getByRole("columnheader")).toHaveCount(2);
    await expect(
      selectedAlice.getByRole("button", { name: "inspectUser", exact: true }),
    ).toHaveCount(0);
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: [{ name: "name", show: false }] },
    );
    await expect(users.getByRole("columnheader")).toHaveCount(1);
    await state.db.windows!.update({ id: originalWindow!.id }, { columns: [] });
    await expect(emailHeader).toHaveCount(0);
    await expect(alice).toContainText("Open one");
    await expect(
      alice.getByRole("button", { name: "inspectUser", exact: true }),
    ).toBeVisible();
  } finally {
    writeFileSync(sourcePath, originalSource);
    await sync();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: originalWindow!.columns },
    );
    state.disconnect();
  }
});

test("cards resolve four automatic and configured joins and preserve leaf formats", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  let project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const windowFilter = { id: originalWindow!.id };
  const dashboardUrl = `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`;
  const bob = await project.db.users!.findOne!({ name: "Bob" });
  const alice = await project.db.users!.findOne!({ name: "Alice" });
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const managerPath = [{ table: "users", on: [{ manager_id: "id" }] }];
  const managerJoin = (columns: ColumnConfig[]) => ({
    path: managerPath,
    columns,
  });
  const configuredChain = Array.from({ length: 3 }).reduce<
    ReturnType<typeof managerJoin>
  >(
    (nested) => managerJoin([{ name: "manager_chain_email", nested }]),
    managerJoin([
      { name: "email" },
      {
        name: "id",
        style: { type: "Barchart", barColor: "#123456", textColor: "#000000" },
      },
    ]),
  );
  const tableOptions = {
    ...config.connection.table_options,
    tasks: {
      ...config.connection.table_options.tasks,
      columns: {
        ...config.connection.table_options.tasks.columns,
        user_id: {
          nested: {
            path: [{ table: "users", on: [{ user_id: "id" }] }],
            columns: [{ name: "manager_id" }],
            display: { type: "values" as const, labels: "none" as const },
          },
        },
      },
    },
    users: {
      ...config.connection.table_options.users,
      referenceDisplay: { columns: [{ name: "manager_id" }] },
      columns: {
        manager_chain_email: {
          label: "Fourth manager email",
          nested: configuredChain,
        },
        manager_record: {
          nested: {
            ...configuredChain,
            display: { type: "drillable-records" },
          },
        },
        email: { format: { type: "Email" as const } },
        manager_id: {
          label: "Manager chain",
          style: { type: "Fixed" as const, textColor: "#123456" },
        },
      },
    },
  };
  const users = page.locator(`[data-box-id="${originalWindow!.id}"]`);
  try {
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(tableOptions)};`,
    );
    ({ project } = await deployment.syncSchema());
    await project.db.users!.update!({ id: bob!.id }, { manager_id: alice!.id });
    await state.db.windows!.update(windowFilter, {
      columns: [{ name: "name" }, { name: "manager_id" }],
      options: { ...originalWindow!.options, viewAs: { type: "table" } },
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(dashboardUrl);
    const aliceRow = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: "Alice", exact: true }) });
    await expect(
      aliceRow.getByRole("cell", { name: `${alice!.id}`, exact: true }),
    ).toBeVisible();
    await page.goto("about:blank");

    /* Four distinct managers make the exact stopping point visible on a cycle. */
    const fourthManager = await project.db.users!.insert!(
      { name: "Dana", email: "dana@chain.test", manager_id: alice!.id },
      { returning: { id: 1 } },
    );
    const thirdManager = await project.db.users!.insert!(
      { name: "Cam", email: "cam@chain.test", manager_id: fourthManager.id },
      { returning: { id: 1 } },
    );
    await project.db.users!.update!(
      { id: bob!.id },
      { manager_id: thirdManager.id },
    );
    await state.db.windows!.update(windowFilter, {
      columns: [
        { name: "name" },
        { name: "manager_id" },
        { name: "manager_chain_email" },
        { name: "manager_record" },
      ],
      options: { ...originalWindow!.options, viewAs: { type: "card" } },
    });
    await page.goto(dashboardUrl);
    const aliceCard = users.getByTestId("CardView.row").filter({
      has: page.getByRole("button", { name: "Alice", exact: true }),
    });
    await expect(
      aliceCard.locator('[data-card-field="__managed_manager_id"]'),
    ).toContainText(`${bob!.id}`);
    const managerEmail = aliceCard.locator(
      '[data-card-field="manager_chain_email"]',
    );
    await expect(managerEmail).toHaveAttribute(
      "title",
      tableOptions.users.label,
    );
    await expect(managerEmail.getByRole("link")).toHaveAttribute(
      "href",
      "mailto:alice@example.com",
    );
    await expect(managerEmail.locator(".ProgressBar")).toBeVisible();
    const managerRecord = aliceCard
      .locator('[data-card-field="manager_record"]')
      .getByTestId("LinkedColumn.OpenRecord");
    await expect(managerRecord).toHaveText(`alice@example.com${alice!.id}`);
    await expect(managerRecord.locator("button")).toHaveCount(0);
    await aliceCard
      .locator('[data-card-field="__managed_manager_id"]')
      .getByTestId("LinkedColumn.OpenRecord")
      .click();
    await expect(
      page.locator(".DetailedCardPopup .SmartCardHeader"),
    ).toContainText("Bob");
    await page.getByTestId("Popup.close").last().click();
    await aliceCard.getByRole("button", { name: "Alice", exact: true }).click();
    const details = page.getByTestId("Popup.content").last();
    await expect(
      details.locator(".SmartCardCol").filter({ hasText: "Manager chain" }),
    ).toContainText([`Manager chain${bob!.id}`]);
    await expect(
      details.getByText("Fourth manager email", { exact: true }),
    ).toHaveAttribute("title", tableOptions.users.label);
    await expect(
      details
        .locator(".SmartCardCol")
        .filter({ hasText: "Fourth manager email" })
        .getByRole("link"),
    ).toHaveAttribute("href", "mailto:alice@example.com");
    await page.getByTestId("Popup.close").last().click();

    await project.db.users!.update!({ id: bob!.id }, { manager_id: alice!.id });

    /* Table views retain their one-level automatic reference display. */
    await state.db.windows!.update(windowFilter, {
      table_name: "tasks",
      columns: [{ name: "title" }, { name: "user_id" }],
      options: { ...originalWindow!.options, viewAs: { type: "table" } },
    });
    const taskRow = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Open one" });
    await expect(
      taskRow.getByRole("cell", { name: `${bob!.id}`, exact: true }),
    ).toBeVisible();

    /* Explicit finite joins still follow the same table twice and inherit leaf formats. */
    const managerChain: ColumnConfig = {
      name: "manager_chain",
      nested: {
        path: [...managerPath, ...managerPath],
        columns: [{ name: "email" }],
        display: { type: "values", labels: "none" },
      },
    };
    await state.db.windows!.update(windowFilter, {
      table_name: "users",
      columns: [{ name: "name" }, managerChain],
      options: { ...originalWindow!.options, viewAs: { type: "table" } },
    });
    await expect(
      aliceRow.getByRole("link", { name: "alice@example.com" }),
    ).toHaveAttribute("href", "mailto:alice@example.com");
  } finally {
    await page.goto("about:blank");
    await project.db.users!.update!(
      { id: bob!.id },
      { manager_id: bob!.manager_id },
    );
    await project.db.users!.delete!({
      email: { $in: ["cam@chain.test", "dana@chain.test"] },
    });
    writeFileSync(sourcePath, originalSource);
    await deployment.syncSchema();
    await state.db.windows!.update(windowFilter, {
      table_name: originalWindow!.table_name,
      columns: originalWindow!.columns,
      options: originalWindow!.options,
    });
    state.disconnect();
    project.disconnect();
  }
});

test("aggregate columns retain foreign key grouping without reference joins", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalColumns: ColumnConfig[] = configuredColumns;
  const aggregate = originalColumns
    .find((column) => column.name === "Task status")!
    .nested!.columns.find((column) => column.name === "Open")!;
  const groupedColumns: ColumnConfig[] = [
    {
      ...aggregate,
      name: "Count",
      computedConfig: {
        ...aggregate.computedConfig!,
        aggregateOptions: undefined,
      },
    },
    { name: "user_id", show: true },
  ];
  const openDashboard = () =>
    page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
  const table = page.locator(`[data-box-id="${originalWindow!.id}"]`);
  try {
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "tasks",
        columns: groupedColumns,
      },
    );
    await openDashboard();
    /* Root aggregates retain the raw foreign key as their grouping column. */
    const rows = table.getByTestId("TableBody").getByRole("row");
    await expect(rows).toHaveCount(2);
    await expect(
      rows.filter({ has: page.getByRole("cell", { name: "3", exact: true }) }),
    ).toContainText("2");
    /* Nested aggregates keep that grouping and drill into only the parent's rows. */
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "users",
        columns: [
          ...configuredColumns.map((column) => ({
            ...column,
            show: column.name === "name",
          })),
          {
            name: "Grouped tasks",
            show: true,
            nested: {
              path: [{ table: "tasks", on: [{ id: "user_id" }] }],
              columns: groupedColumns,
              display: { type: "drillable-records" },
            },
          },
        ],
      },
    );
    await openDashboard();
    const alice = rows.filter({ hasText: "Alice" });
    const groupedRecords = alice.getByTestId("LinkedColumn.OpenRecords");
    await expect(groupedRecords).toHaveText("32");
    await expect(
      rows.filter({ hasText: "Bob" }).getByTestId("LinkedColumn.OpenRecords"),
    ).toHaveText("21");
    await groupedRecords.click();
    const popup = page.getByTestId("Popup.content").last();
    await expect(popup).toContainText("Open one");
    await expect(popup).toContainText("Open two");
    await expect(popup).toContainText("Closed one");
    await expect(popup).not.toContainText("Bob closed");
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
      },
    );
    state.disconnect();
  }
});

test("reference displays resolve into ordinary linked columns", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  let project = await deployment.connectProjectAs("admin");
  const connection = await state.db.connections!.findOne({ name: config.id });
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const windowId = originalWindow!.id;
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const openDashboard = () =>
    page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
  const sync = async () => {
    // Close active subscriptions before changing schema and dashboard fixtures.
    await page.goto("about:blank");
    ({ project } = await deployment.syncSchema());
  };
  const options: NonNullable<typeof connection>["table_options"] = {
    ...connection!.table_options,
    categories: {
      referenceDisplay: {
        columns: [{ name: "label" }],
      },
    },
    users: {
      ...connection!.table_options?.users,
      referenceDisplay: {
        columns: [{ name: "name", format: { type: "Avatar" } }],
      },
      columns: {
        name: {
          label: "Name",
          style: {
            type: "Conditional",
            column: "manager_id",
            conditions: [
              { operator: "null", condition: null, chipColor: "#abcdef" },
              { operator: "not null", condition: null, chipColor: "#123456" },
            ],
          },
        },
      },
    },
  };
  const taskColumns = [
    { name: "user_id", label: "Assignee" },
    { name: "title", label: "Task title" },
  ];
  const userColumns = [{ name: "name" }, { name: "manager_id" }];
  try {
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await state.db.windows!.update(
      { id: windowId },
      { table_name: "tasks", columns: taskColumns },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await openDashboard();
    const table = page.locator(`[data-box-id="${windowId}"]`);
    const aliceAvatars = table.getByRole("img", { name: "Alice", exact: true });
    const bobAvatars = table.getByRole("img", { name: "Bob", exact: true });
    await expect(aliceAvatars).toHaveCount(3);
    await expect(aliceAvatars.first()).toHaveText("A");
    await expect(aliceAvatars.first()).toHaveCSS(
      "background-color",
      "rgb(18, 52, 86)",
    );
    await expect(bobAvatars).toHaveCount(2);
    await expect(bobAvatars.first()).toHaveCSS(
      "background-color",
      "rgb(171, 205, 239)",
    );
    await expect(
      table.getByRole("columnheader").filter({ hasText: "Assignee" }),
    ).toHaveCount(1);
    expect(
      (await project.db.tasks!.findOne!({ title: "Open one" }))!.user_id,
    ).toBe(2);
    await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(5);
    await expect(
      table
        .getByTestId("LinkedColumn.OpenRecord")
        .filter({ has: page.getByRole("img", { name: "Alice", exact: true }) })
        .first(),
    ).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await aliceAvatars.first().click();
    const cards = page.getByTestId("SmartCardList").locator(".SmartCard");
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Alice");
    await expect(cards).toContainText("alice@example.com");
    await expect(
      page
        .getByTestId("Popup.content")
        .last()
        .locator(".SmartCardListControls"),
    ).toHaveCount(0);
    await expect(page.getByTestId("Popup.header")).toHaveCount(0);
    await expect(
      cards.getByRole("button", { name: "Close", exact: true }),
    ).toBeVisible();
    await page.getByTestId("Popup.close").last().click();
    await state.db.windows!.update(
      { id: windowId },
      {
        filter: [{ fieldName: "user_id", type: "=", value: 1 }],
      },
    );
    await expect(aliceAvatars).toHaveCount(0);
    await expect(bobAvatars).toHaveCount(2);
    await state.db.windows!.update({ id: windowId }, { filter: [] });
    await expect(aliceAvatars).toHaveCount(3);

    /* Generated columns use their visible nested field for header sorting. */
    const referenceName = "__managed_user_id";
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne({ id: windowId });
        return saved!.columns!.find((column) => column.name === referenceName);
      })
      .toEqual({ name: referenceName, show: true });
    const referenceHeader = table
      .getByRole("columnheader")
      .filter({ hasText: "Assignee" });
    const taskRows = table.getByTestId("TableBody").getByRole("row");
    await referenceHeader.click();
    await expect
      .poll(
        async () => (await state.db.windows!.findOne({ id: windowId }))!.sort,
      )
      .toMatchObject([{ key: `${referenceName}.name`, asc: true }]);
    await expect(taskRows.first().getByRole("img")).toHaveAttribute(
      "aria-label",
      "Alice",
    );
    await referenceHeader.click();
    await expect(taskRows.first().getByRole("img")).toHaveAttribute(
      "aria-label",
      "Bob",
    );
    await referenceHeader.click();

    /* The column menu uses labels and defaults to the visible nested field. */
    await referenceHeader.click({ button: "right" });
    await expect(page.getByTestId("Popup.header").last()).toContainText(
      "Assignee",
    );
    await expect(
      page.getByRole("button", { name: "Assignee.Name", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "None", exact: true }).click();
    await page
      .getByTestId("SearchList.List")
      .getByRole("option", { name: "Ascending", exact: true })
      .click();
    await expect
      .poll(
        async () => (await state.db.windows!.findOne({ id: windowId }))!.sort,
      )
      .toMatchObject([{ key: `${referenceName}.name`, asc: true }]);
    await expect(taskRows.first().getByRole("img")).toHaveAttribute(
      "aria-label",
      "Alice",
    );
    await page.getByTestId("Popup.close").last().click();

    /* Switching to cards drops reference sorts outside the summary. */
    await state.db.windows!.update(
      { id: windowId },
      {
        options: {
          ...originalWindow!.options,
          viewAs: { type: "card" },
          showFilters: true,
        },
      },
    );
    await expect(table.getByTestId("CardView.row")).toHaveCount(5);
    await expect
      .poll(
        async () => (await state.db.windows!.findOne({ id: windowId }))!.sort,
      )
      .toEqual([]);
    const sortControl = table.locator(".SmartFilterBarRightActions");
    await sortControl
      .getByRole("button", { name: "Sort by...", exact: true })
      .click();
    const sortList = page.getByTestId("SearchList.List");
    await expect(sortList.locator('[data-key="title"]')).toHaveText(
      "Task title",
    );
    await expect(
      sortList.locator(`[data-key="${referenceName}.name"]`),
    ).toHaveCount(0);
    await expect(sortList.locator(`[data-key="${referenceName}"]`)).toHaveCount(
      0,
    );
    await sortList.locator('[data-key="title"]').click();
    await expect(
      sortControl.getByRole("button", { name: "Task title", exact: true }),
    ).toBeVisible();
    await expect
      .poll(
        async () => (await state.db.windows!.findOne({ id: windowId }))!.sort,
      )
      .toEqual([{ key: "title", asc: true }]);
    await expect(table.getByTestId("CardView.row")).toContainText([
      "Bob also closed",
      "Bob closed",
      "Closed one",
      "Open one",
      "Open two",
    ]);
    await state.db.windows!.update(
      { id: windowId },
      {
        options: originalWindow!.options,
        sort: [{ key: `${referenceName}.name`, asc: true }],
      },
    );
    await expect(taskRows.first().getByRole("img")).toHaveAttribute(
      "aria-label",
      "Alice",
    );
    await referenceHeader.click({ button: "right" });
    await page.getByText("Edit Linked Columns", { exact: true }).click();
    await page.getByTestId("LinkedColumn.ColumnList.toggle").click();
    await page
      .getByRole("button", { name: "Add computed column", exact: true })
      .click();
    const computedEditor = page.getByTestId("AddComputedColMenu");
    await computedEditor
      .getByTestId("SearchList.List")
      .locator('[data-key="name"]')
      .click();
    await computedEditor
      .getByTestId("FunctionSelector")
      .locator('[data-key="$upper"]')
      .click();
    await page
      .getByTestId("AddComputedColMenu.name")
      .getByRole("textbox")
      .fill("Upper name");
    await page.getByTestId("AddComputedColMenu.addBtn").click();
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne({ id: windowId });
        return saved!
          .columns!.find((column) => column.name === referenceName)
          ?.nested?.columns.find((column) => column.name === "Upper name")
          ?.computedConfig?.funcDef.key;
      })
      .toBe("$upper");
    await openDashboard();
    await expect(table.getByText("ALICE", { exact: true })).toHaveCount(3);
    await state.db.windows!.update({ id: windowId }, { columns: taskColumns });
    await openDashboard();
    await expect(table.getByText("ALICE", { exact: true })).toHaveCount(0);
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne({ id: windowId });
        return saved!.columns!.find((column) => column.name === referenceName);
      })
      .toEqual({ name: referenceName, show: true });

    /* Removing an inherited reference display restores the FK and survives reloads. */
    for (const removalControl of [
      "column menu",
      "linked editor",
      "column list",
    ]) {
      await state.db.windows!.update(
        { id: windowId },
        {
          sort: [
            { key: `${referenceName}.name`, asc: true },
            { key: "title", asc: false },
          ],
        },
      );
      if (removalControl === "column list") {
        await table.getByTestId("dashboard.window.menu").click();
        await page.getByText("Columns", { exact: true }).click();
        await page
          .getByTestId("SearchList.List")
          .locator(`[data-key="${referenceName}"]`)
          .getByTestId("W_TableMenu_ColumnList.options")
          .click();
        await page
          .getByText("Remove reference display", { exact: true })
          .click();
        await page.getByTestId("Popup.close").last().click();
      } else {
        await referenceHeader.click({ button: "right" });
        if (removalControl === "linked editor") {
          await page.getByText("Edit Linked Columns", { exact: true }).click();
          await page
            .getByTestId("LinkedColumn")
            .getByRole("button", {
              name: "Remove reference display",
              exact: true,
            })
            .click();
        } else {
          await page
            .getByText("Remove reference display", { exact: true })
            .click();
        }
      }
      await expect(table.getByRole("img")).toHaveCount(0);
      await expect
        .poll(
          async () => (await state.db.windows!.findOne({ id: windowId }))!.sort,
        )
        .toEqual([{ key: "title", asc: false }]);
      await expect(
        table.getByRole("cell", { name: "2", exact: true }),
      ).toHaveCount(3);
      await expect
        .poll(async () => {
          const saved = await state.db.windows!.findOne({ id: windowId });
          return {
            sourceVisible: saved!.columns!.find(
              (column) => column.name === "user_id",
            )?.show,
            reference: saved!.columns!.find(
              (column) => column.name === referenceName,
            ),
          };
        })
        .toEqual({
          sourceVisible: true,
          reference: { name: referenceName, show: false },
        });
      await openDashboard();
      await expect(table.getByRole("img")).toHaveCount(0);
      await expect(
        table.getByRole("cell", { name: "2", exact: true }),
      ).toHaveCount(3);
      await state.db.windows!.update(
        { id: windowId },
        { columns: taskColumns },
      );
      await openDashboard();
      await expect(aliceAvatars).toHaveCount(3);
    }

    /* The original FK and its generated display can be toggled independently. */
    await table.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    const columnList = page.getByTestId("SearchList.List");
    await columnList.locator(`[data-key="${referenceName}"]`).click();
    await columnList.locator('[data-key="user_id"]').click();
    await page.getByTestId("Popup.close").last().click();
    await expect(table.getByRole("img")).toHaveCount(0);
    await expect(
      table.getByRole("cell", { name: "2", exact: true }),
    ).toHaveCount(3);
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne({ id: windowId });
        return {
          source: saved!.columns!.find((column) => column.name === "user_id")
            ?.show,
          reference: saved!.columns!.find(
            (column) => column.name === referenceName,
          )?.show,
        };
      })
      .toEqual({ source: true, reference: false });
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "2", exact: true }),
    ).toHaveCount(3);
    await state.db.windows!.update({ id: windowId }, { sort: [] });

    // The same target applies to differently named and self-referencing FKs.
    await state.db.windows!.update(
      { id: windowId },
      {
        table_name: "users",
        columns: userColumns,
      },
    );
    await openDashboard();
    await expect(
      table.getByRole("img", { name: "Bob", exact: true }),
    ).toHaveCount(1);
    // Reference columns use the generic fallback setting for an absent target.
    await expect(
      table.getByRole("cell", { name: "NULL", exact: true }),
    ).toHaveCount(1);
    await expect(
      table.getByRole("cell", { name: "Alice", exact: true }),
    ).toBeVisible();
    await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(1);
    await table.getByRole("img", { name: "Bob", exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Bob");
    await page.getByTestId("Popup.close").last().click();

    /* Multiple reference fields share one button, including null values. */
    options.users!.referenceDisplay = {
      columns: [
        { name: "manager_id" },
        { name: "name", format: { type: "Avatar" } },
      ],
    };
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await state.db.windows!.update(
      { id: windowId },
      { table_name: "tasks", columns: taskColumns },
    );
    await openDashboard();
    for (const [title, name, summary] of [
      ["Bob closed", "Bob", "NULLB"],
      ["Open one", "Alice", "1A"],
    ] as const) {
      const taskRow = table.getByRole("row").filter({ hasText: title });
      const reference = taskRow.getByTestId("LinkedColumn.OpenRecord");
      await expect(reference).toHaveCount(1);
      await expect(reference).toContainClass("btn-text");
      await expect(reference).toHaveText(summary);
      await expect(reference.getByRole("img", { name })).toBeVisible();
      await expect(reference.locator("button")).toHaveCount(0);
      await reference.click();
      await expect(cards).toHaveCount(1);
      await expect(cards).toContainText(name);
      await page.getByTestId("Popup.close").last().click();
    }
    /* Reference filters default to the title, even when it is not the first field. */
    await state.db.windows!.update(
      { id: windowId },
      { options: { ...originalWindow!.options, showFilters: true } },
    );
    await referenceHeader.click({ button: "right" });
    await page.getByText("Filter", { exact: true }).click();
    await expect
      .poll(
        async () => (await state.db.windows!.findOne({ id: windowId }))!.filter,
      )
      .toEqual([
        {
          type: "$existsJoined",
          path: [{ table: "users", on: [{ user_id: "id" }] }],
          filter: { fieldName: "name", type: "$in" },
        },
      ]);
    const referenceFilter = table.getByTestId("FilterWrapper");
    await expect(referenceFilter.getByTestId("FilterWrapper_Field")).toHaveText(
      "Users.Name",
    );
    await referenceFilter
      .getByRole("option")
      .filter({ hasText: "Alice" })
      .click();
    await expect(taskRows).toHaveCount(3);
    await expect(aliceAvatars).toHaveCount(3);
    await expect(bobAvatars).toHaveCount(0);
    await state.db.windows!.update(
      { id: windowId },
      { filter: [], options: originalWindow!.options },
    );
    await expect(taskRows).toHaveCount(5);
    await state.db.windows!.update(
      { id: windowId },
      { table_name: "users", columns: userColumns },
    );

    // Reference displays support other formats and multiple fields without changing the source FK.
    options.users!.referenceDisplay = {
      columns: [{ name: "email", format: { type: "Email" } }, { name: "name" }],
    };
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await state.db.windows!.update({ id: windowId }, { columns: userColumns });
    await openDashboard();
    await expect(
      table.getByRole("link", { name: "bob@example.com" }),
    ).toHaveAttribute("href", "mailto:bob@example.com");
    await expect(table.getByRole("img")).toHaveCount(0);

    // Plain fields drill down by default; interactive formats retain their own action.
    const bobReference = table.getByTestId("LinkedColumn.OpenRecord");
    await expect(bobReference).toHaveCount(1);
    await bobReference.click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Bob");
    await page.getByTestId("Popup.close").last().click();

    // Explicit values mode opts out of drill-down.
    options.users!.referenceDisplay.display = {
      type: "values",
      labels: "inline",
    };
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await openDashboard();
    await expect(
      table.getByRole("link", { name: "bob@example.com" }),
    ).toHaveAttribute("href", "mailto:bob@example.com");
    await expect(bobReference).toHaveCount(0);

    // Reference displays participate in the ordinary linked-column range collection.
    options.users!.referenceDisplay = {
      columns: [{ name: "id" }],
      display: { type: "values", labels: "none" },
    };
    options.users!.columns = {
      id: {
        style: { type: "Barchart", barColor: "#123456", textColor: "#000000" },
      },
    };
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await state.db.windows!.update(
      { id: windowId },
      { table_name: "tasks", columns: taskColumns },
    );
    await openDashboard();
    const aliceTask = taskRows.filter({ hasText: "Open one" });
    const bobTask = taskRows.filter({ hasText: "Bob closed" });
    await expect(aliceTask.locator(".CellBarchartFill")).toHaveAttribute(
      "style",
      /width: 100%;/,
    );
    await expect(bobTask.locator(".CellBarchartFill")).toHaveAttribute(
      "style",
      /(?:^|; )width: 0%;/,
    );

    // Table changes propagate through an existing saved reference column.
    options.users!.columns.id!.style = {
      type: "Scale",
      minColor: "#000000",
      maxColor: "#ffffff",
      textColor: "#123456",
    };
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await openDashboard();
    await expect(aliceTask.locator('[style*="background-color"]')).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(bobTask.locator('[style*="background-color"]')).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await state.db.windows!.update(
      { id: windowId },
      {
        filter: [{ fieldName: "user_id", type: "=", value: 2 }],
      },
    );
    await expect(aliceTask.locator('[style*="background-color"]')).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await state.db.windows!.update({ id: windowId }, { filter: [] });

    // Unavailable display fields fall back to the raw foreign key.
    options.users!.referenceDisplay = {
      columns: [{ name: "unavailable_field" }],
    };
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};`,
    );
    await sync();
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "1", exact: true }),
    ).toHaveCount(2);
    await expect(
      table.getByRole("cell", { name: "2", exact: true }),
    ).toHaveCount(3);

    /* An omitted reference display inherits only the card header. */
    const syncOptions = async (extraConfig = "") => {
      writeFileSync(
        sourcePath,
        originalSource +
          `\nmodule.exports.connection.table_options = ${JSON.stringify(options)};` +
          extraConfig,
      );
      await sync();
    };
    options.users!.referenceDisplay = undefined;
    await syncOptions();
    await state.db.windows!.update({ id: windowId }, { columns: taskColumns });
    await openDashboard();
    await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(5);
    await expect(
      table.getByRole("cell", { name: "Alice", exact: true }),
    ).toHaveCount(3);
    await expect(
      table.getByRole("cell", { name: "Bob", exact: true }),
    ).toHaveCount(2);
    const aliceReference = table
      .getByTestId("LinkedColumn.OpenRecord")
      .filter({ hasText: "Alice" })
      .first();
    await expect(aliceReference).toContainClass("btn-text");
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: taskColumns.map((column) =>
          column.name === "user_id" ?
            { ...column, style: { buttonVariant: "card" } }
          : column,
        ),
      },
    );
    await expect(aliceReference).toContainClass("btn-card");
    await aliceReference.click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Alice");
    await page.getByTestId("Popup.close").last().click();

    /* Empty reference columns opt out even with a readable card header. */
    options.users!.referenceDisplay = { columns: [] };
    await syncOptions();
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "2", exact: true }),
    ).toHaveCount(3);
    await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(0);

    /* Missing or unavailable headers leave the original foreign key visible. */
    options.users!.referenceDisplay = undefined;
    for (const card of [undefined, { headerColumn: "unavailable_field" }]) {
      options.users!.card = card;
      await syncOptions();
      await openDashboard();
      await expect(
        table.getByRole("cell", { name: "2", exact: true }),
      ).toHaveCount(3);
      await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(0);
    }

    /* A foreign-key header must not recursively resolve itself. */
    options.users!.card = { headerColumn: "manager_id" };
    await syncOptions();
    await state.db.windows!.update({ id: windowId }, { columns: taskColumns });
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "1", exact: true }),
    ).toHaveCount(5);

    /* An explicit source format also overrides the inherited card header. */
    options.users!.card = connection!.table_options?.users?.card;
    await syncOptions();
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: taskColumns.map((column) =>
          column.name === "user_id" ?
            { ...column, format: { type: "NONE" } }
          : column,
        ),
      },
    );
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "2", exact: true }),
    ).toHaveCount(3);
    await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(0);

    /* A related action selected via one member still joins on the entire key. */
    options.categories = { card: { headerColumn: "label" } };
    await syncOptions(`
      module.exports.functions.admins.functions.activateCategory = defineFunction({
        inputSchema: { row: { type: "RowLookup", table: "categories" } },
        display: {
          showOnRelatedRows: [{ table: "category_items", via: "category_code" }],
          action: { runImmediately: true, defaultValue: { text: "Activate category" } },
        },
        run: async ({ row }, { dbo }) => dbo.categories.update(
          { tenant_id: row.tenant_id, code: row.code }, { active: true }
        ),
      });
    `);

    // Composite FKs include hidden and zero-valued keys; unrelated user_id columns stay plain.
    await project.db.categories!.insertMany!([
      { tenant_id: 1, code: "shared", label: "First category" },
      { tenant_id: 0, code: "shared", label: "Second category" },
    ]);
    await project.db.category_items!.insert!({
      tenant_id: 0,
      category_code: "shared",
      user_id: 42,
      __managed_category_code: "Existing column",
    });
    await state.db.windows!.update(
      { id: windowId },
      { table_name: "category_items", columns: null },
    );
    await openDashboard();
    await table.getByRole("button", { name: "Activate category" }).click();
    await expect
      .poll(() =>
        project.db.categories!.find!(
          { active: true },
          { select: { tenant_id: 1 } },
        ),
      )
      .toEqual([{ tenant_id: 0 }]);
    await project.db.categories!.update!({ tenant_id: 0 }, { active: false });
    await state.db.windows!.update(
      { id: windowId },
      {
        table_name: "category_items",
        columns: [
          "category_code",
          "user_id",
          "__managed_category_code",
          "tenant_id",
          "id",
        ].map((name) => ({
          name,
          show: name !== "tenant_id" && name !== "id",
        })),
      },
    );
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "Second category", exact: true }),
    ).toBeVisible();
    await expect(
      table.getByRole("cell", { name: "First category", exact: true }),
    ).toHaveCount(0);
    await expect(
      table.getByRole("cell", { name: "42", exact: true }),
    ).toBeVisible();
    await expect(
      table.getByRole("cell", { name: "Existing column", exact: true }),
    ).toBeVisible();
    /* Physical columns sharing the managed prefix remain sortable. */
    await expect(
      table
        .getByTestId("TableHeader")
        .locator('[data-key="__managed_category_code"] .sort-none'),
    ).toHaveCount(1);
    await table.getByTestId("LinkedColumn.OpenRecord").click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText("Second category");
    await expect(cards.getByText("0", { exact: true })).toBeVisible();
    await expect(cards.getByText("shared", { exact: true })).toBeVisible();
    await page.getByTestId("Popup.close").last().click();

    /* Null and empty headers fall back to the original FK, even with hidden keys. */
    for (const label of [null, ""]) {
      await project.db.categories!.update!({ tenant_id: 0 }, { label });
      await openDashboard();
      await expect(
        table.getByRole("cell", { name: "shared", exact: true }),
      ).toBeVisible();
    }
    await project.db.categories!.update!(
      { tenant_id: 0 },
      { label: "Second category" },
    );

    /* Zero and false are valid header values, not empty displays. */
    for (const [headerColumn, value] of [
      ["tenant_id", "0"],
      ["active", "false"],
    ] as const) {
      options.categories.card = { headerColumn };
      await syncOptions();
      await openDashboard();
      await expect(
        table.getByRole("cell", { name: value, exact: true }),
      ).toBeVisible();
      await expect(
        table.getByRole("cell", { name: "shared", exact: true }),
      ).toHaveCount(0);
    }
    /* Explicit displays retain their null rendering and override a different header. */
    options.categories.referenceDisplay = { columns: [{ name: "label" }] };
    await project.db.categories!.update!({ tenant_id: 0 }, { label: null });
    await syncOptions();
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "NULL", exact: true }),
    ).toBeVisible();
    await project.db.categories!.update!(
      { tenant_id: 0 },
      { label: "Second category" },
    );

    // An ordinary linked column can fall back to any hidden parent field, including zero.
    const fallback: ColumnConfig = {
      name: "Fallback",
      show: true,
      nested: {
        path: [
          {
            table: "categories",
            on: [{ tenant_id: "tenant_id", category_code: "code" }],
          },
        ],
        columns: ["label", "tenant_id", "code", "active"].map((name) => ({
          name,
          show: name === "label",
        })),
        display: { type: "values", labels: "none" },
        detailedFilter: [
          { fieldName: "label", type: "=", value: "Missing category" },
        ],
        fallbackColumn: "tenant_id",
      },
    };
    const fallbackColumns = [
      ...[
        "category_code",
        "user_id",
        "__managed_category_code",
        "tenant_id",
        "id",
      ].map((name) => ({ name, show: false })),
      fallback,
    ];
    /* Bulk removal restores both FK fields and preserves explicit linked columns across reloads. */
    await state.db.windows!.update(
      { id: windowId },
      {
        columns: fallbackColumns.map((column) => ({
          ...column,
          show:
            column.show ||
            column.name === "tenant_id" ||
            column.name === "category_code",
        })),
      },
    );
    await openDashboard();
    await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(2);
    await table
      .getByRole("columnheader")
      .filter({ hasText: "Fallback" })
      .click({ button: "right" });
    await page
      .getByText("Remove all reference displays", { exact: true })
      .click();
    for (const reload of [false, true]) {
      if (reload) await openDashboard();
      await expect(table.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(0);
      await expect(
        table.getByRole("cell", { name: "shared", exact: true }),
      ).toBeVisible();
      await expect(
        table.getByRole("cell", { name: "0", exact: true }),
      ).toHaveCount(2);
    }
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne({ id: windowId });
        return saved!.columns!.find((column) => column.name === "Fallback");
      })
      .toMatchObject(fallback);
    await state.db.windows!.update(
      { id: windowId },
      { columns: fallbackColumns },
    );
    await expect(
      table.getByRole("cell", { name: "0", exact: true }),
    ).toHaveCount(1);
    await table.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="Fallback"]')
      .getByTestId("W_TableMenu_ColumnList.options")
      .click();
    await page
      .getByTestId("W_TableMenu_ColumnList.linkedColumnOptions")
      .click();
    await page.getByText("More options", { exact: true }).click();
    await page.getByTestId("LinkedColumn.fallbackColumn").click();
    await page
      .getByTestId("SearchList.List")
      .last()
      .locator('[data-key="__managed_category_code"]')
      .click();
    await page.getByTestId("LinkedColumn.Add").click();
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne({ id: windowId });
        return saved!.columns!.find(({ name }) => name === "Fallback")?.nested
          ?.fallbackColumn;
      })
      .toBe("__managed_category_code");
    await openDashboard();
    await expect(
      table.getByRole("cell", { name: "Existing column", exact: true }),
    ).toBeVisible();

    // Returned rows take precedence, and removing the fallback restores an empty cell.
    fallback.nested!.fallbackColumn = "__managed_category_code";
    fallback.nested!.detailedFilter = [];
    await state.db.windows!.update(
      { id: windowId },
      { columns: fallbackColumns },
    );
    await expect(
      table.getByRole("cell", { name: "Second category", exact: true }),
    ).toBeVisible();
    /* A parent field can label the button for a different linked record. */
    fallback.nested!.display = {
      type: "drillable-records",
      useFallbackAsLabel: true,
    };
    await state.db.windows!.update(
      { id: windowId },
      { columns: fallbackColumns },
    );
    const parentLabel = table.getByTestId("LinkedColumn.OpenRecord");
    await expect(parentLabel).toHaveText("Existing column");
    await parentLabel.click();
    await expect(cards).toContainText("Second category");
    await page.getByTestId("Popup.close").last().click();
    fallback.nested!.detailedFilter = [
      { fieldName: "label", type: "=", value: "Missing category" },
    ];
    delete fallback.nested!.fallbackColumn;
    await state.db.windows!.update(
      { id: windowId },
      { columns: fallbackColumns },
    );
    await expect(
      table.getByRole("cell", { name: "Second category", exact: true }),
    ).toHaveCount(0);
    await expect(
      table.getByRole("cell", { name: "Existing column", exact: true }),
    ).toHaveCount(0);
    await expect(table.getByTestId("TableBody").getByRole("row")).toHaveCount(
      1,
    );
  } finally {
    await project.db.category_items!.delete!({});
    await project.db.categories!.delete!({});
    writeFileSync(sourcePath, originalSource);
    await sync();
    await state.db.windows!.update(
      { id: windowId },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        options: originalWindow!.options,
        filter: originalWindow!.filter,
        sort: originalWindow!.sort,
      },
    );
    state.disconnect();
    project.disconnect();
  }
});

test("column quick stats expand an edge-anchored popup before SVG capture", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  try {
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        { name: "id", show: true, width: 600 },
        { name: "name", show: true, width: 100 },
      ],
    });
    await page.setViewportSize({ width: 900, height: 900 });
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const users = page.locator('[data-table-name="users"]');
    await expect(users.getByTestId("TableBody")).toContainText("Alice");
    const nameHeader = users.locator('[role="columnheader"][data-key="name"]');
    await nameHeader.click({ button: "right" });
    await page.getByTestId("Popup.close").click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await nameHeader.click({ button: "right" });
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.evaluate(() => window.toSVG(document.body));
    await page.locator('[data-key="Quick Stats"]').click();

    const quickStats = page.getByTestId("ColumnQuickStats");
    await expect(quickStats).toContainText("Distinct:");
    await expect(quickStats).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("Popup.header")).toBeInViewport({ ratio: 1 });

    const svgStats = await page.evaluate(async () => {
      const screenshots = await window.toSVG(document.body);
      if (!screenshots) throw new Error("SVG screenshot missing");
      return [screenshots.light, screenshots.dark].map((screenshot) => {
        const svg = new DOMParser().parseFromString(
          screenshot,
          "image/svg+xml",
        );
        return svg.querySelector('[data-command="ColumnQuickStats"]')
          ?.textContent;
      });
    });
    for (const stats of svgStats) {
      expect(stats).toContain("Alice");
      expect(stats).toContain("Bob");
    }
    await expect(quickStats).toBeInViewport({ ratio: 1 });
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
    });
    state.disconnect();
  }
});

test("column list edits computed functions and aggregate filters", async ({
  page,
}) => {
  const computedColumn: ColumnConfig = {
    name: "User total",
    show: true,
    width: 180,
    style: {
      type: "Conditional",
      column: "id",
      conditions: [{ operator: "=", condition: 1, chipColor: "#123456" }],
    },
    computedConfig: {
      column: undefined,
      funcDef: {
        key: "$countAll",
        label: "Count all",
        subLabel: "",
        isAggregate: true,
      },
      tsDataType: "string",
      udt_name: "int8",
    },
  };
  const state = await deployment.connectStateAs("admin");
  try {
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.endpoint);
    await page
      .locator(`[data-key=${JSON.stringify(config.id)}]`)
      .getByTestId("Connection.openConnection")
      .click({ timeout: 30_000 });
    const users = page.locator('[data-table-name="users"]');
    await expect(users.getByTestId("TableBody")).toContainText("Alice");
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        ...configuredColumns
          .filter((column) => !column.nested)
          .map((column) => ({ ...column, show: false })),
        computedColumn,
      ],
    });
    const cell = users.getByTestId("TableBody").getByRole("cell").last();
    await expect(cell).toHaveText("2");
    await expect(cell.getByText("2", { exact: true })).toHaveAttribute(
      "title",
      "User total\n2",
    );
    await users.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    const openEditor = async () => {
      await page
        .getByTestId("SearchList.List")
        .locator('[data-key="User total"]')
        .getByTestId("W_TableMenu_ColumnList.options")
        .click();
      await page
        .getByTestId("W_TableMenu_ColumnList.editComputedColumn")
        .click();
    };
    await openEditor();
    const editor = page.getByTestId("QuickAddComputedColumn");
    await expect(editor.getByTestId("QuickAddComputedColumn.name")).toHaveValue(
      "User total",
    );
    await editor.getByTestId("RenderFilter.edit").click();
    await page
      .getByTestId("GroupedFilterControl")
      .getByTestId("SmartAddFilter")
      .click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="name"]')
      .last()
      .click();
    await page.getByTestId("FilterWrapper.typeSelect").click();
    await page.getByTestId("SearchList.List").locator('[data-key="="]').click();
    const filterInput = page
      .getByTestId("FilterWrapper")
      .locator('.SmartSearch input[type="text"]');
    await filterInput.fill("Alice");
    await page.locator('[data-label="Alice"]').last().click();
    await page.getByTestId("RenderFilter.done").click();
    await editor.getByTestId("QuickAddComputedColumn.Add").click();
    await expect(cell).toHaveText("1");

    await openEditor();
    await expect(editor.getByTestId("RenderFilter.edit")).toHaveText(
      "Filter (1)",
    );
    await editor
      .getByRole("button", { name: "COUNT ALL", exact: true })
      .click();
    await editor
      .getByTestId("FunctionSelector")
      .locator('[data-key="$sum"]')
      .click();
    await editor
      .getByTestId("SearchList.List")
      .locator('[data-key="Id"]')
      .click();
    await editor.getByTestId("QuickAddComputedColumn.Add").click();
    await expect(cell).toHaveText("2");

    await expect
      .poll(() =>
        state.db
          .windows!.findOne(usersWindowFilter)
          .then((w) => w!.columns!.find((c) => c.name === "User total")),
      )
      .toMatchObject({
        name: "User total",
        width: 180,
        show: true,
        style: computedColumn.style,
        computedConfig: {
          column: "id",
          funcDef: { key: "$sum" },
          aggregateOptions: {
            filter: { $and: [{ fieldName: "name", value: "Alice" }] },
          },
        },
      });

    await openEditor();
    await editor
      .getByTestId("QuickAddComputedColumn.name")
      .fill("Cancelled edit");
    await editor.getByRole("button", { name: "Cancel", exact: true }).click();
    await openEditor();
    await expect(editor.getByTestId("QuickAddComputedColumn.name")).toHaveValue(
      "User total",
    );
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
    });
    state.disconnect();
  }
});

test("linked columns render independent barcharts and scales", async ({
  page,
}) => {
  const source = configuredColumns.find(
    (column) => column.name === "Task status",
  )!;
  const nested = { ...source.nested!, limit: 20 };
  const bars: ColumnConfig = {
    ...source,
    nested: {
      ...nested,
      columns: nested.columns.map((column) => ({
        ...column,
        format:
          column.name === "Open" ? { type: "Percentage" }
          : column.name === "Closed" ?
            { type: "Unit", params: { sourceUnit: "MW" } }
          : undefined,
        style: { type: "None" },
      })),
    },
  };
  const scales: ColumnConfig = {
    ...source,
    name: "Scales",
    nested: {
      ...nested,
      columns: nested.columns.map((column) => ({
        ...column,
        // Reuse aliases with different ranges to catch parent/child mix-ups.
        name:
          column.name === "Open" ? "Closed"
          : column.name === "Closed" ? "Open"
          : column.name,
        style: {
          type: "Scale",
          minColor: "#000000",
          maxColor: "#ffffff",
          textColor: "#123456",
        },
      })),
    },
  };
  const parentStyleOnly: ColumnConfig = {
    ...source,
    name: "Parent style only",
    style: { type: "Barchart", barColor: "#123456", textColor: "#000000" },
    nested: {
      ...nested,
      columns: nested.columns.map((column) => ({
        ...column,
        show: column.name === "Open",
      })),
    },
  };
  const totalStyle = {
    type: "Barchart",
    barColor: "#123456",
    textColor: "#000000",
    showTotal: true,
  } satisfies ColumnConfig["style"];
  const rootColumns = configuredColumns.filter((column) => !column.nested);
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const project = await deployment.connectProjectAs("admin");
  try {
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        { name: "name", show: true },
        {
          name: "id",
          show: true,
          format: { type: "Unit", params: { sourceUnit: "GB" } },
          style: {
            ...totalStyle,
            range: { min: 0, max: { column: "manager_id" } },
          },
        },
        {
          name: "capacity_bytes",
          label: "Capacity",
          show: true,
          style: totalStyle,
        },
      ] satisfies ColumnConfig[],
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.endpoint);
    await page
      .locator(`[data-key=${JSON.stringify(config.id)}]`)
      .getByTestId("Connection.openConnection")
      .click({ timeout: 30_000 });
    const users = page.locator('[data-table-name="users"]');
    const rows = users.getByTestId("TableBody").getByRole("row");
    const alice = rows.filter({ hasText: "Alice" });
    const bob = rows.filter({ hasText: "Bob" });
    const aliceBars = alice.locator(".CellBarchartFill");
    const bobBars = bob.locator(".CellBarchartFill");
    /* A hidden maximum column supplies the total per row. Bob's maximum is NULL. */
    const capacity = capacityBytes.toLocaleString("en-US");
    await expect(alice.locator(".ProgressBar")).toHaveText([
      "2/1GB",
      `${capacity} / ${capacity}`,
    ]);
    await expect(bob.getByText("1 GB", { exact: true })).toHaveAttribute(
      "title",
      "Id\n1",
    );
    await expect(bobBars).toHaveCount(0);
    await state.db.windows!.update(usersWindowFilter, {
      options: { ...originalWindow!.options, maxCellChars: 8 },
    });
    await expect(
      alice
        .locator(".ProgressBar")
        .getByTitle(`Capacity\n${capacityBytes}`, { exact: true }),
    ).toHaveText(`${capacity.slice(0, 8)}...`);
    await state.db.windows!.update(usersWindowFilter, {
      options: originalWindow!.options,
      columns: [
        { name: "name", show: true },
        {
          name: "id",
          show: true,
          style: {
            ...totalStyle,
            range: { min: 0, max: { column: "capacity_bytes" } },
          },
        },
      ],
    });
    await expect(alice.locator(".ProgressBar")).toHaveText([`2 / ${capacity}`]);
    await state.db.windows!.update(usersWindowFilter, {
      columns: [...rootColumns, bars, scales, parentStyleOnly],
    });
    await expect(aliceBars).toHaveCount(0);

    // Both style menus must edit the children, leaving the parent unstyled.
    await users
      .getByRole("columnheader")
      .filter({ hasText: "Task status" })
      .click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    await expect(page.getByText("Style mode", { exact: true })).toHaveCount(2);
    await page
      .locator('[data-key="Open"]')
      .getByRole("button", { name: "None", exact: true })
      .click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="Barchart"]')
      .click();
    await expect(aliceBars).toHaveCount(1);
    /* A custom range also works on linked aggregate values. */
    const openStyle = page.locator('[data-key="Open"]');
    await openStyle.getByRole("button", { name: "Auto", exact: true }).click();
    await page.getByRole("option", { name: "Custom", exact: true }).click();
    await openStyle
      .getByRole("spinbutton", { name: "Maximum value" })
      .fill("8");
    await expect(aliceBars).toHaveAttribute("style", /width: 25%;/);
    const showTotal = openStyle.getByRole("checkbox", { name: "Show total" });
    await showTotal.check();
    await expect(alice.locator(".ProgressBar")).toHaveText("2% / 8%");
    await expect(bob.locator(".ProgressBar")).toHaveText("0% / 8%");
    await showTotal.uncheck();
    await expect(alice.locator(".ProgressBar")).toHaveText("2%");
    await openStyle
      .getByRole("spinbutton", { name: "Minimum value" })
      .fill("8");
    await expect(aliceBars).toHaveCount(0);
    await openStyle
      .getByRole("button", { name: "Custom", exact: true })
      .click();
    await page.getByRole("option", { name: "Auto", exact: true }).click();
    await expect(aliceBars).toHaveAttribute("style", /width: 100%;/);
    await page.getByTestId("Popup.close").last().click();

    await users.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="Task status"]')
      .getByTestId("W_TableMenu_ColumnList.options")
      .click();
    await page.getByTestId("W_TableMenu_ColumnList.style").click();
    await expect(page.getByText("Style mode", { exact: true })).toHaveCount(2);
    await page
      .locator('[data-key="Closed"]')
      .getByRole("button", { name: "None", exact: true })
      .click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="Barchart"]')
      .click();
    await expect(aliceBars).toHaveCount(2);
    await expect(bobBars).toHaveCount(2);
    await expect(alice.locator(".ProgressBar")).toHaveText(["2%", "1 MW"]);
    await expect(bob.locator(".ProgressBar")).toHaveText(["0%", "2 MW"]);
    const closedStyle = page.locator('[data-key="Closed"]');
    const closedBar = alice.locator(".ProgressBar").nth(1);
    await closedStyle.getByRole("checkbox", { name: "Show total" }).check();
    await expect(closedBar).toHaveText("1/2MW");
    await closedStyle
      .getByRole("button", { name: "Auto", exact: true })
      .click();
    await page.getByRole("option", { name: "Custom", exact: true }).click();
    await closedStyle
      .getByRole("spinbutton", { name: "Maximum value" })
      .fill("30000");
    await expect(closedBar).toHaveText("1MW/30GW");
    await closedStyle
      .getByRole("button", { name: "Custom", exact: true })
      .click();
    await page.getByRole("option", { name: "Auto", exact: true }).click();
    await expect(alice.locator(".CellBarchartTrack").nth(1)).toBeVisible();
    await expect(aliceBars.nth(1)).toHaveCSS("width", "0px");
    const savedWindow = await state.db.windows!.findOne(usersWindowFilter);
    const savedColumn = savedWindow!.columns!.find(
      (c) => c.name === "Task status",
    )!;
    expect(savedColumn.style).toBeUndefined();
    expect(
      savedColumn
        .nested!.columns.filter((c) => c.show)
        .map((c) => c.style?.type),
    ).toEqual(["Barchart", "Barchart"]);
    await page.keyboard.press("Escape");
    await page.getByTestId("Popup.close").last().click();
    for (const [index, width] of ["100%", "0%"].entries()) {
      await expect(aliceBars.nth(index)).toHaveAttribute(
        "style",
        new RegExp(`(?:^|; )width: ${width};`),
      );
    }
    for (const [index, width] of ["0%", "100%"].entries()) {
      await expect(bobBars.nth(index)).toHaveAttribute(
        "style",
        new RegExp(`(?:^|; )width: ${width};`),
      );
    }
    const scaleCells = (row: typeof alice) =>
      row.locator('[style*="background-color"]');
    await expect(scaleCells(alice)).toHaveCount(2);
    await expect(scaleCells(alice).nth(0)).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(scaleCells(alice).nth(1)).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await expect(scaleCells(bob).nth(0)).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await expect(scaleCells(bob).nth(1)).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );

    // Ranges must follow the parent filter, including a constant range.
    await state.db.windows!.update(usersWindowFilter, {
      filter: [{ fieldName: "name", type: "$eq", value: "Alice" }],
    });
    await expect(bob).toHaveCount(0);
    await expect(scaleCells(alice).nth(0)).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await expect(aliceBars.nth(0)).toHaveAttribute("style", /width: 0%;/);

    // Raw nested rows use their own extrema, independently of display order.
    await state.db.windows!.update(usersWindowFilter, {
      filter: [],
      columns: [
        ...rootColumns,
        {
          name: "Raw tasks",
          show: true,
          nested: {
            ...nested,
            display: { type: "values", labels: "above" },
            sort: { key: "id", asc: false },
            detailedFilter: [
              { fieldName: "status", type: "$eq", value: "open" },
            ],
            columns: [
              {
                name: "id",
                show: true,
                style: {
                  type: "Barchart",
                  barColor: "#123456",
                  textColor: "#000000",
                },
              },
              {
                name: "due",
                show: true,
                style: {
                  type: "Scale",
                  minColor: "#000000",
                  maxColor: "#ffffff",
                  textColor: "#123456",
                },
              },
              ...["title", "status", "user_id"].map((name) => ({
                name,
                show: false,
              })),
            ],
          },
        },
      ],
    });
    await expect(aliceBars).toHaveCount(2);
    await expect(aliceBars.nth(0)).toHaveAttribute("style", /width: 100%;/);
    await expect(aliceBars.nth(1)).toHaveAttribute(
      "style",
      /(?:^|; )width: 0%;/,
    );
    await expect(scaleCells(alice).nth(0)).toHaveCSS(
      "background-color",
      "rgb(255, 255, 255)",
    );
    await expect(scaleCells(alice).nth(1)).toHaveCSS(
      "background-color",
      "rgb(0, 0, 0)",
    );
    await expect(bobBars).toHaveCount(0);

    /* A linked update must leave the two-card list and its viewport in place. */
    await state.db.windows!.update(usersWindowFilter, {
      options: {
        ...originalWindow!.options,
        viewAs: { type: "card" },
        refresh: { type: "Realtime", throttleSeconds: 0 },
      },
    });
    const bobCard = users
      .getByTestId("CardView.row")
      .filter({ has: page.getByRole("button", { name: "Bob", exact: true }) });
    await expect(bobCard).toBeVisible();
    await expect(users.getByTestId("Pagination")).toHaveCount(0);
    const originalCard = await bobCard.elementHandle();
    const viewportChanges = await users.evaluateHandle((table) => {
      let paginationAppeared = false;
      const observer = new MutationObserver(() => {
        paginationAppeared ||= !!table.querySelector(
          '[data-command="Pagination"]',
        );
      });
      observer.observe(table, { subtree: true, childList: true });
      return () => {
        observer.disconnect();
        return paginationAppeared;
      };
    });
    await project.db.tasks!.update!(
      { title: "Bob closed" },
      { status: "open" },
    );
    await expect(bobCard.locator(".ProgressBar")).toBeVisible();
    expect(await originalCard.evaluate((card) => card.isConnected)).toBe(true);
    expect(
      await viewportChanges.evaluate((stopObserving) => stopObserving()),
    ).toBe(false);
  } finally {
    await project.db.tasks!.update!(
      { title: "Bob closed" },
      { status: "closed" },
    );
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
      filter: [],
      options: originalWindow!.options,
    });
    project.disconnect();
    state.disconnect();
  }
});

test("column palettes preserve CSS variables and update fixed, conditional, scale and bar styles with the theme", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const linkedCounts = configuredColumns.find(
    (column) => column.name === "Task status",
  )!;
  const columns: ColumnConfig[] = [
    {
      name: "name",
      show: true,
      style: {
        type: "Fixed",
        textColor: "var(--green)",
        chipColor: "var(--light-green)",
        borderColor: "var(--green)",
      },
    },
    {
      name: "email",
      show: true,
      style: {
        type: "Conditional",
        column: "name",
        conditions: [
          {
            operator: "=",
            condition: "Alice",
            textColor: "var(--blue)",
            chipColor: "var(--light-blue)",
          },
        ],
        defaultStyle: {
          textColor: "var(--gray)",
          chipColor: "var(--light-gray)",
        },
      },
    },
    {
      name: "id",
      show: true,
      style: {
        type: "Scale",
        textColor: "var(--text-0)",
        minColor: "var(--light-green)",
        maxColor: "var(--light-red)",
      },
    },
    {
      ...linkedCounts,
      nested: {
        ...linkedCounts.nested!,
        columns: linkedCounts.nested!.columns.map((column) => ({
          ...column,
          style: {
            type: "Barchart",
            barColor: "var(--green)",
            textColor: "var(--text-0)",
          },
        })),
      },
    },
  ];
  try {
    await state.db.windows!.update(usersWindowFilter, { columns });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.endpoint);
    await page
      .locator(`[data-key=${JSON.stringify(config.id)}]`)
      .getByTestId("Connection.openConnection")
      .click({ timeout: 30_000 });
    const users = page.locator('[data-table-name="users"]');
    const alice = users.getByTestId("TableBody").getByRole("row").filter({
      hasText: "Alice",
    });
    const bob = users.getByTestId("TableBody").getByRole("row").filter({
      hasText: "Bob",
    });
    const aliceName = alice.getByText("Alice", { exact: true });
    const aliceEmail = alice.getByText("alice@example.com", { exact: true });
    const bobEmail = bob.getByText("bob@example.com", { exact: true });
    const aliceScale = alice.locator('[style*="color-mix"]');
    const aliceBar = alice.locator(".CellBarchartFill").first();
    await expect(aliceName).toBeVisible();

    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => {
        document.documentElement.classList.remove("light-theme", "dark-theme");
        document.documentElement.classList.add(`${theme}-theme`);
      }, theme);
      /* Every documented color must exist in CSS, including neutral defaults. */
      const documentedColors = [
        ...new Set(COLUMN_COLOR_DESCRIPTION.match(/var\(--[\w-]+\)/g)),
      ];
      const cssPalette = await page.evaluate((documentedColors) => {
        const rootStyle = getComputedStyle(document.documentElement);
        return {
          backgrounds: Array.from(rootStyle)
            .filter((name) => name.startsWith("--light-"))
            .map((name) => `var(${name})`)
            .sort(),
          invalidColors: documentedColors.filter((color) => {
            const value = rootStyle.getPropertyValue(color.slice(4, -1)).trim();
            return !value || !CSS.supports("color", value);
          }),
        };
      }, documentedColors);
      expect(cssPalette.invalidColors).toEqual([]);
      expect(cssPalette.backgrounds).toEqual(
        COLUMN_COLOR_PALETTE.filter((color) =>
          color.startsWith("var(--light-"),
        ).sort(),
      );
      await expect(aliceName).toHaveCSS(
        "color",
        theme === "light" ? "rgb(0, 146, 100)" : "rgb(8, 196, 137)",
      );
      await expect(
        alice.locator('[style*="background-color: var(--light-green)"]'),
      ).toHaveCSS(
        "background-color",
        theme === "light" ?
          "rgba(0, 196, 110, 0.2)"
        : "rgba(0, 185, 104, 0.13)",
      );
      await expect(aliceEmail).toHaveCSS(
        "color",
        theme === "light" ? "rgb(28, 100, 242)" : "rgb(49, 193, 255)",
      );
      await expect(bobEmail).toHaveCSS(
        "color",
        theme === "light" ? "rgb(75, 85, 99)" : "rgb(191, 191, 191)",
      );
      await expect(aliceBar).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(0, 146, 100)" : "rgb(8, 196, 137)",
      );
      await expect(aliceScale).toHaveCSS(
        "background-color",
        theme === "light" ?
          "color(srgb 0.992157 0.909804 0.909804)"
        : "color(srgb 0.992157 0.203922 0.203922 / 0.160784)",
      );
    }

    /* The picker must resolve variables for its native input without saving RGB. */
    await users
      .getByRole("columnheader")
      .filter({ hasText: "name" })
      .click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    const styleControls = page.locator(".ColumnStyleControls");
    await styleControls
      .locator(".ColorPicker")
      .first()
      .getByRole("button")
      .click();
    await expect(page.locator('input[type="color"]')).toHaveValue("#08c489");
    expect(
      await page
        .getByTestId("Popup.content")
        .last()
        .locator("button[data-key]")
        .evaluateAll((buttons) =>
          buttons.map((button) => button.getAttribute("data-key")),
        ),
    ).toEqual(COLUMN_COLOR_PALETTE);
    await page.locator('[data-key="var(--purple)"]').click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return window?.columns?.find((column) => column.name === "name")?.style;
      })
      .toMatchObject({ type: "Fixed", textColor: "var(--purple)" });
    await styleControls
      .locator(".ChipStylePalette")
      .getByText("Lorem")
      .nth(13)
      .click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return window?.columns?.find((column) => column.name === "name")?.style;
      })
      .toMatchObject({
        type: "Fixed",
        textColor: "var(--green)",
        chipColor: "var(--light-green)",
        borderColor: "var(--green)",
      });
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: configuredColumns,
    });
    state.disconnect();
  }
});

test("HTML columns contain allowed inline styles and block active content and sanitizer bypasses", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalUser = await project.db.users!.findOne!({ name: "Alice" });
  const probeUrl = `${deployment.endpoint}/__restricted_html_probe__`;
  const unexpectedRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("__restricted_html_probe__")) {
      unexpectedRequests.push(request.url());
    }
  });
  const paragraphStyles =
    "color:#123456;background-color:#eef2ff;padding:4px 8px;border-width:1px;border-style:solid;border-color:#123456;border-radius:4px;font-size:16px;text-align:left";
  const oversizedBlock =
    '<div style="width:999px;height:8px;background-color:#aabbcc">Wide</div>';
  const html = [
    oversizedBlock,
    `<p id="html-probe" class="fixed" style="${paragraphStyles};position:fixed;left:-9999px;top:0;z-index:999999;transform:translateX(100vw);filter:url(${probeUrl});background-image:url(${probeUrl});--probe:url(${probeUrl});box-shadow:0 0 999px red;overflow:visible;contain:none" onclick="window.restrictedHtmlExecuted=true"><strong title="removed">Safe &amp; sound</strong><br><em>Italic</em></p>`,
    `<span style="color:var(--probe);background-color:url(${probeUrl});margin:-100px;padding:calc(-20px);width:calc(100vw);height:expression(alert(1));font-size:99999px">Unsafe styles</span>`,
    '<ul><li>One</li></ul><table><tbody><tr><td colspan="2">Cell</td></tr></tbody></table>',
    '<a href="javascript:window.restrictedHtmlExecuted=true">Link text</a>',
    `<img src="${probeUrl}" onerror="window.restrictedHtmlExecuted=true">`,
    `<svg onload="window.restrictedHtmlExecuted=true"><image href="${probeUrl}" /></svg>`,
    "<script>window.restrictedHtmlExecuted=true</script><style>body{display:none}</style>",
    `<iframe src="${probeUrl}"></iframe><object data="${probeUrl}"></object><embed src="${probeUrl}">`,
    `<video src="${probeUrl}"><source src="${probeUrl}"></video><audio src="${probeUrl}"></audio>`,
    `<link rel="stylesheet" href="${probeUrl}"><meta http-equiv="refresh" content="0;url=${probeUrl}">`,
    `<form action="${probeUrl}"><input autofocus onfocus="window.restrictedHtmlExecuted=true"><button>Button text</button></form>`,
    '<div data-value="removed" aria-label="removed" contenteditable tabindex="0">Plain</div>',
  ].join("");
  const expectedHtml = [
    oversizedBlock,
    `<p style="${paragraphStyles}"><strong>Safe &amp; sound</strong><br><em>Italic</em></p>`,
    "<span>Unsafe styles</span>",
    "<ul><li>One</li></ul><table><tbody><tr><td>Cell</td></tr></tbody></table>",
    "Link textButton text<div>Plain</div>",
  ].join("");
  const columns: ColumnConfig[] = [
    { name: "name", show: true },
    { name: "email", show: true, width: 300, format: { type: "HTML" } },
    {
      /* A truthy row value must never disable sanitisation. */
      name: "noSanitize",
      show: true,
      computedConfig: {
        column: "name",
        funcDef: { key: "$upper", label: "Uppercase", subLabel: "" },
        tsDataType: "string",
        udt_name: "text",
      },
    },
  ];
  try {
    await project.db.users!.update!({ name: "Alice" }, { email: html });
    await state.db.windows!.update(usersWindowFilter, { columns });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const alice = users.getByRole("row").filter({ hasText: "Alice" });
    const renderedHtml = alice.locator(".HTMLColumn");
    const expectContainedStyles = async (container: typeof renderedHtml) => {
      await expect(container.locator("p")).toHaveCSS(
        "color",
        "rgb(18, 52, 86)",
      );
      await expect(container.locator("p")).toHaveCSS("padding", "4px 8px");
      const clipping = await container.evaluate((element) => {
        const oversizedChild = element.firstElementChild!;
        const containerBounds = element.getBoundingClientRect();
        const childBounds = oversizedChild.getBoundingClientRect();
        const probeX = containerBounds.right + 2;
        const probeY = childBounds.top + 4;
        return {
          overflows:
            childBounds.right > probeX &&
            probeX < window.innerWidth &&
            probeY >= 0 &&
            probeY < window.innerHeight,
          paintsOutside: document
            .elementsFromPoint(probeX, probeY)
            .some((hit) => oversizedChild.contains(hit)),
        };
      });
      expect(clipping).toEqual({ overflows: true, paintsOutside: false });
    };
    await expect(
      alice.getByRole("cell", { name: "ALICE", exact: true }),
    ).toBeVisible();
    await expect(renderedHtml.locator("strong")).toHaveText("Safe & sound");
    expect(await renderedHtml.innerHTML()).toBe(expectedHtml);
    await expectContainedStyles(renderedHtml);
    await renderedHtml.locator("p").click();
    expect(await page.evaluate(() => "restrictedHtmlExecuted" in window)).toBe(
      false,
    );
    expect(unexpectedRequests).toEqual([]);

    /* Previously saved options cannot widen the allowlist or skip sanitisation. */
    const legacyFormat = {
      type: "HTML" as const,
      params: { noSanitize: true, allowedHTMLTags: ["img", "svg", "script"] },
    };
    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((column) =>
        column.name === "email" ? { ...column, format: legacyFormat } : column,
      ),
      options: {
        ...originalWindow!.options,
        viewAs: { type: "card", maxCardWidth: "500px" },
      },
    });
    const cardHtml = users
      .getByTestId("CardView.row")
      .filter({ hasText: "Alice" })
      .locator(".HTMLColumn");
    await expect(cardHtml.locator("strong")).toHaveText("Safe & sound");
    expect(await cardHtml.innerHTML()).toBe(expectedHtml);
    await expectContainedStyles(cardHtml);
    expect(await page.evaluate(() => "restrictedHtmlExecuted" in window)).toBe(
      false,
    );
    expect(unexpectedRequests).toEqual([]);

    await project.db.users!.update!({ name: "Alice" }, { email: "" });
    await expect(cardHtml).toBeEmpty();
  } finally {
    await project.db.users!.update!(
      { name: "Alice" },
      { email: originalUser!.email },
    );
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalWindow!.columns,
      options: originalWindow!.options,
    });
    project.disconnect();
    state.disconnect();
  }
});

test("mapped columns display and search titles, stored values and unmatched values", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  try {
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        {
          name: "user_title",
          format: {
            type: "Mapped",
            params: {
              column: "name",
              values: {
                Alice: {
                  title: "Administrator",
                  icon: "Account",
                  color: "green",
                },
              },
            },
          },
        },
      ],
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const mappedCell = users.getByRole("cell", {
      name: "Administrator",
      exact: true,
    });
    await expect(mappedCell.locator(".btn-color-green svg")).toBeVisible();
    const unmatchedCell = users.getByRole("cell", { name: "Bob", exact: true });
    await expect(unmatchedCell).toBeVisible();
    await expect(unmatchedCell.locator("svg")).toHaveCount(0);
    const resize = users
      .getByRole("columnheader")
      .filter({ hasText: "user_title" })
      .getByTestId("TableHeader.resizeHandle");
    const handle = (await resize.boundingBox())!;
    await page.mouse.move(
      handle.x + handle.width / 2,
      handle.y + handle.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(handle.x + 60, handle.y + handle.height / 2, {
      steps: 4,
    });
    await page.mouse.up();
    await expect
      .poll(async () => {
        const saved = await state.db.windows!.findOne(usersWindowFilter);
        const column = saved?.columns?.find(
          ({ name }) => name === "user_title",
        );
        return [column?.width, column?.computedConfig];
      })
      .toEqual([expect.any(Number), undefined]);

    if (!(await users.getByTestId("SmartFilterBar").isVisible())) {
      await users.getByTestId("dashboard.window.toggleFilterBar").click();
    }
    const search = users.getByTestId("SearchList.Input");
    const suggestions = users.getByTestId("SearchList.List");
    await search.fill("bob");
    await expect(suggestions.locator("strong")).toHaveText("Bob");
    for (const match of ["Ali", "minis"]) {
      await search.fill(match.toUpperCase());
      await expect(suggestions).toContainText("user_title:");
      await expect(suggestions.locator("strong")).toHaveText(match);
      await search.press("Enter");
      await expect(unmatchedCell).toHaveCount(0);
      await expect(mappedCell).toBeVisible();
      await state.db.windows!.update(usersWindowFilter, { filter: [] });
      await expect(unmatchedCell).toBeVisible();
    }

    /* Editing a case-sensitive search replaces the saved keys with the new matches. */
    await users.getByTestId("SearchList.MatchCase").click();
    await search.fill("Admin");
    await search.press("Enter");
    await expect(unmatchedCell).toHaveCount(0);
    await users.getByTestId("FilterWrapper_FieldName").click();
    const editSearch = users
      .getByTestId("FilterWrapper")
      .getByTestId("SearchList.Input");
    await editSearch.fill("admin");
    await editSearch.press("Enter");
    await expect(mappedCell).toHaveCount(0);
    await editSearch.fill("minis");
    await editSearch.press("Enter");
    await expect(mappedCell).toBeVisible();
    await expect
      .poll(
        async () =>
          (await state.db.windows!.findOne(usersWindowFilter))?.filter,
      )
      .toEqual([
        expect.objectContaining({
          value: "minis",
          matchCase: true,
          searchColumns: [{ name: "name", mappedKeys: ["Alice"] }],
        }),
      ]);

    await state.db.windows!.update(usersWindowFilter, {
      filter: [],
      columns: [
        {
          name: "email",
          format: {
            type: "Mapped",
            params: {
              column: "name",
              values: { Alice: { title: "Contact Alice" } },
            },
          },
        },
        {
          name: "id",
          format: {
            type: "Mapped",
            params: { values: { 1: { title: "First user" } } },
          },
        },
      ],
    });
    await expect(
      users.getByRole("cell", { name: "Contact Alice" }),
    ).toBeVisible();
    await expect(users.getByRole("cell", { name: "First user" })).toBeVisible();
    await users.getByTestId("SearchList.MatchCase").click();
    await search.fill("contact");
    await expect(suggestions).toContainText("Contact Alice");
    await search.fill("first");
    await suggestions
      .getByRole("option")
      .filter({ hasText: "First user" })
      .click();
    await expect(
      users.getByRole("cell", { name: "Contact Alice" }),
    ).toHaveCount(0);
    await expect(users.getByRole("cell", { name: "First user" })).toBeVisible();

    /* A selected date suggestion must filter by its date, even when only the title matched. */
    await state.db.windows!.update(usersWindowFilter, {
      table_name: "tasks",
      filter: [],
      columns: [
        {
          name: "due",
          format: {
            type: "Mapped",
            params: { values: { "2026-01-02": { title: "Deadline" } } },
          },
        },
      ],
    });
    const tasks = page.locator(`[data-box-id="${originalWindow!.id}"]`);
    await expect(tasks.getByRole("cell", { name: "Deadline" })).toBeVisible();
    await tasks.getByTestId("SearchList.Input").fill("deadline");
    await tasks.getByRole("option").filter({ hasText: "Deadline" }).click();
    await expect(tasks.getByTestId("TableBody").getByRole("row")).toHaveText([
      "Deadline",
    ]);
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        filter: originalWindow!.filter,
        options: originalWindow!.options,
      },
    );
    state.disconnect();
  }
});

test("Markdown columns preview wrapped content and expand inline in tables and cards", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const markdown = [
    "**Preview**",
    "Wrapped Markdown paragraph. ".repeat(40),
    "```sql\nSELECT 1;\nSELECT 2;\n```",
    "**Final line**",
  ].join("\n\n");
  try {
    await project.db.users!.update!({ name: "Alice" }, { email: markdown });
    await project.db.users!.update!({ name: "Bob" }, { email: "**Short**" });
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        { name: "name", show: true },
        { name: "email", show: true, width: 240, format: { type: "Markdown" } },
      ],
      options: { ...originalWindow!.options, maxRowHeight: 100 },
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const row = users.getByRole("row").filter({ hasText: "Alice" });
    const preview = row.locator(".MarkdownColumn");
    const previewContent = preview.locator(":scope > .ScrollFade");
    await expect(previewContent).toHaveCSS("mask-image", /linear-gradient/);
    await expect(preview.locator("strong").first()).toHaveText("Preview");
    await expect(
      preview.getByRole("button", { name: "Expand" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect((await row.boundingBox())!.height).toBeLessThanOrEqual(100);
    await expect(
      users
        .getByRole("row")
        .filter({ hasText: "Bob" })
        .getByRole("button", { name: "Expand" }),
    ).toHaveCount(0);

    await preview.getByRole("button", { name: "Expand" }).click();
    await expect(
      preview.getByRole("button", { name: "Collapse" }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(previewContent).toHaveCSS("mask-image", "none");
    await expect(row).toHaveCSS("max-height", "none");
    expect((await row.boundingBox())!.height).toBeGreaterThan(100);
    await expect(preview.locator("code")).toHaveText("SELECT 1;\nSELECT 2;\n");
    await expect(
      preview.getByText("Final line", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("Popup.content")).toHaveCount(0);
    await preview.getByRole("button", { name: "Collapse" }).press("Enter");
    await expect(previewContent).toHaveCSS("mask-image", /linear-gradient/);
    await expect(row).toHaveCSS("max-height", "100px");
    expect((await row.boundingBox())!.height).toBeLessThanOrEqual(100);

    await state.db.windows!.update(usersWindowFilter, {
      options: {
        ...originalWindow!.options,
        viewAs: { type: "card", maxCardRowHeight: 100 },
      },
    });
    const card = users.getByTestId("CardView.row").filter({ hasText: "Alice" });
    const cardPreview = card.locator(".MarkdownColumn");
    await cardPreview.getByRole("button", { name: "Expand" }).click();
    await expect(
      cardPreview.getByRole("button", { name: "Collapse" }),
    ).toBeVisible();
    expect((await cardPreview.boundingBox())!.height).toBeGreaterThan(100);
    await expect(page.getByTestId("Popup.content")).toHaveCount(0);
    await cardPreview.getByRole("button", { name: "Collapse" }).click();

    /* Live value changes reset expansion and hide controls for short or empty content. */
    await cardPreview.getByRole("button", { name: "Expand" }).click();
    await project.db.users!.update!(
      { name: "Alice" },
      { email: "**Updated**" },
    );
    await expect(cardPreview.locator("strong")).toHaveText(["Updated"]);
    await expect(cardPreview.getByRole("button")).toHaveCount(0);
    await project.db.users!.update!({ name: "Alice" }, { email: "" });
    await expect(cardPreview).toHaveText("");
  } finally {
    await project.db.users!.update!(
      { name: "Alice" },
      { email: "alice@example.com" },
    );
    await project.db.users!.update!(
      { name: "Bob" },
      { email: "bob@example.com" },
    );
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalWindow!.columns,
      options: originalWindow!.options,
    });
    project.disconnect();
    state.disconnect();
  }
});

test("nested presentation keeps formats, drill-down, groups and entity overflow independent", async ({
  page,
}) => {
  const originalColumns: ColumnConfig[] = configuredColumns;
  const source = originalColumns.find((c) => c.name === "Task status")!;
  const aggregate = source.nested!.columns.find((c) => c.name === "Open")!;
  const money: ColumnConfig = {
    ...source,
    name: "Money",
    label: "Outstanding cost",
    // Parent value styling must not replace the formatted child or its drill-down.
    style: { type: "Fixed", textColor: "#00ff00" },
    nested: {
      ...source.nested!,
      display: { type: "values" },
      columns: source.nested!.columns.map((child) =>
        child.name !== "Open" ?
          { ...child, show: false }
        : {
            ...child,
            label: "Open cost",
            format: {
              type: "Currency",
              params: { mode: "Fixed", currencyCode: "GBP" },
            },
            computedConfig: {
              ...child.computedConfig!,
              column: "id",
              funcDef: { ...child.computedConfig!.funcDef, key: "$sum" },
            },
            style: {
              type: "Conditional",
              buttonVariant: "outline",
              conditions: [
                {
                  operator: ">",
                  condition: 0,
                  chipColor: "#fee2e2",
                  textColor: "#991b1b",
                },
              ],
            },
          },
      ),
    },
  };
  const drillableRecords: ColumnConfig = {
    ...originalColumns.find((c) => c.name === "Tasks")!,
    style: {
      type: "Conditional",
      column: "status",
      buttonVariant: "filled",
      conditions: [
        {
          operator: "=",
          condition: "open",
          chipColor: "#dcfce7",
          textColor: "#166534",
        },
      ],
    },
    nested: {
      ...originalColumns.find((c) => c.name === "Tasks")!.nested!,
      display: { type: "drillable-records" },
      limit: 1,
      detailedFilter: [{ fieldName: "status", type: "$eq", value: "open" }],
      columns: originalColumns
        .find((c) => c.name === "Tasks")!
        .nested!.columns.map((child) => ({
          ...child,
          show: child.show || child.name === "id",
        })),
    },
  };
  const grouped: ColumnConfig = {
    ...source,
    name: "Grouped",
    nested: {
      ...source.nested!,
      display: { type: "values", labels: "inline" },
      sort: { key: "status", asc: true },
      columns: [
        {
          ...aggregate,
          name: "Count",
          computedConfig: {
            ...aggregate.computedConfig!,
            aggregateOptions: undefined,
          },
        },
        ...source
          .nested!.columns.filter((c) => !c.computedConfig)
          .map((c) => ({ ...c, show: c.name === "status" })),
      ],
    },
  };
  const raw: ColumnConfig = {
    name: "Raw",
    show: true,
    style: { type: "Fixed", textColor: "#ff0000" },
    nested: {
      ...drillableRecords.nested!,
      display: { type: "values" },
      limit: 10,
      columns: drillableRecords.nested!.columns.map((c) => ({
        ...c,
        show: c.name === "id",
      })),
    },
  };
  const chart: ColumnConfig = {
    name: "Timeline",
    show: true,
    nested: {
      ...drillableRecords.nested!,
      limit: 200,
      sort: { key: "date", asc: true },
      display: {
        type: "timechart",
        dateCol: "due",
        renderStyle: "smooth-line",
        yAxis: { isCountAll: true },
      },
    },
  };
  const rootColumns = originalColumns
    .filter((column) => !column.nested)
    .map((column) =>
      column.name === "id" ?
        {
          ...column,
          show: true,
          style: {
            type: "Scale" as const,
            minColor: "#000000",
            maxColor: "#ffffff",
          },
        }
      : column,
    );
  let columns = [...rootColumns, money, drillableRecords, grouped, raw, chart];
  const state = await deployment.connectStateAs("admin");
  try {
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.endpoint);
    await page
      .locator(`[data-key=${JSON.stringify(config.id)}]`)
      .getByTestId("Connection.openConnection")
      .click({ timeout: 30_000 });
    const users = page.locator('[data-table-name="users"]');
    const alice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    await expect(alice).toBeVisible();
    await state.db.windows!.update(usersWindowFilter, { columns });
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Outstanding cost" }),
    ).toBeVisible();
    const costButton = alice
      .getByTestId("LinkedColumn.OpenRecords")
      .filter({ hasText: "£3.00" });
    await expect(costButton).toBeVisible();
    await expect(costButton).toHaveCSS(
      "background-color",
      "rgb(254, 226, 226)",
    );
    await expect(costButton).toHaveCSS("color", "rgb(153, 27, 27)");
    const costCell = alice.getByRole("cell").filter({ hasText: "£3.00" });
    await expect(costCell).toHaveCSS("text-align", "right");
    /* Numeric headers align with their values; mixed grouped headers stay left. */
    await expect(
      users
        .getByRole("columnheader", { name: "Outstanding cost", exact: true })
        .locator(":scope > .flex-row"),
    ).toHaveCSS("justify-content", "end");
    const numericHeader = users.locator('[role="columnheader"][data-key="id"]');
    await expect(numericHeader.locator(":scope > .flex-row")).toHaveCSS(
      "justify-content",
      "end",
    );
    const numericColumnIndex = await numericHeader.evaluate((header) =>
      [...header.parentElement!.children].indexOf(header),
    );
    await expect(alice.getByRole("cell").nth(numericColumnIndex)).toHaveCSS(
      "text-align",
      "right",
    );
    await expect(
      users
        .getByRole("columnheader", { name: "Grouped", exact: true })
        .locator(":scope > .flex-row"),
    ).toHaveCSS("justify-content", "normal");
    await expect(
      users
        .getByRole("columnheader", { name: "Raw", exact: true })
        .locator(":scope > .flex-row"),
    ).toHaveCSS("justify-content", "end");
    await expect(costCell).not.toContainText("Open cost"); // Auto labels omit the single header.
    await costButton.click();
    const popup = page.getByTestId("Popup.content").last();
    const popupHeading = page
      .getByTestId("Popup.header")
      .last()
      .getByRole("heading", { level: 4 });
    await expect(popupHeading).toHaveText("Open cost: Tasks");
    await expect(popup).toContainText("Open one");
    await expect(popup).toContainText("Open two");
    await expect(popup).not.toContainText("Closed one");
    await page.getByTestId("Popup.close").last().click();

    const entityButtons = alice.getByTestId("LinkedColumn.OpenRecord");
    await expect(entityButtons).toHaveCount(1);
    await expect(entityButtons).toHaveText("Open oneopen1");
    await expect(entityButtons).toHaveCSS("font-weight", "400");
    await expect(entityButtons.locator("..")).toHaveCSS("flex-wrap", "wrap");
    const status = entityButtons.locator(".RecordSummary_subHeader");
    await expect(status.locator("..")).toHaveCSS("flex-direction", "row");
    await expect(
      status.getByText("open", { exact: true }).locator(".."),
    ).toHaveCSS("background-color", "rgb(219, 234, 254)");
    await expect(entityButtons).toHaveCSS(
      "background-color",
      "rgb(220, 252, 231)",
    );
    await expect(entityButtons.locator("button")).toHaveCount(0);
    await alice.getByTestId("LinkedColumn.ViewAll").click();
    await expect(popupHeading).toHaveText("Tasks");
    await expect(popup).toContainText("Open two"); // Beyond the nested limit.
    await expect(popup).not.toContainText("Closed one");
    await expect(popup).not.toContainText("Bob closed");
    await page.getByTestId("Popup.close").last().click();

    /* A null avatar field can derive initials from another column. */
    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((column) =>
        column === drillableRecords ?
          {
            ...column,
            nested: {
              ...column.nested!,
              columns: column.nested!.columns.map((child) =>
                child.name === "avatar_url" ?
                  {
                    ...child,
                    show: true,
                    format: {
                      type: "Avatar",
                      params: { firstNameColumn: "title" },
                    },
                  }
                : child.name === "content_type" ? { ...child, show: true }
                : child,
              ),
            },
          }
        : column,
      ),
    });
    await expect(
      entityButtons.getByRole("img", { name: "Open one", exact: true }),
    ).toHaveText("OO");
    await expect(
      entityButtons.getByText("NULL", { exact: true }),
    ).toBeVisible();

    /* Hidden keys identify each non-aggregated row even when labels repeat. */
    const taskRecordButton = alice
      .getByRole("cell")
      .filter({ has: page.getByTestId("LinkedColumn.ViewAll") })
      .getByTestId("LinkedColumn.OpenRecord");
    for (const [shownNames, buttonVariant, expectedVariant] of [
      [["title"], undefined, "text"],
      [["status"], undefined, "text"],
      [["title", "status"], undefined, "card"],
      [["title"], "card", "card"],
      [["title", "status"], "text", "text"],
    ] as const) {
      await state.db.windows!.update(usersWindowFilter, {
        columns: columns.map((column) =>
          column === drillableRecords ?
            {
              ...drillableRecords,
              style: buttonVariant && { buttonVariant },
              nested: {
                ...drillableRecords.nested!,
                columns: drillableRecords.nested!.columns.map((child) => ({
                  ...child,
                  show: shownNames.some((name) => name === child.name),
                })),
              },
            }
          : column,
        ),
      });
      await expect(taskRecordButton).toHaveCount(1);
      await expect(taskRecordButton).toContainClass(`btn-${expectedVariant}`);
      await expect(taskRecordButton).toHaveText(
        shownNames
          .map((name) => (name === "title" ? "Open one" : "open"))
          .join(""),
      );
      await taskRecordButton.hover();
      await expect(taskRecordButton).toHaveCSS("filter", "none");
      if (shownNames[0] === "status") {
        await expect(taskRecordButton).toHaveCSS(
          "background-color",
          "rgb(219, 234, 254)",
        );
        await expect(taskRecordButton).toHaveCSS("color", "rgb(30, 64, 175)");
        await expect(taskRecordButton).toHaveCSS("border-radius", "12px");
      }
      await taskRecordButton.press("Enter");
      await expect(popup).toContainText("Open one");
      await expect(popup).not.toContainText("Open two");
      await expect(popup).not.toContainText("Closed one");
      await expect(popup).not.toContainText("Bob closed");
      await expect(popup.locator(".SmartCard")).toHaveCount(1);
      await expect(popup.locator(".SmartCardListControls")).toHaveCount(0);
      await page.getByTestId("Popup.close").last().click();
    }

    for (const limit of [0, 2, undefined]) {
      await state.db.windows!.update(usersWindowFilter, {
        columns: columns.map((column) =>
          column === drillableRecords ?
            {
              ...drillableRecords,
              nested: { ...drillableRecords.nested!, limit },
            }
          : column,
        ),
      });
      await expect(entityButtons).toHaveCount(limit === 0 ? 0 : 2);
      await expect(alice.getByTestId("LinkedColumn.ViewAll")).toHaveCount(
        limit === 0 ? 1 : 0,
      );
    }
    await state.db.windows!.update(usersWindowFilter, { columns });
    await expect(entityButtons).toHaveCount(1);

    const groupButton = page
      .getByTestId("LinkedColumn.OpenRecords")
      .filter({ hasText: /^[12]$/ });
    const groupedCell = alice.getByRole("cell").filter({ has: groupButton });
    const groupButtons = groupedCell.locator(groupButton);
    await expect(groupButtons).toHaveText(["1", "2"]);
    const statusChip = groupedCell
      .locator('[style*="background-color"]')
      .filter({ hasText: /^open$/ });
    await expect(statusChip).toHaveCSS(
      "background-color",
      "rgb(219, 234, 254)",
    );
    /* Styled drill-down buttons use the same dimensions as ordinary value chips. */
    for (const property of [
      "padding",
      "border-radius",
      "font-size",
      "line-height",
    ]) {
      const chipValue = await statusChip.evaluate(
        (element, property) =>
          getComputedStyle(element).getPropertyValue(property),
        property,
      );
      await expect(costButton).toHaveCSS(property, chipValue);
      await expect(entityButtons).toHaveCSS(property, chipValue);
    }
    /* Text variants retain chip padding without enlarging plain group links. */
    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((column) =>
        column === drillableRecords ?
          {
            ...column,
            style: { ...column.style!, buttonVariant: "text" },
          }
        : column,
      ),
    });
    await expect(entityButtons).toHaveClass(/btn-text/);
    await expect(entityButtons).toHaveCSS("padding", "4px 8px");
    await expect(groupButtons.first()).toHaveCSS("padding", "0px");
    await expect(groupButtons.first()).toHaveCSS("min-height", "auto");
    await expect(groupButtons.first()).toHaveCSS("min-width", "auto");
    await groupButtons.nth(0).click();
    await expect(popup).toContainText("Closed one");
    await expect(popup).not.toContainText("Open one");
    await page.getByTestId("Popup.close").last().click();
    await groupButtons.nth(1).click();
    await expect(popup).toContainText("Open one");
    await expect(popup).not.toContainText("Closed one");
    await page.getByTestId("Popup.close").last().click();
    await expect(alice.locator(".TimeChart canvas")).toBeVisible();
    const rawIndex = await users
      .getByRole("columnheader")
      .filter({ hasText: "Raw" })
      .evaluate((el) => [...el.parentElement!.children].indexOf(el));
    await expect(alice.getByRole("cell").nth(rawIndex)).toHaveText("12");
    await expect(alice.getByRole("cell").nth(rawIndex)).toHaveCSS(
      "text-align",
      "right",
    );

    // The drillable layout must not inject a hidden identity into GROUP BY.
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        ...rootColumns,
        {
          ...grouped,
          style: {
            type: "Conditional",
            column: "status",
            conditions: [
              {
                operator: "=",
                condition: "open",
                chipColor: "#dbeafe",
                textColor: "#1e40af",
              },
            ],
          },
          nested: {
            ...grouped.nested!,
            display: { type: "drillable-records" },
          },
        },
      ],
    });
    const groupedRecords = alice.getByTestId("LinkedColumn.OpenRecords");
    await expect(groupedRecords).toHaveCount(2);
    await expect(
      users
        .getByRole("columnheader", { name: "Grouped", exact: true })
        .locator(":scope > .flex-row"),
    ).toHaveCSS("justify-content", "normal");
    const openGroup = groupedRecords.filter({ hasText: "open" });
    await expect(openGroup).toHaveText("2open");
    await expect(openGroup).toHaveCSS("background-color", "rgb(219, 234, 254)");
    await expect(openGroup.locator("button")).toHaveCount(0);
    await openGroup.click();
    await expect(popupHeading).toHaveText("Grouped: Tasks");
    await expect(popup).toContainText("Open one");
    await expect(popup).toContainText("Open two");
    await expect(popup).not.toContainText("Closed one");
    await page.getByTestId("Popup.close").last().click();

    // Disabling drill-down must leave currency formatting and styling intact.
    const plainMoney = {
      ...money,
      nested: {
        ...money.nested!,
        columns: money.nested!.columns.map((c) => ({
          ...c,
          display: undefined,
        })),
      },
    };
    columns = [
      ...rootColumns,
      plainMoney,
      drillableRecords,
      grouped,
      raw,
      chart,
    ];
    await state.db.windows!.update(usersWindowFilter, { columns });
    await expect(costButton).toHaveCount(0);
    await expect(alice.getByText("£3.00", { exact: true })).toBeVisible();
    // Drillable records open their row independently of value drill-down.
    await expect(entityButtons).toHaveCount(1);
    await entityButtons.click();
    const entityCards = popup.locator(".SmartCard");
    await expect(entityCards).toHaveCount(1);
    await expect(entityCards).toContainText("Open one");
    await expect(popup.locator(".SmartCardListControls")).toHaveCount(0);
    await page.getByTestId("Popup.close").last().click();

    // Scalar values can drill down; interactive formats retain their own link.
    const recordValues: ColumnConfig = {
      ...raw,
      nested: {
        ...raw.nested!,
        sort: { key: "title", asc: true },
        columns: raw.nested!.columns.map((c) => ({
          ...c,
          show: c.name === "title",
          display: "drillable-records",
        })),
      },
    };
    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((c) => (c.name === "Raw" ? recordValues : c)),
    });
    const rawCell = alice.getByRole("cell").nth(rawIndex);
    const valueButtons = rawCell.getByTestId("LinkedColumn.OpenRecord");
    await expect(valueButtons).toHaveText(["Open one", "Open two"]);
    await users
      .getByRole("columnheader")
      .filter({ hasText: "Raw" })
      .click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    const drillDownToggle = page.getByLabel("Drill down to records", {
      exact: true,
    });
    await expect(drillDownToggle).toBeChecked();
    await drillDownToggle.uncheck();
    await expect(valueButtons).toHaveCount(0);
    await drillDownToggle.check();
    await expect(valueButtons).toHaveText(["Open one", "Open two"]);
    await page.getByTestId("Popup.close").last().click();
    await valueButtons.nth(1).click();
    await expect(popup).toContainText("Open two");
    await expect(popup).not.toContainText("Open one");
    await expect(popup).not.toContainText("Closed one");
    await expect(popup).not.toContainText("Bob closed");
    await expect(popup.locator(".SmartCard")).toHaveCount(1);
    await expect(popup.locator(".SmartCardListControls")).toHaveCount(0);
    await page.getByTestId("Popup.close").last().click();
    await state.db.windows!.update(usersWindowFilter, {
      columns: columns.map((c) =>
        c.name === "Raw" ?
          {
            ...recordValues,
            nested: {
              ...recordValues.nested!,
              columns: recordValues.nested!.columns.map((child) => ({
                ...child,
                format: { type: "URL" },
              })),
            },
          }
        : c,
      ),
    });
    await expect(rawCell.getByRole("link")).toHaveText([
      "Open one",
      "Open two",
    ]);
    await expect(rawCell.locator("button")).toHaveCount(0);

    // Incompatible formats explain why drill-down is unavailable in both editors.
    const formatDisabledInfo =
      "Drill-down is unavailable with the URL format. Choose a plain-value format such as None.";
    const rawHeader = users
      .getByRole("columnheader")
      .filter({ hasText: "Raw" });
    await rawHeader.click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    const disabledToggle = page
      .getByRole("switch")
      .filter({ hasText: "Drill down to records" });
    await expect(disabledToggle.getByRole("checkbox")).toBeDisabled();
    await expect(disabledToggle).toHaveAttribute("title", formatDisabledInfo);
    await page.getByTestId("Popup.close").last().click();
    await rawHeader.click({ button: "right" });
    await page.getByText("Edit Linked Columns", { exact: true }).click();
    await page.getByTestId("LinkedColumn.ColumnList.toggle").click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="title"]')
      .getByTestId("W_TableMenu_ColumnList.options")
      .click();
    await page.getByTestId("W_TableMenu_ColumnList.format").click();
    await expect(
      page.getByText(formatDisabledInfo, { exact: true }),
    ).toBeVisible();
    await page.getByText("URL", { exact: true }).click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="NONE"]')
      .click();
    await expect(
      page.getByText(formatDisabledInfo, { exact: true }),
    ).toHaveCount(0);
    while (await page.getByTestId("Popup.content").count()) {
      const popupCount = await page.getByTestId("Popup.content").count();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("Popup.content")).toHaveCount(
        popupCount - 1,
      );
    }

    // UI edits persist a child's label, drill-down and button style independently.
    await users
      .getByRole("columnheader")
      .filter({ hasText: "Outstanding cost" })
      .click({ button: "right" });
    await page.getByText("Style", { exact: true }).click();
    await page.getByLabel("Label", { exact: true }).fill("Open balance");
    await page.getByLabel("Drill down to records", { exact: true }).check();
    await expect(costButton).toBeVisible();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return window!
          .columns!.find((c) => c.name === "Money")!
          .nested!.columns.find((c) => c.name === "Open")!.label;
      })
      .toBe("Open balance");
    await page.getByTestId("Popup.close").last().click();
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalColumns,
      filter: [],
    });
    state.disconnect();
  }
});

test("database migration preserves legacy nested display settings and drilldowns", async ({
  page,
}) => {
  const originalColumns = configuredColumns;
  const legacyColumns = originalColumns.map((column) =>
    !column.nested ? column : (
      {
        ...column,
        display: undefined,
        nested: {
          ...column.nested,
          display: undefined,
          displayMode: column.name === "Task status" ? "no-headers" : "record",
          columns: column.nested.columns.map((child) => ({
            ...child,
            display: undefined,
          })),
        },
      }
    ),
  );
  const state = await deployment.connectStateAs("admin");
  try {
    const stateConnection = await state.db.connections!.findOne({
      is_state_db: true,
    });
    const { onMigrate } = getTableConfigMigrations(stateConnection!);
    const query = (sql: string, params?: unknown[]) =>
      state.sql!(sql, params, { returnType: "rows" });
    const migrationDatabase = {
      any: query,
      none: query,
      oneOrNone: async (sql: string, params?: unknown[]) => {
        const [row] = await query(sql, params);
        return row ?? null;
      },
    };
    // Older saved configurations can omit columns or computed function metadata.
    const computedColumns = [
      { name: "Missing", show: true, computedConfig: {} },
      { name: "Null", show: true, computedConfig: { funcDef: null } },
      {
        name: "Non-aggregate",
        show: true,
        computedConfig: { funcDef: { isAggregate: false } },
      },
      {
        name: "Aggregate",
        show: true,
        computedConfig: { funcDef: { isAggregate: true } },
      },
      {
        name: "Explicit",
        show: true,
        computedConfig: {},
        display: "drillable-records",
      },
    ];
    const legacyNestedColumns = [undefined, null, [], computedColumns].flatMap(
      (columns) =>
        [undefined, "record"].map((displayMode) => ({
          name: "Tasks",
          nested: { path: [{ table: "tasks" }], columns, displayMode },
        })),
    );
    await query(
      `UPDATE windows SET columns = $1::jsonb WHERE table_name = 'users'`,
      [JSON.stringify(legacyNestedColumns)],
    );
    await onMigrate({
      oldVersion: 6,
      db: migrationDatabase,
    } as unknown as Parameters<typeof onMigrate>[0]);
    const migratedWindow = await state.db.windows!.findOne(usersWindowFilter);
    expect(migratedWindow!.columns).toEqual(
      legacyNestedColumns.map((column) => ({
        name: column.name,
        nested: {
          path: column.nested.path,
          columns:
            column.nested.columns?.length ?
              [
                ...computedColumns.slice(0, 3),
                { ...computedColumns[3], display: "drillable-records" },
                computedColumns[4],
              ]
            : [],
          display: { type: "values", labels: "above" },
        },
      })),
    );
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalColumns,
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.endpoint);
    await page
      .locator(`[data-key=${JSON.stringify(config.id)}]`)
      .getByTestId("Connection.openConnection")
      .click({ timeout: 30_000 });
    const alice = page
      .locator('[data-table-name="users"]')
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    await expect(alice).toBeVisible();
    await state.db.windows!.update(usersWindowFilter, {
      columns: legacyColumns,
    });
    await onMigrate({
      oldVersion: 6,
      db: migrationDatabase,
    } as unknown as Parameters<typeof onMigrate>[0]);
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne(usersWindowFilter);
        return window!
          .columns!.filter((c) => c.nested)
          .map((c) => ({
            display: c.nested!.display,
            hasLegacy: "displayMode" in c.nested! || "chart" in c.nested!,
          }));
      })
      .toEqual([
        { display: { type: "values", labels: "none" }, hasLegacy: false },
        { display: { type: "drillable-records" }, hasLegacy: false },
        { display: { type: "drillable-records" }, hasLegacy: false },
      ]);
    await page.reload();
    await expect(alice.getByTestId("LinkedColumn.OpenRecords")).toHaveText([
      "2",
      "1",
    ]);
    await expect(alice.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(4);
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalColumns,
    });
    state.disconnect();
  }
});

test("dashboard declarations compile without external dependencies and document the complete column palette", () => {
  const standaloneTypesPath = test.info().outputPath("DashboardTypes.ts");
  const dashboardTypes = readFileSync(
    `${__dirname}/../../../server/dist/common/DashboardTypes.d.ts`,
    "utf8",
  );
  const colorNotes = dashboardTypes
    .split("Column style colors:")[1]
    ?.split("*/")[0];
  expect(colorNotes).toBeDefined();
  const documentedColors = [
    ...new Set(colorNotes?.match(/var\(--[\w-]+\)/g)),
  ].sort();
  expect(documentedColors).toEqual(
    [...new Set(COLUMN_COLOR_DESCRIPTION.match(/var\(--[\w-]+\)/g))].sort(),
  );
  expect(documentedColors).toEqual(
    expect.arrayContaining(COLUMN_COLOR_PALETTE),
  );
  writeFileSync(standaloneTypesPath, dashboardTypes);
  const standaloneTypes = ts.createProgram([standaloneTypesPath], {
    noEmit: true,
    strict: true,
    types: [],
  });
  expect(
    ts
      .getPreEmitDiagnostics(standaloneTypes)
      .map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      ),
  ).toEqual([]);
});

test("LLM-generated nested columns preserve presentation, drill-down and styles", async ({
  page,
}) => {
  const toolName = getProstglesMCPFullToolName(
    "prostgles-ui",
    "create_dashboards",
  );
  const toolUseId = "nested-styling-dashboard";
  const workspace: WorkspaceInsertModel = {
    name: "Generated nested styles",
    layout: {
      id: "root",
      type: "row",
      size: 1,
      items: [
        {
          id: "generated-users",
          type: "item",
          size: 1,
          viewType: "table",
          tableName: "users",
        },
      ],
    },
    windows: [
      {
        id: "generated-users",
        type: "table",
        table_name: "users",
        columns: [
          { name: "name", width: 120 },
          {
            name: "Task statistics",
            width: 250,
            nested: {
              path: [{ table: "tasks", on: [{ id: "user_id" }] }],
              joinType: "left",
              limit: 1,
              display: { type: "values", labels: "inline" },
              columns: [
                {
                  name: "Total",
                  width: 100,
                  display: "drillable-records",
                  computedConfig: { aggregation: "countAll" },
                  styling: {
                    type: "Barchart",
                    barColor: "#123456",
                    textColor: "#555555",
                  },
                  format: {
                    type: "Currency",
                    params: { mode: "Fixed", currencyCode: "GBP" },
                  },
                },
                {
                  name: "Latest",
                  label: "Latest task",
                  width: 100,
                  display: "drillable-records",
                  computedConfig: { aggregation: "max", column: "id" },
                  styling: {
                    type: "conditional",
                    buttonVariant: "outline",
                    conditions: [
                      { operator: ">", value: "2", chipColor: "green" },
                    ],
                  },
                },
                {
                  name: "Earliest",
                  width: 100,
                  display: undefined,
                  computedConfig: { aggregation: "min", column: "id" },
                  styling: {
                    type: "Scale",
                    minColor: "#123456",
                    maxColor: "#654321",
                    buttonVariant: "faded",
                  },
                },
              ],
            },
          },
          {
            name: "Manager",
            width: 250,
            styling: {
              type: "conditional",
              column: "name",
              conditions: [{ operator: "=", value: "Bob", chipColor: "green" }],
              buttonVariant: "filled",
            },
            nested: {
              path: [{ table: "users", on: [{ manager_id: "id" }] }],
              joinType: "left",
              limit: 1,
              fallbackColumn: "manager_id",
              display: { type: "drillable-records" },
              columns: [{ name: "name", width: 100 }],
            },
          },
        ],
      },
    ],
  };
  const state = await deployment.connectStateAs("admin");
  const connection = await state.db.connections!.findOne({
    db_name: deployment.projectDatabaseName,
  });
  const model = await state.db.llm_models!.findOne({ provider_id: "Ollama" });
  const prompt = await state.db.llm_prompts!.findOne({});
  // Seed directly: credential insertion through the API validates against the provider.
  const [credential] = await state.sql!(
    `INSERT INTO llm_credentials (provider_id, api_key, user_id)
     SELECT 'Ollama', 'unused-test-key', id FROM users WHERE username = 'admin' RETURNING id`,
    {},
    { returnType: "rows" },
  );
  const chat = await state.db.llm_chats!.insert(
    {
      name: workspace.name,
      user_id: (await state.db.users!.findOne({ username: "admin" }))!.id,
      connection_id: connection!.id,
      model: model!.id,
      llm_prompt_id: prompt!.id,
    },
    { returning: "*" },
  );
  try {
    await state.db.llm_messages!.insert({
      chat_id: chat.id,
      llm_model_id: model!.id,
      total_tokens: 0,
      message: [
        {
          type: "tool_use",
          id: toolUseId,
          name: toolName,
          input: { prostglesWorkspaces: [workspace] },
        },
      ],
    });
    await state.db.llm_messages!.insert({
      chat_id: chat.id,
      total_tokens: 0,
      message: [
        {
          type: "tool_result",
          tool_use_id: toolUseId,
          tool_name: toolName,
          content: "Validated",
        },
      ],
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.dashboardUrl);
    await page.getByTestId("AskLLM").click();
    await page
      .getByTestId("AskLLMChat.LoadSuggestedDashboards")
      .click({ timeout: 30_000 });
    const users = page.locator('[data-table-name="users"]');
    const alice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    const bob = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Bob", hasNotText: "Alice" });
    await expect(alice.locator(".ProgressBar")).toHaveText("£3.00");
    await expect(bob.locator(".ProgressBar")).toHaveText("£2.00");
    await expect(users.getByRole("columnheader")).toHaveCount(4);
    const managerCell = alice.getByRole("cell").last();
    await expect(alice.getByTestId("LinkedColumn.OpenRecords")).toHaveCount(2);
    await expect(
      managerCell.getByTestId("LinkedColumn.OpenRecord"),
    ).toHaveCount(1);
    const generatedWorkspace = await state.db.workspaces!.findOne({
      name: workspace.name,
    });
    const generatedWindow = await state.db.windows!.findOne({
      table_name: "users",
      workspace_id: generatedWorkspace!.id,
    });
    expect(
      generatedWindow!.columns?.find((column) => column.name === "Manager")
        ?.nested?.fallbackColumn,
    ).toBe("manager_id");
    expect(
      generatedWindow!.columns
        ?.find((c) => c.name === "Task statistics")
        ?.nested?.columns.find((c) => c.name === "Earliest"),
    ).toMatchObject({
      style: {
        type: "Scale",
        minColor: "#123456",
        maxColor: "#654321",
        buttonVariant: "faded",
      },
    });
    const latestLabel = alice.getByText("Latest task", { exact: true });
    await expect(latestLabel.locator("..")).toHaveClass(/flex-row gap-p25/);
    await expect(
      alice
        .getByTestId("LinkedColumn.OpenRecords")
        .filter({ hasText: "3", hasNotText: "£" }),
    ).toHaveClass(/outline/);
    const manager = managerCell
      .getByTestId("LinkedColumn.OpenRecord")
      .filter({ hasText: "Bob" });
    await expect(manager).toContainText("Bob");
    await expect(manager).toHaveClass(/filled/);
    await expect(manager).toHaveCSS("color", "rgb(0, 146, 100)");
    await manager.click();
    const managerCards = page
      .getByTestId("SmartCardList")
      .locator(".SmartCard");
    await expect(managerCards).toHaveCount(1);
    await expect(managerCards).toContainText("bob@example.com");
    await page.getByTestId("Popup.close").last().click();
    await expect(alice.locator(".CellBarchartFill")).toHaveCSS(
      "background-color",
      "rgb(18, 52, 86)",
    );
    await expect(
      alice
        .getByTestId("LinkedColumn.OpenRecords")
        .filter({ hasText: "3", hasNotText: "£" }),
    ).toHaveCSS("color", "rgb(0, 146, 100)");
    await alice
      .getByTestId("LinkedColumn.OpenRecords")
      .filter({ hasText: "£3.00" })
      .click();
    const popup = page.getByTestId("Popup.content").last();
    await expect(popup).toContainText("Open one");
    await expect(popup).toContainText("Closed one");
    await expect(popup).not.toContainText("Bob closed");
  } finally {
    await page.goto("about:blank");
    await state.db.windows!.delete({
      $existsJoined: { workspaces: { name: workspace.name } },
    });
    await state.db.workspaces!.delete({ name: workspace.name });
    await state.db.llm_chats!.delete({ id: chat.id });
    await state.db.llm_credentials!.delete({ id: credential!.id });
    state.disconnect();
  }
});

test("jobs batch mapped target references and open the linked record from the list and action popup", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const original = await state.db.windows!.findOne(usersWindowFilter);
  assert.ok(original);
  const targets: { id: number }[] = await project.db.job_targets!.insertMany!(
    [
      { title: "First target", label: null, blocked: false },
      { title: "Second target", label: "", blocked: false },
    ],
    { returning: { id: 1 } },
  );
  try {
    for (const { id } of targets) {
      await project.methods!.startTargetJob!({ row: { id } });
    }
    await state.db.windows!.update(
      { id: original.id },
      { table_name: "action_jobs", columns: null },
    );
    const targetRequests = trackTableRequests(page, "job_targets");
    const jobRequests = trackTableRequests(page, "action_jobs");
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${original.workspace_id}`,
    );
    const references = page
      .getByTestId("TableBody")
      .getByTestId("LinkedColumn.OpenRecord");
    await expect(references.filter({ hasText: "Second target" })).toBeVisible();
    const first = references.filter({ hasText: "Mapped target" });
    await expect(first).toBeVisible();
    expect(targetRequests.map(({ param1 }) => param1?.$or)).toContainEqual(
      expect.arrayContaining(targets.map(({ id }) => ({ id: { $eq: id } }))),
    );
    expect(jobRequests.map(({ param2 }) => param2?.select)).toContainEqual(
      expect.objectContaining({
        Actions: { $jsonb_build_object: ["id", "status"] },
      }),
    );
    await expect(
      page.locator('[role="columnheader"][data-key="Actions"]'),
    ).toHaveCSS("width", "200px");
    const progress = page
      .getByRole("row")
      .filter({ hasText: "Mapped target" })
      .getByRole("progressbar", { name: "Job progress" });
    await expect(progress).toHaveText("2 / 2");
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "Mapped target" })
        .getByRole("button", { name: "Rerun", exact: true }),
    ).toBeVisible();
    await expect(progress.locator(".CellBarchartFill")).toHaveAttribute(
      "style",
      /width: 100%;/,
    );
    /* The jobs table lets users place each published operation independently. */
    await page.getByTestId("AddColumnMenu").click();
    await page.getByText("Add action column", { exact: true }).click();
    const picker = page.getByTestId("ActionFormat.function");
    await picker.click();
    const choices = picker.getByTestId("SearchList.List");
    await expect(choices).toContainText("rerunTargetJob (jobId)");
    await choices.getByText("startTargetJob (jobId)", { exact: true }).click();
    const mustConfirm = page.getByLabel("Require confirmation", {
      exact: true,
    });
    await expect(mustConfirm).toBeEnabled();
    await expect(mustConfirm).not.toBeChecked();
    await expect(page.getByLabel("Run without a popup")).toHaveCount(0);
    await picker.click();
    await choices.getByText("cancelTargetJob (jobId)", { exact: true }).click();
    await expect(mustConfirm).toBeChecked();
    await page.getByText("Require confirmation", { exact: true }).click();
    await expect(mustConfirm).not.toBeChecked();
    await page.getByTestId("Popup.close").last().click();
    await first.click();
    const card = page.getByTestId("SmartCardList").locator(".SmartCard");
    await expect(card).toContainText("First target");
    await card
      .getByRole("button", { name: "Start target", exact: true })
      .first()
      .click();
    const header = page.getByTestId("ActionPopup").locator(".SmartCardHeader");
    const reference = header.getByTestId("LinkedColumn.OpenRecord");
    await expect(reference).toHaveText("Mapped target");
    await reference.click();
    await expect(card).toHaveCount(2);
    await expect(card.last()).toContainText("First target");
  } finally {
    await page.goto("about:blank");
    await state.db.windows!.update(
      { id: original.id },
      { table_name: original.table_name, columns: original.columns },
    );
    await project.db.job_targets!.delete!({
      id: { $in: targets.map(({ id }) => id) },
    });
    project.disconnect();
    state.disconnect();
  }
});

test("job cards control manual runs and only the current run of each target row", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const reader = await deployment.connectProjectAs(jobReader);
  const member = await deployment.connectProjectAs("member");
  const original = await state.db.windows!.findOne(usersWindowFilter);
  assert.ok(original);
  const { id } = await project.db.job_targets!.insert!(
    { title: cardTargetTitle, blocked: true },
    { returning: { id: 1 } },
  );
  try {
    expect(
      Object.keys(project.methodSchema!).filter((name) =>
        name.endsWith("_byJobId"),
      ),
    ).toEqual([]);
    await project.methods!.startTargetJob!({ row: { id } });
    await project.methods!.startRefresh!({ operation: "startOrRetry" });
    /* Both runs are readable, only the target control is published to this reader. */
    const jobs = await reader.db.action_jobs!.find!(
      { status: { $in: ["running", "pending"] } },
      { select: { id: 1, job_name: 1, [ROW_ACTIONS_COLUMN]: 1 } },
    );
    const targetJob = jobs.find((job) => job.job_name === "processTarget");
    assert.ok(targetJob);
    expect(targetJob[ROW_ACTIONS_COLUMN]).toEqual(["cancelTargetJob"]);
    /* The member can read the target but cannot look up the job. */
    await expect(
      member.methods!.cancelTargetJob!({ jobId: targetJob.id }),
    ).rejects.toBeDefined();
    expect(
      jobs.find((job) => job.job_name === "queuedRefresh")?.[
        ROW_ACTIONS_COLUMN
      ],
    ).toEqual([]);
    await state.db.windows!.update(
      { id: original.id },
      {
        table_name: "action_jobs",
        columns: null,
        options: {
          ...original.options,
          viewAs: { type: "card" },
          refresh: { type: "Realtime", throttleSeconds: 0 },
        },
      },
    );
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const cards = page.getByTestId("CardView.row");
    const targets = cards.filter({ hasText: cardTargetTitle });
    const targetActions = targets.locator(".CardActions").getByRole("button");
    await expect(targetActions).toHaveText(["Cancel"]);
    await expect(
      targets.getByRole("progressbar", { name: "Job progress" }),
    ).toBeVisible();
    await expect(
      page
        .getByTestId("dashboard.menu.serverSideFunctionsList")
        .getByText("Stop refresh", { exact: true }),
    ).toHaveCount(0);
    await cards
      .locator(".CardHeader")
      .getByRole("button", { name: "Stop refresh" })
      .click();
    await expect(
      cards
        .filter({ hasText: "Refresh users" })
        .getByRole("button", { name: "Retry" }),
    ).toBeVisible();
    await targetActions.click();
    const confirmation = page.getByTestId("Btn.ClickConfirmation");
    await expect(confirmation).toContainText("Cancel");
    await confirmation.getByRole("button", { name: "Cancel" }).click();
    await expect(targetActions).toHaveText(["Cancel"]);
    await targetActions.click();
    await page.getByTestId("Btn.ClickConfirmation.Confirm").click();
    await expect(targetActions).toHaveText(["Retry"]);
    await project.db.job_targets!.update!({ id }, { blocked: false });
    await targetActions.click();
    await expect(targets).toHaveCount(2);
    await expect(targetActions).toHaveText(["Process again"]);
    await targetActions.click();
    await expect(confirmation).toContainText("Process again (Rerun target)?");
    await page.getByTestId("Btn.ClickConfirmation.Confirm").click();
    await expect(targets).toHaveCount(3);
    await expect(targetActions).toHaveText(["Process again"]);
  } finally {
    await page.goto("about:blank");
    await state.db.windows!.update(
      { id: original.id },
      {
        table_name: original.table_name,
        columns: original.columns,
        options: original.options,
      },
    );
    await project.db.job_targets!.delete!({ id });
    await project.sql!(
      "DELETE FROM action_jobs WHERE job_name = 'queuedRefresh'",
    );
    member.disconnect();
    reader.disconnect();
    project.disconnect();
    state.disconnect();
  }
});

test("table header manual job controls show live details and follow each returned run", async ({
  page,
}) => {
  const project = await deployment.connectProjectAs("admin");
  const blocker = await project.db.job_targets!.insert!(
    { blocked: true },
    { returning: { id: 1 } },
  );
  const setBlocked = (blocked: boolean) =>
    project.db.job_targets!.update!({ id: blocker.id }, { blocked });
  const expireRuns = () =>
    project.sql!(
      "DELETE FROM action_jobs WHERE job_name IN ('refreshUsers', 'queuedRefresh')",
    );
  try {
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.dashboardUrl);
    const headerButton = page.getByRole("button", {
      name: "Refresh users",
      exact: true,
    });
    await expect(headerButton).toHaveAttribute("title", "Refresh users");
    await expect(headerButton).toHaveText("");
    await expect(headerButton.locator("svg")).toBeVisible();
    await headerButton.click();
    const popup = page.getByTestId("ActionPopup");
    const details = popup.getByRole("region", { name: "Job details" });
    const status = details.getByRole("status");
    const card = popup.locator(".DetailedCardPopup .SmartCard");
    const runPicker = card.getByLabel("Job run");
    const footer = popup.locator(".SmartCardFooter");
    const start = footer.getByRole("button", { name: "Start", exact: true });
    await expect(details).toContainText("Job has not started");
    await expect(details.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(0);
    await expect(runPicker).toHaveCount(0);
    await expect(popup.getByText("operation", { exact: true })).toHaveCount(0);
    await expect(popup.getByText("params", { exact: true })).toHaveCount(0);
    await start.click();
    await expect(details).toContainText("Refreshing users");
    await footer.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(status).toHaveAccessibleName("cancelled");
    const cancelledRun = await project.db.action_jobs!.findOne!({
      job_name: "refreshUsers",
      status: "cancelled",
    });
    await setBlocked(false);
    await footer.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(status).toHaveAccessibleName("succeeded");
    await footer.getByRole("button", { name: "Rerun", exact: true }).click();
    await expect
      .poll(() => project.db.action_jobs!.count!({ job_name: "refreshUsers" }))
      .toBe(3);
    await popup.getByTestId("Popup.close").click();
    await headerButton.click();
    await expect(status).toHaveAccessibleName("succeeded");
    await expect(
      footer.getByRole("button", { name: "Rerun", exact: true }),
    ).toBeEnabled();
    await expect(runPicker).toHaveText("Latest run");
    await expect(popup.getByTestId("Popup.header")).toHaveCount(0);
    const heading = card.getByRole("heading", { name: "Refresh users" });
    const titleBox = await heading.boundingBox();
    const pickerBox = await runPicker.boundingBox();
    assert.ok(titleBox && pickerBox);
    expect(pickerBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
    expect(pickerBox.y).toBeLessThan(titleBox.y + titleBox.height);
    await popup.screenshot({
      path: test.info().outputPath("popup-success.png"),
    });
    await expect(status.locator("strong")).toHaveText(refreshSummary.title);
    await expect(status.locator(".text-1")).toHaveText(
      refreshSummary.description,
    );
    await runPicker.click();
    await page.getByRole("option", { name: "New run" }).click();
    await expect(details).toContainText("Job has not started");
    await start.click();
    await expect(status).toHaveAccessibleName("succeeded");
    await expect
      .poll(() =>
        project.db.action_jobs!.count!({
          job_name: "refreshUsers",
          reason: "trigger",
        }),
      )
      .toBe(2);
    await runPicker.click();
    const cancelledRunOption = page
      .getByRole("option")
      .filter({ hasText: "cancelled" });
    await expect(cancelledRunOption).not.toContainText(cancelledRun!.id);
    await cancelledRunOption.click();
    await expect(status).toHaveAccessibleName("cancelled");
    await page.setViewportSize({ width: 360, height: 640 });
    await expect(runPicker).toBeInViewport({ ratio: 1 });
    await expect(heading).toBeInViewport({ ratio: 1 });
    await expect(card.getByTestId("Popup.close")).toBeInViewport({ ratio: 1 });
    await popup.screenshot({ path: test.info().outputPath("popup-past.png") });
    await expect(
      footer.getByRole("button", { name: "Retry", exact: true }),
    ).toBeEnabled();
    await runPicker.click();
    await page.getByRole("option", { name: /Latest run/ }).click();
    await expect(status).toHaveAccessibleName("succeeded");

    /* Historical runs in the same second must remain distinguishable. */
    await project.sql!(
      "UPDATE action_jobs SET created_at = now() WHERE job_name = 'refreshUsers'",
    );
    await runPicker.click();
    const pastRuns = page.getByRole("option", { name: /^#/ });
    await expect(pastRuns).toHaveCount(3);
    expect(new Set(await pastRuns.allTextContents()).size).toBe(3);
    await pastRuns.first().click();

    /* Keep the picker open when retention expires the entire history. */
    await runPicker.click();
    await expect(pastRuns).toHaveCount(3);
    await expireRuns();
    await expect(details).toContainText("Job details unavailable");
    await expect(start).toBeDisabled();
    await page.getByRole("option", { name: "New run" }).click();
    await expect(start).toBeEnabled();
    await popup.getByTestId("Popup.close").click();

    await test.step("A regular function shows JSON for a null job ID and follows a started job without resubmitting", async () => {
      await page.getByRole("button", { name: "Queue refresh" }).click();
      const run = popup.getByRole("button", { name: "Run", exact: true });
      await run.click();
      await expect(popup.getByLabel("Action result")).toContainText(
        '"skipped": true',
      );
      /* Keep a different run first in the picker when the function returns. */
      await project.methods!.startRefresh!({ operation: "startOrRetry" });
      await expect
        .poll(() =>
          project.db.action_jobs!.count!({
            job_name: "queuedRefresh",
            status: "succeeded",
          }),
        )
        .toBe(1);
      await project.sql!(
        "UPDATE action_jobs SET created_at = now() + interval '1 day' WHERE job_name = 'queuedRefresh'",
      );
      await setBlocked(true);
      await run.click();
      await expect(heading).toBeVisible();
      await expect(runPicker).toBeVisible();
      await expect(runPicker).not.toHaveText("Latest run");
      await expect(details).toContainText("Refreshing users");
      await expect(run).toHaveCount(0);
      await footer.getByRole("button", { name: "Stop refresh" }).click();
      await expect(status).toHaveAccessibleName("cancelled");
      await footer.getByRole("button", { name: "Retry", exact: true }).click();
      await expect(status).toHaveAccessibleName("running");
      await setBlocked(false);
      await expect(status).toHaveAccessibleName("succeeded");
      await expect(status).toContainText(refreshSummary.title);
      await runPicker.click();
      await cancelledRunOption.click();
      await expect(status).toHaveAccessibleName("cancelled");
      await runPicker.click();
      await page.getByRole("option", { name: /Latest run/ }).click();
      await expect(status).toHaveAccessibleName("succeeded");
      await setBlocked(true);
      await footer.getByRole("button", { name: "Rerun", exact: true }).click();
      await expect(status).toHaveAccessibleName("running");
      await setBlocked(false);
      await expect(status).toHaveAccessibleName("succeeded");
      await expireRuns();
      await expect(popup.getByLabel("Action result")).toContainText('"jobId"');
      await expect(run).toHaveCount(0);
      await popup.getByTestId("Popup.close").click();
    });

    await test.step("The function window shows the related table alongside the job", async () => {
      await page.setViewportSize({ width: 1280, height: 800 });
      await getDashboardUtils(page).openMenuIfClosed();
      await getSearchListItem(page, { dataKey: "queueRefresh" }).click();
      const controls = page.getByTestId("W_MethodControls");
      await setBlocked(true);
      await controls.getByRole("button", { name: "Run", exact: true }).click();
      const inlineJob = controls.getByRole("region", { name: "Job details" });
      await expect(inlineJob).toContainText("Refreshing users");
      await expect(controls.getByTestId("TableBody")).toContainText("Alice");
      await expect(inlineJob).toBeVisible();
      /* Opening an action from the related table keeps the current result. */
      await controls.getByRole("button", { name: "Queue refresh" }).click();
      await popup.getByTestId("Popup.close").click();
      await expect(inlineJob).toContainText("Refreshing users");
      await setBlocked(false);
      await expect(inlineJob).toContainText(refreshSummary.title);
      await expireRuns();
      await expect(controls.locator(".monaco-editor")).toContainText("jobId");
      await page
        .locator("[data-box-id]")
        .filter({ has: controls })
        .getByTestId("dashboard.window.close")
        .click();
    });

    await test.step("Without job read access the popup shows the ID and prevents resubmission", async () => {
      await setBlocked(true);
      await page
        .context()
        .addCookies(deployment.storageStateAs("member").cookies);
      await page.goto(deployment.dashboardUrl);
      await page.getByRole("button", { name: "Queue refresh" }).click();
      const run = popup.getByRole("button", { name: "Run", exact: true });
      await run.click();
      await expect(popup.getByTestId("ErrorComponent")).toContainText(
        "Job details unavailable",
      );
      const queued = await project.db.action_jobs!.findOne!({
        job_name: "queuedRefresh",
      });
      assert.ok(queued);
      await expect(popup.getByLabel("Action result")).toContainText(queued.id);
      await expect(run).toHaveCount(0);
      await setBlocked(false);
    });
  } finally {
    await project.db.job_targets!.delete!({ id: blocker.id });
    project.disconnect();
  }
});

test("members without job read access can start an unlinked row only once", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const original = await state.db.windows!.findOne(usersWindowFilter);
  assert.ok(original);
  const { id } = await project.db.job_targets!.insert!(
    { title: "Restricted target", blocked: false },
    { returning: { id: 1 } },
  );
  try {
    await state.db.windows!.update(
      { id: original.id },
      {
        table_name: "job_targets",
        columns: [
          { name: "title", show: true },
          { name: "job_id", show: true },
        ],
      },
    );
    await page
      .context()
      .addCookies(deployment.storageStateAs("member").cookies);
    await page.goto(deployment.dashboardUrl);
    const row = page.getByRole("row").filter({ hasText: "Restricted target" });
    await row.getByRole("button", { name: "Start target" }).click();
    const popup = page.getByTestId("ActionPopup");
    const start = popup.getByRole("button", { name: "Start", exact: true });
    await start.click();
    await expect(popup).toContainText("Job details unavailable");
    await expect(start).toHaveCount(0);
    await expect(
      popup.getByRole("button", { name: /^(Retry|Cancel|Rerun)$/ }),
    ).toHaveCount(0);
  } finally {
    await page.goto("about:blank");
    await state.db.windows!.update(
      { id: original.id },
      { table_name: original.table_name, columns: original.columns },
    );
    await project.db.job_targets!.delete!({ id });
    project.disconnect();
    state.disconnect();
  }
});

test("a returned row job follows retries and never offers controls for a replaced run", async ({
  page,
}) => {
  const project = await deployment.connectProjectAs("admin");
  const { id } = await project.db.job_targets!.insert!(
    { title: "Returned job", blocked: true },
    { returning: { id: 1 } },
  );
  try {
    await project.methods!.startTargetJob!({ row: { id } });
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    await page.getByRole("button", { name: "Show target run" }).click();
    const popup = page.getByTestId("ActionPopup");
    const button = (name: string) =>
      popup.getByRole("button", { name, exact: true });
    await button("Run").click();
    const status = popup.getByRole("status");
    await expect(
      popup.getByRole("heading", { name: "Process target" }),
    ).toBeVisible();
    await expect(popup).toContainText(targetJobDescription);
    await expect(status).toHaveAccessibleName("running");
    /* The users header must ignore jobs targeting job_targets. */
    await expect(
      page.getByTestId("Window.W_QuickMenu").getByRole("button", {
        name: "Running jobs",
      }),
    ).toHaveCount(0);
    await button("Cancel").click();
    await expect(status).toHaveAccessibleName("cancelled");
    await button("Retry").click();
    await expect(status).toHaveAccessibleName("running");
    await project.db.job_targets!.update!({ id }, { blocked: false });
    await expect(status).toHaveAccessibleName("succeeded");
    await expect(button("Rerun")).toBeEnabled();
    await project.methods!.rerunTargetJob!({ row: { id } });
    await expect(popup.getByTestId("ErrorComponent")).toContainText(
      "no longer points to this job",
    );
    await expect(button("Rerun")).toHaveCount(0);
  } finally {
    await project.db.job_targets!.delete!({ id });
    project.disconnect();
  }
});

const getEditableTargetControl = (action: FunctionOptions["action"]) => `
    module.exports.jobs.definitions.processTarget.params = {
      size: { jsonbSchema: { type: "number" }, default: 10 },
    };
    module.exports.functions.shared.functions.startTargetJob =
      defineJobControl({
        jobName: "processTarget",
        allowParamOverrides: true,
        display: { action: ${JSON.stringify(action)} },
        operation: ["cancel", "rerun", "startOrRetry"],
      });
    delete module.exports.functions.shared.functions.rerunTargetJob;
    delete module.exports.functions.shared.functions.cancelTargetJob;
`;

test("unconfigured job columns show status and group job controls before other actions", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  let project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const jobAction = {
    ...startTargetAction,
    defaultValue: {
      ...startTargetAction.defaultValue,
      color: "danger",
      variant: "outline",
      disabledInfo: "Approval required",
    },
    conditions: [
      {
        filter: { $and: [{ fieldName: "job_id", type: "null" }] },
        value: { text: "Process now" },
      },
      {
        filter: { $and: [{ fieldName: "blocked", type: "=", value: true }] },
        value: { text: "Queue target", variant: "faded", color: "indigo" },
      },
    ],
  } satisfies FunctionOptions["action"];
  const jobCard = {
    headerColumn: jobTitleColumn,
    subHeaderColumns: [jobQueuedAgoColumn.name],
    summaryFields: ["status", "progress_message", "warnings"],
    layoutSections: [
      { header: "Run times", items: ["started_at", "created_at"] },
    ],
    excludeFromAdditional: [jobSummaryColumn.name],
  } satisfies TableOptions["card"];
  const unconfiguredSource =
    originalSource +
    getEditableTargetControl(jobAction) +
    `
    delete module.exports.connection.table_options.job_targets;
    module.exports.connection.table_options.action_jobs = {
      card: ${JSON.stringify(jobCard)}
    };
    module.exports.tableConfig.job_targets.columns.review_action = ${JSON.stringify(
      createActionColumn("inspectTarget", { text: "Inspect target" }),
    )};
    module.exports.functions.admins.functions.inspectTarget = {
      inputSchema: { row: { type: "RowLookup", table: "job_targets" } },
      run: async ({ row }) => ({ received: row }),
    };
    module.exports.functions.admins.functions.describeTarget = {
      inputSchema: { row: { type: "RowLookup", table: "job_targets" } },
      run: async ({ row }) => row.id,
    };
  `;
  const target = await project.db.job_targets!.insert!(
    {
      blocked: false,
      action: {
        ...config.tableConfig.job_targets.columns.action.jsonbSchema
          .defaultValue,
        icon: "Play",
      },
    },
    { returning: "*" },
  );
  const openDashboard = () =>
    page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
  try {
    writeFileSync(sourcePath, unconfiguredSource);
    project = (await deployment.syncSchema()).project;
    /* Workflows for another action on this row must stay out of the job popup. */
    const connection = await state.db.connections!.findOne({
      db_name: deployment.projectDatabaseName,
    });
    const admin = await state.db.users!.findOne({ username: "admin" });
    const unrelatedWorkflow = await state.db.agentic_workflows!.insert(
      {
        connection_id: connection!.id,
        user_id: admin!.id,
        name: "Other target workflow",
        definition: "async () => {}",
        definition_data: { containerConfiguration: { timeout: 60_000 } },
      },
      { returning: { id: 1 } },
    );
    await state.db.agentic_workflow_runs!.insert({
      workflow_id: unrelatedWorkflow.id,
      user_id: admin!.id,
      invocation_id: "another-action",
      related_records: [{ tableName: "job_targets", row: { id: target.id } }],
      user_input_value: {},
      state: { status: "completed" },
      log: [],
    });
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { table_name: "job_targets", columns: null },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await openDashboard();
    const table = page.locator(`[data-box-id="${originalWindow!.id}"]`);
    const row = table.getByTestId("TableBody").getByRole("row");
    const actions = row.getByRole("group", { name: "Actions", exact: true });
    const actionButtons = actions.getByRole("button").filter({ hasText: /\S/ });
    await expect(actionButtons).toHaveText([
      "Start target",
      "Inspect target",
      "describeTarget",
    ]);
    const jobButtonIcon = actions
      .getByRole("button", { name: "Start target", exact: true })
      .locator("svg path");
    await expect(jobButtonIcon).toBeVisible();
    const configuredIconPath = (await jobButtonIcon.getAttribute("d"))!;
    for (const name of ["action", "review_action", "job_id"]) {
      await expect(
        table.locator(`[role="columnheader"][data-key="${name}"]`),
      ).toHaveCount(0);
    }
    await expect(
      table.locator('[role="columnheader"][data-key="Actions"]'),
    ).toHaveText("Actions");
    await actions
      .getByRole("button", { name: "Start target", exact: true })
      .click();
    const popup = page.getByTestId("ActionPopup");
    /* Combining stored job controls must preserve their instructions. */
    await expect(
      popup.getByText("Job instructions", { exact: true }),
    ).toBeVisible();
    await expect(popup.getByText("Job has not started")).toHaveCount(0);
    await popup.screenshot({ path: test.info().outputPath("popup-start.png") });
    await expect(
      popup.getByRole("region", { name: "Agentic workflows", exact: true }),
    ).toHaveCount(0);
    await expect(
      popup.getByRole("region", { name: "Related agent chats", exact: true }),
    ).toHaveCount(0);
    /* The stored action clears the function's disabled reason in the popup. */
    const processNow = popup.getByRole("button", {
      name: "Process now",
      exact: true,
    });
    await expect(processNow).toHaveClass(/btn-color-danger/);
    await expect(processNow).toHaveClass(/btn-outline/);
    const setJobSize = async (size: number) => {
      const fields = popup.locator("fieldset");
      await fields.getByRole("button", { name: "Show more" }).click();
      await fields.getByRole("button", { name: "params" }).click();
      await fields.getByLabel("size").fill(String(size));
    };
    const getLinkedRun = () =>
      project.db.action_jobs!.findOne!(
        { $existsJoined: { job_targets: { id: target.id } } },
        { select: { status: 1, params: 1 } },
      );
    await setJobSize(12);
    await processNow.click();
    await expect(popup.getByText("Job request submitted")).toHaveCount(0);
    await expect(popup.getByLabel("Action result")).toHaveCount(0);
    /* The popup and the jobs table share the configured card. */
    const jobDetails = popup.getByRole("region", { name: "Job details" });
    await expect(jobDetails.getByText("Target processed")).toBeVisible();
    await expect(jobDetails.getByRole("status")).toHaveCount(0);
    const jobStatus = jobDetails.locator(".SmartCardCol").filter({
      has: page.getByText("Status", { exact: true }),
    });
    await expect(jobStatus).toContainText("succeeded");
    expect(await getLinkedRun()).toEqual({
      status: "succeeded",
      params: { size: 12 },
    });
    const moreDetails = popup.getByRole("button", { name: "More details" });
    await moreDetails.click();
    await expect(
      jobDetails.getByRole("heading", { name: "Run times" }),
    ).toBeVisible();
    await expect(popup.getByText("Started", { exact: true })).toBeVisible();
    await expect(popup.getByText("Queued", { exact: true })).toBeVisible();
    await expect(
      popup.getByText("Process target", { exact: true }),
    ).toHaveCount(0);
    await moreDetails.click();
    await expect(
      popup.getByRole("region", { name: "Agentic workflows", exact: true }),
    ).toHaveCount(0);
    await expect(
      popup.getByRole("region", { name: "Related agent chats", exact: true }),
    ).toHaveCount(0);
    /* One published control supplies explicit start, rerun, cancel and retry buttons. */
    expect(project.methodSchema!.startTargetJob!.jobControl).toMatchObject({
      operations: {
        startOrRetry: ["failed", "cancelled"],
        rerun: ["succeeded"],
        cancel: ["pending", "running"],
      },
    });
    await expect(popup.getByRole("combobox")).toHaveCount(0);
    /* Without a matching condition, the danger colour keeps the operation label. */
    await expect(
      popup.getByRole("button", { name: "Rerun", exact: true }),
    ).toBeEnabled();
    await project.db.job_targets!.update!({ id: target.id }, { blocked: true });
    const queueTarget = popup.getByRole("button", {
      name: "Queue target",
      exact: true,
    });
    await queueTarget.click();
    await expect(jobStatus).toContainText("running");
    await expect(popup.locator("fieldset")).toHaveCount(0);
    await popup.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(jobStatus).toContainText("cancelled");
    const retry = popup.getByRole("button", { name: "Retry", exact: true });
    await expect(retry).toHaveClass(/btn-color-indigo/);
    await expect(retry).toHaveClass(/btn-faded/);
    await retry.click();
    await expect(jobStatus).toContainText("running");
    await project.db.job_targets!.update!(
      { id: target.id },
      { blocked: false },
    );
    await expect(jobStatus).toContainText("succeeded");
    await popup.getByTestId("Popup.close").click();
    await expect(actionButtons).toHaveText([
      "Start target",
      "Inspect target",
      "describeTarget",
    ]);
    const jobReference = row.getByTestId("LinkedColumn.OpenRecord");
    await expect(jobReference).toHaveText("succeeded");
    /* Default card controls follow the automatic column selection. */
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { options: { ...originalWindow!.options, viewAs: { type: "card" } } },
    );
    const card = table.getByTestId("CardView.row");
    const cardActions = card.getByRole("group", {
      name: "Actions",
      exact: true,
    });
    const completedJob = card
      .locator(".CardHeader_controls")
      .getByRole("button", {
        name: "Start target",
        exact: true,
      });
    await expect(completedJob).toHaveClass(/btn-outline/);
    await expect(completedJob).toHaveClass(/btn-color-danger/);
    await expect(completedJob).toHaveText("");
    await expect(completedJob.locator("svg")).toBeVisible();
    await expect(completedJob.locator("svg path")).toHaveAttribute(
      "d",
      configuredIconPath,
    );
    /* Without a configured icon, successful jobs fall back to the check icon. */
    await project.db.job_targets!.update!(
      { id: target.id },
      {
        action:
          config.tableConfig.job_targets.columns.action.jsonbSchema
            .defaultValue,
      },
    );
    await expect(completedJob.locator("svg path")).not.toHaveAttribute(
      "d",
      configuredIconPath,
    );
    await completedJob.click();
    await expect(jobStatus).toContainText("succeeded");
    const previousRun = await project.db.job_targets!.update!(
      { id: target.id },
      { blocked: true },
      { multi: false, returning: { job_id: 1 } },
    );
    assert.ok(previousRun && typeof previousRun.job_id === "string");
    const rerun = () =>
      project.methods!.startTargetJob!({
        jobId: previousRun.job_id,
        operation: "rerun",
      });
    await rerun();
    await expect(jobStatus).toContainText("running");
    await expect(completedJob).toHaveCount(0);
    await expect(
      cardActions.getByRole("button", { name: "Start target" }),
    ).toHaveText("Start target");
    await project.db.job_targets!.update!(
      { id: target.id },
      { blocked: false },
    );
    await expect(jobStatus).toContainText("succeeded");
    /* Both runs succeeded, but only the current job ID can be rerun. */
    await expect(rerun()).rejects.toBeDefined();
    await popup.getByTestId("Popup.close").click();
    await expect(card.locator('[data-card-field="id"]')).toBeVisible();
    await expect(
      cardActions.getByRole("button").filter({ hasText: /\S/ }),
    ).toHaveText(["Inspect target", "describeTarget"]);
    const cardColumns: ColumnConfig[] = [
      { name: "id", show: true },
      { name: "blocked", show: false },
      { name: "Actions", show: true },
    ];
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: cardColumns },
    );
    await expect(card.locator('[data-card-field="blocked"]')).toHaveCount(0);
    await expect(completedJob).toBeVisible();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: cardColumns.map((column) =>
          column.name === "Actions" ? { ...column, show: false } : column,
        ),
      },
    );
    await expect(cardActions).toHaveCount(0);
    await expect(completedJob).toHaveCount(0);
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { options: originalWindow!.options },
    );

    /* Explicit selections can expose the raw ID and original stored action. */
    const linkedTarget = await project.db.job_targets!.findOne!({
      id: target.id,
    });
    const jobId = linkedTarget!.job_id as string;
    await expect(row.getByText(jobId, { exact: true })).toHaveCount(0);
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "job_id", format: { type: "NONE" } },
          { name: "action" },
        ],
      },
    );
    await expect(jobReference).toHaveCount(0);
    await expect(row.locator(".ShorterText")).toContainText(jobId.slice(0, 8));
    await expect(actionButtons).toHaveText(["Start target"]);
    await expect(
      table.locator('[role="columnheader"][data-key="Actions"]'),
    ).toHaveCount(0);
    await state.db.windows!.update({ id: originalWindow!.id }, { columns: [] });
    await expect(jobReference).toHaveText("succeeded");
    await expect(actionButtons).toHaveText([
      "Start target",
      "Inspect target",
      "describeTarget",
    ]);

    /* Custom layouts can display progress without the managed status summary. */
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "action_jobs",
        columns: null,
        options: { ...originalWindow!.options, viewAs: { type: "card" } },
      },
    );
    await expect(
      card
        .locator('[data-card-field="progress_message"]')
        .filter({ hasText: "Target processed" })
        .first(),
    ).toBeVisible();
    const currentJob = await project.db.action_jobs!.findOne!(
      { id: jobId },
      { select: { [ROW_ACTIONS_COLUMN]: 1 } },
    );
    expect(currentJob?.[ROW_ACTIONS_COLUMN]).toEqual(["startTargetJob"]);

    /* Explicit reference and stored-column formats override the defaults. */
    await page.goto("about:blank");
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "job_targets",
        columns: [],
        options: originalWindow!.options,
      },
    );
    writeFileSync(
      sourcePath,
      unconfiguredSource +
        `
        module.exports.connection.table_options.action_jobs = { referenceDisplay: { columns: [{ name: "id" }] } };
        module.exports.connection.table_options.job_targets = { columns: { review_action: { format: { type: "NONE" } } } };
        `,
    );
    project = (await deployment.syncSchema()).project;
    await openDashboard();
    await expect(jobReference).toContainText(jobId.slice(0, 8));
    await expect(
      table.locator('[role="columnheader"][data-key="review_action"]'),
    ).toBeVisible();
    await expect(actionButtons).toHaveText([
      "Start target",
      "describeTarget",
      "inspectTarget",
    ]);
    /* A jobs-table override keeps the column label and collects params before rerunning. */
    const rerunLabel = "Process with options";
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "action_jobs",
        columns: [
          {
            name: "custom_rerun",
            show: true,
            format: {
              type: "Action",
              params: {
                methodName: "startTargetJob",
                defaultValue: { text: rerunLabel, disabledInfo: "" },
              },
            },
          },
        ],
      },
    );
    await table.getByRole("button", { name: rerunLabel, exact: true }).click();
    await setJobSize(25);
    await popup.getByRole("button", { name: rerunLabel, exact: true }).click();
    await expect(popup).toBeHidden();
    await expect.poll(getLinkedRun).toEqual({
      status: "succeeded",
      params: { size: 25 },
    });
  } finally {
    await page.goto("about:blank");
    writeFileSync(sourcePath, originalSource);
    project = (await deployment.syncSchema()).project;
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        options: originalWindow!.options,
      },
    );
    await project.db.job_targets!.delete!({ id: target.id });
    await state.db.agentic_workflows!.delete({ name: "Other target workflow" });
    project.disconnect();
    state.disconnect();
  }
});

test("job action buttons retain their names across states and keep controls in the popup footer", async ({
  page,
}) => {
  let pauseUpdates = false;
  const pendingUpdates: (() => void)[] = [];
  const resumeUpdates = () => {
    pauseUpdates = false;
    pendingUpdates.splice(0).forEach((forward) => forward());
  };
  const jobJoinCounts: number[] = [];
  await page.routeWebSocket("**", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (typeof message === "string" && message.startsWith("42")) {
        const [, request] = JSON.parse(message.slice(message.indexOf("[")));
        if (request?.tableName === "job_targets" && request.param2?.select) {
          const jobJoins = Object.values(request.param2.select).filter(
            (expression: any) =>
              expression?.$leftJoin?.[0]?.table === "action_jobs",
          );
          if (jobJoins.length) jobJoinCounts.push(jobJoins.length);
        }
      }
      server.send(message);
    });
    server.onMessage((message) => {
      const forward = () => socket.send(message);
      if (pauseUpdates) pendingUpdates.push(forward);
      else forward();
    });
  });
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const target = await project.db.job_targets!.insert!(
    { cancel_blocked: true },
    { returning: "*" },
  );
  try {
    expect(
      project.tableSchema!.find(({ name }) => name === "job_targets")
        ?.uniqueColumnGroups?.[0],
    ).toEqual(["alternate_key"]);
    expect(
      project.methodSchema!.startTargetJob!.function_options,
    ).toMatchObject({
      title: "Process target",
      action: {
        defaultValue: { text: "Start target", icon: "Cog", color: "indigo" },
        job: { runningText: "Processing target" },
      },
    });
    expect(project.methodSchema!.startTargetJob!.jobControl).toMatchObject({
      jobsTableName: "action_jobs",
      sourceRow: { table: "job_targets", jobIdColumn: "job_id" },
      operations: { startOrRetry: ["failed", "cancelled"] },
    });
    expect(
      project
        .tableSchema!.find(({ name }) => name === "job_targets")
        ?.columns.find(({ name }) => name === "job_id")?.renderAs,
    ).toEqual(
      config.connection.table_options.job_targets.columns.job_id.renderAs,
    );
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: "job_targets",
        options: {
          refresh: {
            type: "Realtime",
            intervalSeconds: 10,
            throttleSeconds: 0,
          },
        },
        columns: [
          { name: "id", show: true },
          { name: "job_id", show: false },
          { name: "alternate_key", show: true, width: 540 },
          ...["startTargetJob", "cancelTargetJob", "rerunTargetJob"].map(
            (methodName) => ({
              name: methodName,
              show: true,
              format: {
                type: "Action",
                params: {
                  methodName,
                  defaultValue: {
                    text: "Start target",
                    disabledInfo: "",
                    isLoading: false,
                  },
                },
              },
            }),
          ),
          { name: "action", show: true },
          {
            name: "job_controls",
            show: true,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  { methodsForJobColumn: "job_id" },
                  { methodName: "startTargetJob" },
                ],
              },
            },
          },
          {
            name: "grouped",
            show: true,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  {
                    methodName: "startTargetJob",
                    defaultValue: {
                      text: "Start target",
                      disabledInfo: "",
                      isLoading: false,
                    },
                  },
                  { methodName: "cancelTargetJob" },
                  { methodName: "rerunTargetJob" },
                  { columnName: "action" },
                ],
              },
            },
          },
          {
            name: "unavailable",
            show: true,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  { methodName: "unpublishedStart" },
                  { methodName: "unpublishedCancel" },
                  { methodName: "unpublishedRerun" },
                ],
              },
            },
          },
          {
            name: "waiting",
            show: true,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  "startTargetJob",
                  "cancelTargetJob",
                  "rerunTargetJob",
                ].map((methodName) => ({
                  methodName,
                  defaultValue: {
                    text: "Awaiting approval",
                    disabledInfo: "Approval is required",
                  },
                })),
              },
            },
          },
        ],
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const table = page.locator(`[data-box-id="${originalWindow!.id}"]`);
    const button = (name: string) =>
      table.getByRole("button", { name, exact: true });
    const actionCell = async (name: string) => {
      const columnIndex = await table
        .locator(`[role="columnheader"][data-key="${name}"]`)
        .evaluate((header) =>
          [...header.parentElement!.children].indexOf(header),
        );
      return table
        .getByTestId("TableBody")
        .getByRole("row")
        .getByRole("cell")
        .nth(columnIndex);
    };
    const groupedActions = await actionCell("grouped");
    const expectGroupedAction = async (
      name: string,
      enabled: boolean,
      count = 1,
    ) => {
      await expect(groupedActions.getByRole("button")).toHaveCount(count);
      const control = groupedActions.getByRole("button", { name, exact: true });
      if (enabled) await expect(control).toBeEnabled();
      else await expect(control).toBeDisabled();
    };
    const expectStartButtons = async (name: string, loading = false) => {
      const buttons = button(name);
      await expect(buttons).toHaveCount(4);
      for (const control of await buttons.all()) {
        await expect(control).toBeEnabled();
        if (loading) await expect(control).toHaveAttribute("aria-busy", "true");
        else await expect(control).not.toHaveAttribute("aria-busy", "true");
      }
    };
    const jobCard = page
      .getByTestId("ActionPopup")
      .locator(".DetailedCardPopup .SmartCard");
    const popupFooter = jobCard.locator(".SmartCardFooter");
    const secondaryControls = popupFooter.getByRole("button", {
      name: /^(Cancel|Rerun)$/,
    });
    const runButton = async (name: string) => {
      await groupedActions.getByRole("button").click();
      await expect(
        page
          .getByTestId("ActionPopup")
          .locator(".SmartCardHeader")
          .getByRole("heading", { level: 4 }),
      ).toHaveText("Start target");
      /* Records without a configured title use the primary key, not another unique key. */
      await expect(
        page
          .getByTestId("ActionPopup")
          .locator(".SmartCardHeader")
          .getByTestId("LinkedColumn.OpenRecord"),
      ).toHaveText(String(target.id));
      await expect(secondaryControls).toHaveText(
        name === "Rerun" ? ["Rerun"] : [],
      );
      await popupFooter.getByRole("button", { name, exact: true }).click();
      await expect(
        page.getByRole("region", { name: "Job details", exact: true }),
      ).toBeVisible();
      await page.getByTestId("Popup.close").last().click();
    };
    const linkedJob = async () => {
      const row = await project.db.job_targets!.findOne!({ id: target.id });
      return project.db.action_jobs!.findOne!({ id: row!.job_id });
    };
    /* Job actions keep their generated function binding and require a popup. */
    await expectStartButtons("Start target");
    await expectGroupedAction("Start target", true);
    /* Explicit, stored and column-discovered controls share one job lookup. */
    expect(jobJoinCounts.length).toBeGreaterThan(0);
    expect(new Set(jobJoinCounts)).toEqual(new Set([1]));
    await expect(
      (await actionCell("job_controls")).getByRole("button"),
    ).toHaveCount(1);
    await table.getByTestId("AddColumnMenu").click();
    await page.getByText("Add action column", { exact: true }).click();
    const functionPicker = page.getByTestId("ActionFormat.function");
    await expect(functionPicker).toContainText("startTargetJob (row)");
    await expect(functionPicker).toBeDisabled();
    await expect(page.getByLabel("Run without a popup")).toHaveCount(0);
    await expect(page.getByLabel("Require confirmation")).toHaveCount(0);
    await page.getByTestId("Popup.close").last().click();
    /* Unavailable or blocked job actions collapse into one disabled button. */
    const unavailableActions = await actionCell("unavailable");
    await expect(unavailableActions.getByRole("button")).toHaveCount(1);
    await expect(
      unavailableActions.getByRole("button", {
        name: "Action unavailable",
        exact: true,
      }),
    ).toBeDisabled();
    const waitingActions = await actionCell("waiting");
    await expect(waitingActions.getByRole("button")).toHaveCount(1);
    await expect(
      waitingActions.getByRole("button", {
        name: "Awaiting approval",
        exact: true,
      }),
    ).toBeDisabled();
    /* Removing an action column preserves the remaining configured widths. */
    const configuredWindow = await state.db.windows!.findOne({
      id: originalWindow!.id,
    });
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: configuredWindow!.columns?.filter(
          ({ name }) => name !== "waiting",
        ),
      },
    );
    await expect(
      table.locator('[role="columnheader"][data-key="waiting"]'),
    ).toHaveCount(0);
    await expect(
      table.locator('[role="columnheader"][data-key="grouped"]'),
    ).toHaveCSS("width", "800px");
    await expect(
      table.locator('[role="columnheader"][data-key="alternate_key"]'),
    ).toHaveCSS("width", "540px");
    await expect(button("Cancel")).toHaveCount(0);
    await expect(button("Rerun")).toHaveCount(0);
    const runningJobs = table
      .getByTestId("Window.W_QuickMenu")
      .getByRole("button", { name: "Running jobs" });
    await expect(runningJobs).toHaveCount(0);
    /* Both the running jobs list and the action popup allow cancellation. */
    await runButton("Start");
    await expect.poll(async () => (await linkedJob())?.status).toBe("running");
    await expect(runningJobs).toHaveText("1");
    /* Only the trigger is busy while the first page is pending. */
    pauseUpdates = true;
    const runningJobsBounds = await runningJobs.boundingBox();
    await runningJobs.click();
    await expect(runningJobs).toHaveAttribute("aria-busy", "true");
    await expect(runningJobs).toBeDisabled();
    await expect(runningJobs).toContainClass("skeleton");
    expect(await runningJobs.boundingBox()).toEqual(runningJobsBounds);
    await expect(page.getByTestId("Popup.content")).toHaveCount(0);
    resumeUpdates();
    const runningJobCards = page
      .getByTestId("SmartCardList")
      .locator(".SmartCard");
    await expect(runningJobCards).toHaveCount(1);
    await expect(runningJobs).toBeEnabled();
    await expect(runningJobs).not.toContainClass("skeleton");
    await expect(runningJobCards).toContainText("Process target");
    await expect(runningJobCards).toContainText("Working on target");
    await expect(
      runningJobCards.locator(".CardActions").getByRole("button"),
    ).toHaveText(["Cancel"]);
    await page.getByTestId("Popup.close").last().click();
    await expectStartButtons("Start target", true);
    await expectGroupedAction("Start target", true);
    const runningControl = groupedActions.getByRole("button", {
      name: "Start target",
      exact: true,
    });
    await expect(runningControl).toHaveAttribute("aria-busy", "true");
    await runningControl.click();
    await expect(popupFooter.getByRole("button")).toHaveText([
      "More details",
      "Cancel",
    ]);
    await expect(
      page
        .getByTestId("ActionPopup")
        .locator(".SmartCardHeader")
        .getByRole("heading", { level: 4 }),
    ).toHaveText("Start target");
    const jobDetails = page.getByRole("region", {
      name: "Job details",
      exact: true,
    });
    const jobStatus = jobDetails.getByRole("status");
    await expect(jobStatus).toHaveAccessibleName("running");
    const description = jobDetails.getByText(targetJobDescription);
    await expect(description).toBeVisible();
    await expect(jobDetails).toContainText("Working on target");
    await expect(jobDetails.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "1",
    );
    const elapsedTime = jobStatus.getByTitle("Elapsed time");
    await expect(elapsedTime).toBeVisible();
    /* Expanding the job keeps the same header, progress and controls in a single card. */
    const runDetails = popupFooter.getByRole("button", {
      name: "More details",
    });
    await expect(jobCard).toHaveCount(1);
    await expect(jobCard.getByText("50%", { exact: true })).toBeVisible();
    await expect(jobCard.locator(".SmartCardCol")).toHaveCount(0);
    await jobCard.screenshot({
      path: test.info().outputPath("popup-running.png"),
    });
    await runDetails.click();
    await expect(runDetails).toHaveAttribute("aria-expanded", "true");
    await expect(jobCard).toHaveCount(1);
    await expect(jobCard.getByRole("heading", { level: 4 })).toHaveText(
      "Start target",
    );
    await expect(jobCard.getByRole("progressbar")).toBeVisible();
    await expect(description).toHaveCount(1);
    for (const label of [
      "Status",
      "Progress",
      "Progress message",
      "Warnings",
    ]) {
      await expect(jobCard.getByText(label, { exact: true })).toHaveCount(0);
    }
    await expect(
      jobCard
        .locator(".SmartCardCol")
        .filter({ has: page.getByText("Queued", { exact: true }) })
        .locator("time"),
    ).toBeVisible();
    await expect(jobCard.getByText("Started", { exact: true })).toBeVisible();
    await expect(
      jobCard.getByText("Lease token", { exact: true }),
    ).toBeVisible();
    await jobCard.screenshot({
      path: test.info().outputPath("popup-details.png"),
    });
    await expect(secondaryControls).toHaveText(["Cancel"]);
    await expect(
      jobCard
        .locator(".SmartCardContent")
        .getByRole("button", { name: "Cancel", exact: true }),
    ).toHaveCount(0);
    const cancelButton = popupFooter
      .locator(".CardActions")
      .getByRole("button", {
        name: "Cancel",
        exact: true,
      });
    await cancelButton.click();
    await expect
      .poll(async () => (await linkedJob())!.cancel_requested)
      .toBe(true);
    await expect(cancelButton).toHaveAttribute("aria-busy", "true");
    await expect(cancelButton).toBeDisabled();
    /* Cancellation remains in progress until the worker finishes cleanup. */
    await page.getByTestId("ActionPopup").getByTestId("Popup.close").click();
    await runningControl.click();
    await expect(jobStatus).toHaveAccessibleName("running");
    await expect(cancelButton).toHaveAttribute("aria-busy", "true");
    await expect(cancelButton).toBeDisabled();
    await expect(
      jobStatus.getByText("Cancelling", { exact: true }),
    ).toBeVisible();
    /* The open detailed card follows the worker's status change. */
    await runDetails.click();
    await expect(jobStatus).toHaveAccessibleName("running");
    await project.db.job_targets!.update!(
      { id: target.id },
      { cancel_blocked: false },
    );
    await expect
      .poll(async () => (await linkedJob())!.status)
      .toBe("cancelled");
    await expect(jobStatus).toHaveAccessibleName("cancelled");
    await expect(runningJobs).toHaveCount(0);
    await expect(elapsedTime).toHaveCount(0);
    await expect(runDetails).toHaveAttribute("aria-expanded", "true");
    await runDetails.click();
    await expect(jobStatus).toHaveAccessibleName("cancelled");
    await expect(secondaryControls).toHaveCount(0);
    await expect(
      page
        .getByTestId("ActionPopup")
        .locator(".SmartCardFooter")
        .getByRole("button", { name: "Retry", exact: true }),
    ).toBeEnabled();
    await page.getByTestId("ActionPopup").getByTestId("Popup.close").click();
    await expectStartButtons("Start target");
    await expectGroupedAction("Start target", true);
    await expect(button("Cancel")).toHaveCount(0);
    await expect(button("Rerun")).toHaveCount(0);
    /* Cancelled jobs can be retried and completed successfully. */
    await runButton("Retry");
    await expect.poll(async () => (await linkedJob())!.status).toBe("running");
    await project.db.job_targets!.update!(
      { id: target.id },
      { blocked: false },
    );
    await expect
      .poll(async () => (await linkedJob())!.status)
      .toBe("succeeded");
    await expectStartButtons("Start target");
    await expectGroupedAction("Start target", true);
    await expect(button("Cancel")).toHaveCount(0);
    await expect(button("Rerun")).toHaveCount(0);
    /* Rerunning a completed job creates a new job; failures expose retry. */
    const previousJobId = (await linkedJob())!.id;
    await runButton("Rerun");
    await expect
      .poll(async () => (await linkedJob())!.id)
      .not.toBe(previousJobId);
    await expect
      .poll(async () => (await linkedJob())!.status)
      .toBe("succeeded");
    await project.db.job_targets!.update!(
      { id: target.id },
      { should_fail: true },
    );
    await runButton("Rerun");
    await expect.poll(async () => (await linkedJob())!.status).toBe("failed");
    await expectStartButtons("Start target");
    await expectGroupedAction("Start target", true);
    await expect(button("Cancel")).toHaveCount(0);
    await expect(button("Rerun")).toHaveCount(0);
    await button("Start target").first().click();
    await expect(jobStatus.getByTestId("ErrorComponent")).toHaveText(
      "Target failed",
    );
    await runDetails.click();
    await expect(jobCard.getByTitle("View Error JSON")).toBeVisible();
    await expect(
      jobCard.getByText("Target failed", { exact: true }),
    ).toHaveCount(1);
    await page.getByTestId("ActionPopup").getByTestId("Popup.close").click();
    /* Retry must work before realtime updates replace the displayed row. */
    pauseUpdates = true;
    await project.db.job_targets!.update!(
      { id: target.id },
      { should_fail: false },
    );
    /* Stored job actions use the same details popup. */
    await button("Start target").nth(1).click();
    await expect(page.getByTestId("ActionPopup")).toBeVisible();
    await expect(secondaryControls).toHaveCount(0);
    await expect(
      page
        .getByTestId("ActionPopup")
        .getByText("Job instructions", { exact: true }),
    ).toBeVisible();
    await page
      .getByTestId("ActionPopup")
      .getByRole("button", { name: "Retry", exact: true })
      .click();
    await expect
      .poll(async () => (await linkedJob())!.status)
      .toBe("succeeded");
    resumeUpdates();
    await expectStartButtons("Start target");
    await expect(jobStatus).toHaveAccessibleName("succeeded");
    await expect(secondaryControls).toHaveText(["Rerun"]);
    await expect(popupFooter.getByRole("button")).toHaveText([
      "More details",
      "Rerun",
    ]);
    await page.getByTestId("ActionPopup").getByTestId("Popup.close").click();
    /* Rerunning replaces the job link and removes this row from the realtime filter. */
    const completedJobId = (await linkedJob())!.id;
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { filter: [{ fieldName: "job_id", type: "=", value: completedJobId }] },
    );
    await project.db.job_targets!.update!({ id: target.id }, { blocked: true });
    await button("Start target").first().click();
    const popupTitle = page
      .getByTestId("ActionPopup")
      .locator(".SmartCardHeader")
      .getByRole("heading", { level: 4 });
    await popupFooter
      .getByRole("button", { name: "Rerun", exact: true })
      .click();
    await expect(table.getByTestId("TableBody").getByRole("row")).toHaveCount(
      0,
    );
    await expect(jobStatus).toHaveAccessibleName("running");
    await expect(popupTitle).toHaveText("Start target");
    /* The detached popup still receives status updates and can cancel and retry. */
    await popupFooter
      .getByRole("button", { name: "Cancel", exact: true })
      .click();
    await expect(jobStatus).toHaveAccessibleName("cancelled");
    await popupFooter
      .getByRole("button", { name: "Retry", exact: true })
      .click();
    await expect(jobStatus).toHaveAccessibleName("running");
    await project.db.job_targets!.update!(
      { id: target.id },
      { blocked: false },
    );
    await expect(jobStatus).toHaveAccessibleName("succeeded");
    await expect(popupTitle).toHaveText("Start target");
    await expect(secondaryControls).toHaveText(["Rerun"]);
    await page.getByTestId("ActionPopup").getByTestId("Popup.close").click();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { filter: originalWindow!.filter },
    );
    /* Row forms open the same job details and keep rerun in the popup footer. */
    await table.getByTestId("dashboard.window.viewEditRow").click();
    const rowCard = page.getByTestId("SmartForm").last();
    await expect(
      rowCard.getByRole("button", {
        name: "Start target",
        exact: true,
      }),
    ).toBeEnabled();
    await expect(
      rowCard.getByRole("button", { name: "Cancel", exact: true }),
    ).toHaveCount(0);
    await expect(
      rowCard.getByRole("button", { name: "Rerun", exact: true }),
    ).toHaveCount(0);
    await rowCard
      .getByRole("button", { name: "Start target", exact: true })
      .click();
    await expect(jobStatus).toHaveAccessibleName("succeeded");
    await expect(secondaryControls).toHaveText(["Rerun"]);
    await expect(
      popupFooter.getByRole("button", { name: "Rerun", exact: true }),
    ).toBeEnabled();
  } finally {
    await project.db.job_targets!.update!(
      { id: target.id },
      { blocked: false, cancel_blocked: false },
    );
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        table_name: originalWindow!.table_name,
        columns: originalWindow!.columns,
        options: originalWindow!.options,
        filter: originalWindow!.filter,
      },
    );
    project.disconnect();
    state.disconnect();
  }
});

test("function metadata shares action styling, conditions and popup defaults across table views", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalAlice = await project.db.users!.findOne!({ name: "Alice" });
  try {
    expect(project.methodSchema!.styledUser!.function_options).toEqual(
      styledUserDisplay,
    );
    expect(
      project.methodSchema!.rerunTargetJob!.function_options,
    ).toMatchObject({
      title: "Rerun target",
    });
    const functionColumn = {
      name: "shared_action",
      show: true,
      format: { type: "Action", params: { methodName: "styledUser" } },
    } as const;
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "name", show: true },
          { name: "action", show: false },
          { name: "review_action", show: false },
          functionColumn,
          {
            name: "overridden",
            show: true,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  {
                    methodName: "styledUser",
                    defaultValue: {
                      text: "Workspace override",
                      variant: "filled",
                      cardPlacement: "body",
                    },
                  },
                  {
                    methodName: "styledUser",
                    joinPath: [{ table: "tasks", on: [{ id: "user_id" }] }],
                    conditions: [
                      {
                        filter: {
                          $and: [
                            { fieldName: "status", type: "=", value: "open" },
                          ],
                        },
                        value: { variant: "faded" },
                      },
                    ],
                    defaultValue: {
                      text: "Linked override",
                      disabledInfo: "Waiting for linked work",
                      isLoading: true,
                    },
                  },
                  { columnName: "review_action" },
                  {
                    methodName: "styledEmail",
                    defaultValue: { text: "Review email" },
                  },
                  {
                    methodName: "styledEmail",
                    defaultValue: { text: "Review email" },
                    conditions: [
                      {
                        filter: {
                          $and: [
                            { fieldName: "name", type: "=", value: "Bob" },
                          ],
                        },
                        value: { text: "Review Bob" },
                      },
                    ],
                  },
                ],
              },
            },
          },
          {
            name: "manager_actions",
            show: true,
            nested: {
              path: [{ table: "users", on: [{ manager_id: "id" }] }],
              display: { type: "values", labels: "none" },
              columns: [{ name: "name", show: true }, functionColumn],
            },
          },
        ],
      },
    );
    await project.db.users!.update!(
      { name: "Alice" },
      {
        review_action: { methodName: "styledEmail", text: "Stored override" },
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const rows = users.getByTestId("TableBody").getByRole("row");
    const alice = rows.filter({ hasText: "Alice" });
    const sharedButton = alice.getByRole("button", {
      name: "Shared Alice",
      exact: true,
    });
    await expect(sharedButton).toHaveClass(/btn-outline/);
    await expect(sharedButton).toBeEnabled();
    await expect(sharedButton).not.toHaveAttribute("aria-busy", "true");
    await expect(sharedButton).toHaveClass(/btn-color-green/);
    await expect(sharedButton.locator("svg")).toHaveCount(1);
    const overrideButton = alice.getByRole("button", {
      name: "Workspace override",
      exact: true,
    });
    await expect(overrideButton).toHaveClass(/btn-filled/);
    await expect(overrideButton).toHaveClass(/btn-color-green/);
    const linkedOverride = alice.getByRole("button", {
      name: "Linked override",
      exact: true,
    });
    await expect(linkedOverride).toHaveClass(/btn-faded/);
    await expect(linkedOverride).toHaveClass(/btn-color-green/);
    /* Matching action conditions clear fallback disabled/loading flags. */
    await expect(linkedOverride).toBeEnabled();
    await expect(linkedOverride).not.toHaveAttribute("aria-busy", "true");
    const storedButton = alice.getByRole("button", {
      name: "Stored override",
      exact: true,
    });
    await expect(storedButton).toHaveClass(/btn-outline/);
    await expect(storedButton).toHaveClass(/btn-color-indigo/);
    const defaultButton = rows
      .filter({ hasText: "Bob", hasNotText: "Alice" })
      .getByRole("button", { name: "Shared action", exact: true });
    await expect(defaultButton).toHaveClass(/btn-color-warn/);
    await expect(defaultButton).toBeDisabled();
    await expect(defaultButton).toHaveAttribute("aria-busy", "true");

    /* Function defaults and matching conditions place only the requested buttons in each card title. */
    await state.db.windows!.update(usersWindowFilter, {
      options: { ...originalWindow!.options, viewAs: { type: "card" } },
    });
    const cards = users.getByTestId("CardView.row");
    const aliceCard = cards.filter({
      has: page.getByRole("button", { name: "Alice", exact: true }),
    });
    const headerActions = aliceCard.locator(".CardHeader_controls");
    /* The two configured actions look identical on Alice and differ on Bob. */
    await expect(
      headerActions.getByRole("button", { name: "Review email", exact: true }),
    ).toHaveCount(2);
    const conditionalAction = headerActions.getByRole("button", {
      name: "Shared Alice",
      exact: true,
    });
    await expect(conditionalAction).toHaveText("Shared Alice");
    await expect(conditionalAction).toHaveClass(/btn-outline/);
    await expect(conditionalAction).toHaveClass(/btn-color-green/);
    await expect(conditionalAction.locator("svg")).toBeVisible();
    await expect(
      headerActions.getByRole("button", { name: "Stored override" }),
    ).toHaveText("Stored override");
    await expect(
      aliceCard
        .locator(".CardBody")
        .getByRole("button", { name: "Workspace override", exact: true }),
    ).toHaveText("Workspace override");
    await expect(
      aliceCard
        .locator(".CardBody")
        .getByRole("button", { name: "Shared Alice", exact: true }),
    ).toHaveCount(0);
    const bobCard = cards.filter({
      has: page
        .locator(".CardHeader")
        .getByRole("button", { name: "Bob", exact: true }),
    });
    await expect(
      bobCard.getByRole("button", { name: "Review Bob", exact: true }),
    ).toBeVisible();
    await expect(
      bobCard
        .locator(".CardBody")
        .getByRole("button", { name: "Shared action", exact: true })
        .first(),
    ).toBeVisible();
    await conditionalAction.click();
    await expect(
      page.getByTestId("ActionPopup").getByLabel("note", { exact: true }),
    ).toHaveValue("Shared note");
    /* Conditional header/body transitions keep the popup, inputs and live disabled state. */
    const actionPopup = page.getByTestId("ActionPopup");
    await actionPopup
      .getByLabel("note", { exact: true })
      .fill("Unsaved action input");
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: "Paused" },
    );
    await expect(conditionalAction).toHaveCount(0);
    await expect(
      actionPopup.getByRole("button", { name: "Shared action", exact: true }),
    ).toBeDisabled();
    await expect(actionPopup.getByLabel("note", { exact: true })).toHaveValue(
      "Unsaved action input",
    );
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: "Alice" },
    );
    await expect(conditionalAction).toBeVisible();
    await expect(
      actionPopup.getByRole("button", { name: "Shared Alice", exact: true }),
    ).toBeEnabled();
    await expect(actionPopup.getByLabel("note", { exact: true })).toHaveValue(
      "Unsaved action input",
    );
    await page.getByTestId("ActionPopup").getByTestId("Popup.close").click();
    await aliceCard
      .locator(".CardHeader")
      .getByRole("button", { name: "Alice", exact: true })
      .click();
    const detailCard = page.locator(".DetailedCardPopup .SmartCard");
    await expect(
      detailCard.getByRole("button", { name: "Shared Alice", exact: true }),
    ).toHaveText("Shared Alice");
    await expect(
      detailCard
        .locator(".SmartCardContent")
        .getByRole("button", { name: "Shared Alice", exact: true }),
    ).toHaveCount(0);
    await detailCard.getByTestId("Popup.close").click();
    await state.db.windows!.update(usersWindowFilter, {
      options: originalWindow!.options,
    });

    await sharedButton.click();
    const form = page.getByTestId("ActionPopup");
    await expect(form.getByLabel("note", { exact: true })).toHaveValue(
      "Shared note",
    );
    await expect(form.getByLabel("amount", { exact: true })).toHaveValue("0");
    await form
      .getByRole("button", { name: "Shared Alice", exact: true })
      .click();
    await expect(form.getByLabel("Action result")).toHaveText("Reviewed Alice");
    await expect(form.getByTestId("TableBody")).toHaveCount(0);
    await page.getByTestId("Popup.close").last().click();

    await expect(
      alice.getByRole("button", { name: "Shared action", exact: true }),
    ).toHaveClass(/btn-color-warn/);
    await alice.getByTestId("dashboard.window.viewEditRow").click();
    const rowCard = page.getByTestId("SmartForm").last();
    await expect(
      rowCard.getByRole("button", { name: "Shared Alice", exact: true }),
    ).toHaveClass(/btn-color-green/);
    await expect(
      rowCard.getByRole("button", { name: "Shared email", exact: true }),
    ).toHaveClass(/btn-color-indigo/);
    /* Row-form actions bind the current record and retain configured defaults. */
    await rowCard
      .getByRole("button", { name: "Shared Alice", exact: true })
      .click();
    await expect(form.getByLabel("user", { exact: true })).toHaveCount(0);
    await expect(form.getByLabel("note", { exact: true })).toHaveValue(
      "Shared note",
    );
    await expect(form.getByLabel("amount", { exact: true })).toHaveValue("0");
    /* Live row changes update whether the open action can run. */
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: "Paused" },
    );
    await expect(
      form.getByRole("button", { name: "Shared action", exact: true }),
    ).toBeDisabled();
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: "Alice" },
    );
    await form
      .getByRole("button", { name: "Shared Alice", exact: true })
      .click();
    await expect(form.getByLabel("Action result")).toHaveText("Reviewed Alice");
    await expect(form.getByTestId("TableBody")).toHaveCount(0);
    await form.getByTestId("Popup.close").click();
    await rowCard
      .getByRole("button", { name: "Shared email", exact: true })
      .click();
    await expect(form.getByLabel("email", { exact: true })).toHaveCount(0);
    await form
      .getByRole("button", { name: "Shared email", exact: true })
      .click();
    await expect(form.getByLabel("Action result")).toContainText(
      "alice@example.com",
    );
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: originalWindow!.columns, options: originalWindow!.options },
    );
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { name: "Alice", review_action: originalAlice?.review_action ?? null },
    );
    project.disconnect();
    state.disconnect();
  }
});

test("action popups validate inputs, keep the selected record fixed and show execution feedback", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  try {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "name", show: true },
          { name: "email", show: true },
          {
            name: "review",
            show: true,
            format: {
              type: "Action",
              params: {
                methodName: "reviewUserWithNote",
                defaultValue: { text: "Review user" },
              },
            },
          },
        ],
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const review = page
      .locator('[data-table-name="users"]')
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" })
      .getByRole("button", { name: "Review user", exact: true });
    await review.click();
    const popup = page.getByTestId("ActionPopup");
    await expect(popup).toBeVisible();
    expect((await popup.boundingBox())!.width).toBeLessThan(650);
    await expect(popup).toHaveAccessibleName("Review user Alice");
    await expect(popup.getByTestId("Popup.toggleFullscreen")).not.toHaveClass(
      /btn-color-action/,
    );
    await expect(
      popup.getByTestId("Popup.header").getByRole("heading", { level: 6 }),
    ).toHaveText("Alice");
    await expect(popup.getByLabel("user", { exact: true })).toHaveCount(0);
    await expect(
      popup.getByText("Collapse input", { exact: true }),
    ).toHaveCount(0);
    await expect(popup.getByText("Show results", { exact: true })).toHaveCount(
      0,
    );
    const run = popup
      .getByTestId("Popup.footer")
      .getByRole("button", { name: "Review user", exact: true });
    const note = popup.getByLabel("note", { exact: true });
    const runWithNote = async (value: string) => {
      await note.fill(value);
      await expect(run).not.toHaveAttribute("aria-disabled", "true");
      await expect(popup.getByRole("status")).toHaveCount(0);
      await expect(popup.getByTestId("ErrorComponent")).toHaveCount(0);
      await run.click();
    };
    await run.click();
    await expect(popup.getByText("Required", { exact: true })).toBeVisible();
    await expect(popup.getByRole("status")).toHaveCount(0);
    await runWithNote("Review note");
    await expect(popup.getByRole("status")).toHaveText("Action completed");
    await expect(popup.getByLabel("Action result")).toHaveText(
      aliceActionResult("Review note"),
    );
    await runWithNote("error");
    await expect(popup.getByTestId("ErrorComponent")).toContainText(
      "Review failed",
    );
    await expect(popup.getByLabel("Action result")).toHaveCount(0);
    await runWithNote("false");
    await expect(popup.getByRole("status")).toHaveText("Action completed");
    await expect(popup.getByLabel("Action result")).toHaveText("false");
    await runWithNote("void");
    await expect(popup.getByRole("status")).toHaveText("Action completed");
    await expect(popup.getByTestId("ErrorComponent")).toContainText(
      "Invalid function result for markdownContent",
    );
    await expect(popup.getByLabel("Action result")).toHaveCount(0);
    /* Markdown content replaces the form and hides the submit button. */
    await runWithNote("markdown");
    await expect(
      popup.getByRole("heading", { name: "Review complete", level: 2 }),
    ).toBeVisible();
    await expect(run).toHaveCount(0);
    await expect(note).toHaveCount(0);
    await popup
      .getByTestId("Popup.footer")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await review.click();
    await expect(note).toHaveValue("");
    await expect(popup.getByRole("status")).toHaveCount(0);
    await popup.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(popup).toHaveCount(0);

    /* Row-form actions hide the bound record input and validate extra inputs. */
    await page
      .locator('[data-table-name="users"]')
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" })
      .getByTestId("dashboard.window.viewEditRow")
      .click();
    await page
      .getByTestId("SmartForm")
      .getByRole("button", { name: "reviewUserWithNote", exact: true })
      .click();
    await expect(
      popup.getByTestId("Popup.header").getByRole("heading", { level: 6 }),
    ).toHaveText("Alice");
    await expect(popup.getByLabel("user", { exact: true })).toHaveCount(0);
    const rowFormRun = popup.getByRole("button", { name: "Run", exact: true });
    await rowFormRun.click();
    await expect(popup.getByText("Required", { exact: true })).toBeVisible();
    /* False and zero are successful results and must remain visible. */
    for (const value of ["false", "0"]) {
      await note.fill(value);
      await rowFormRun.click();
      await expect(popup.getByRole("status")).toHaveText("Action completed");
      await expect(popup.getByLabel("Action result")).toHaveText(value);
    }
    /* Empty strings are still successful Markdown results. */
    await note.fill("empty");
    await rowFormRun.click();
    await expect(popup.getByLabel("Action result")).toHaveText("");
    await expect(rowFormRun).toHaveCount(0);
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: originalWindow!.columns },
    );
    state.disconnect();
  }
});

test("action columns omit buttons already shown by visible foreign keys", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const sync = () => deployment.syncSchema();
  const columns: ColumnConfig[] = [
    { name: "id", show: false },
    { name: "name", show: true },
    { name: "email", show: false },
    { name: "manager_id", show: true },
    { name: "action", show: false },
    { name: "review_action", show: false },
    {
      name: "actions",
      label: "Actions",
      show: true,
      format: {
        type: "ActionColumns",
        params: {
          actions: [
            { methodName: "inspectUser", argName: "user" },
            { columnName: "action" },
            {
              methodName: "inspectEmail",
              conditions: [
                {
                  filter: {
                    $and: [{ fieldName: "name", type: "=", value: "Alice" }],
                  },
                  value: { text: "Inspect Alice email" },
                },
              ],
            },
            {
              methodName: "ambiguousUser",
              argName: "email",
              defaultValue: { text: "Inspect by email" },
            },
          ],
        },
      },
    },
    {
      name: "single_action",
      label: "Single action",
      show: true,
      format: { type: "Action", params: { methodName: "inspectUser" } },
    },
  ];
  try {
    writeFileSync(
      sourcePath,
      originalSource +
        `
module.exports.connection.table_options.users.columns = ${JSON.stringify({
          manager_id: {
            renderAs: {
              type: "ActionColumns",
              params: {
                actions: [
                  { methodName: "inspectUser" },
                  {
                    methodName: "startUserAction",
                    defaultValue: { text: "Start by row" },
                  },
                  {
                    methodName: "ambiguousUser",
                    argName: "user",
                    defaultValue: { text: "Inspect by row" },
                  },
                ],
              },
            },
          },
        })};`,
    );
    await sync();
    await state.db.windows!.update({ id: originalWindow!.id }, { columns });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const alice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    const inspectUser = alice.getByRole("button", {
      name: "inspectUser",
      exact: true,
    });
    await expect(inspectUser).toHaveCount(1);
    /* Matching the default method does not replace the stored button. */
    await expect(
      alice.getByRole("button", { name: "Start by row", exact: true }),
    ).toBeVisible();
    await expect(
      alice.getByRole("button", { name: "Start", exact: true }),
    ).toBeVisible();
    await expect(
      alice.getByRole("button", { name: "Inspect by row", exact: true }),
    ).toBeVisible();
    await expect(
      alice.getByRole("button", { name: "Inspect by email", exact: true }),
    ).toBeVisible();
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Single action" }),
    ).toHaveCount(0);
    const inspectEmail = alice.getByRole("button", {
      name: "Inspect Alice email",
      exact: true,
    });
    await expect(inspectEmail).toBeVisible();
    await inspectEmail.click();
    const form = page.getByTestId("ActionPopup");
    await form
      .getByRole("button", { name: "Inspect Alice email", exact: true })
      .click();
    await expect(form.getByLabel("Action result")).toContainText(
      "alice@example.com",
    );
    await page.getByTestId("Popup.close").last().click();

    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: columns.map((column) =>
          column.name === "manager_id" ? { ...column, show: false } : column,
        ),
      },
    );
    await expect(inspectUser).toHaveCount(2);
    await expect(
      alice.getByRole("button", { name: "Inspect by row", exact: true }),
    ).toHaveCount(0);
    await expect(inspectEmail).toBeVisible();

    // An explicit workspace format overrides the FK's default action renderer.
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: columns.map((column) =>
          column.name === "manager_id" ?
            { ...column, format: { type: "NONE" } }
          : column,
        ),
      },
    );
    await expect(inspectUser).toHaveCount(2);
    await expect(
      users.getByRole("columnheader").filter({ hasText: "Manager Id" }),
    ).toBeVisible();
  } finally {
    writeFileSync(sourcePath, originalSource);
    await sync();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: originalWindow!.columns },
    );
    state.disconnect();
  }
});

test("action buttons run immediately only when configured and without additional inputs", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalAlice = await project.db.users!.findOne!({ name: "Alice" });
  const resetAction = () =>
    project.db.users!.update!(
      { id: originalAlice!.id },
      { action: { text: "Start" } },
    );
  const actionText = async () =>
    (await project.db.users!.findOne!({ id: originalAlice!.id }))!.action.text;
  try {
    await resetAction();
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "name", show: true },
          { name: "action", show: true },
          ...[
            { methodName: "markUser", defaultValue: { text: "Confirm mark" } },
            {
              methodName: "markUser",
              runImmediately: true,
              defaultValue: { text: "Mark now" },
            },
            {
              methodName: "startUserAction",
              runImmediately: false,
              defaultValue: { text: "Confirm start" },
            },
            {
              methodName: "reviewUserWithNote",
              runImmediately: true,
              defaultValue: { text: "Review" },
            },
          ].map((params, index) => ({
            name: `action_${index}`,
            show: true,
            format: { type: "Action", params },
          })),
        ],
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const table = page.locator(`[data-box-id="${originalWindow!.id}"]`);
    const alice = table
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });
    const popup = page.getByTestId("ActionPopup");

    /* Actions require confirmation unless immediate execution is enabled. */
    await alice
      .getByRole("button", { name: "Confirm mark", exact: true })
      .click();
    await expect(popup).toBeVisible();
    expect(await actionText()).toBe("Start");
    await popup
      .getByRole("button", { name: "Confirm mark", exact: true })
      .click();
    await expect.poll(actionText).toBe("Marked");
    await popup.getByTestId("Popup.close").click();

    /* A column can opt into immediate execution when no extra inputs are needed. */
    await resetAction();
    await alice.getByRole("button", { name: "Mark now", exact: true }).click();
    await expect.poll(actionText).toBe("Marked");
    await expect(popup).toHaveCount(0);

    /* Stored actions inherit immediate execution from their function metadata. */
    await resetAction();
    await alice.getByRole("button", { name: "Start", exact: true }).click();
    await expect.poll(actionText).toBe("Stop");
    await expect(popup).toHaveCount(0);

    /* An explicit false overrides the function's immediate-execution default. */
    await resetAction();
    await alice
      .getByRole("button", { name: "Confirm start", exact: true })
      .click();
    await expect(popup).toBeVisible();
    expect(await actionText()).toBe("Start");
    await popup.getByTestId("Popup.close").click();

    /* Required extra inputs force a form even when immediate execution is set. */
    await alice.getByRole("button", { name: "Review", exact: true }).click();
    await expect(popup.getByLabel("note", { exact: true })).toBeVisible();
    await popup.getByRole("button", { name: "Review", exact: true }).click();
    await expect(popup.getByText("Required", { exact: true })).toBeVisible();
    await popup.getByTestId("Popup.close").click();

    /* Row-form actions also honor the function's immediate-execution default. */
    await alice.getByTestId("dashboard.window.viewEditRow").click();
    const rowCard = page.getByTestId("SmartForm").last();
    await rowCard
      .getByRole("button", { name: "startUserAction", exact: true })
      .click();
    await expect.poll(actionText).toBe("Stop");
    await expect(popup).toHaveCount(0);
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      { columns: originalWindow!.columns },
    );
    await project.db.users!.update!(
      { id: originalAlice!.id },
      { action: originalAlice!.action },
    );
    project.disconnect();
    state.disconnect();
  }
});

test("stored action columns run, stop, retry and show live Markdown details and related chats", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const record = await project.db.users!.findOne!({ name: "Alice" });
  assert.ok(record);
  const chatIds: number[] = [];
  const [credential] = await state.sql!(
    `INSERT INTO llm_credentials (provider_id, api_key, user_id)
     SELECT 'Ollama', 'unused-test-key', id FROM users WHERE username = 'admin' RETURNING id`,
    {},
    { returnType: "rows" },
  );
  try {
    expect(record).toMatchObject({
      action: { methodName: "startUserAction", text: "Start", icon: "Play" },
    });
    await project.db.users!.update!(
      { name: "Alice" },
      {
        review_action: { text: "Review", disabledInfo: "Review pending" },
      },
    );
    await project.db.users!.update!({ name: "Bob" }, { action: null });
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "name", show: true },
          { name: "email", show: false },
          { name: "id", show: false },
          { name: "action", show: false },
          { name: "review_action", show: false },
          {
            name: "actions",
            label: "Actions",
            show: true,
            width: 440,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  { columnName: "action" },
                  { columnName: "review_action" },
                  {
                    methodName: "inspectEmail",
                    conditions: [
                      {
                        filter: {
                          $and: [
                            { fieldName: "name", type: "=", value: "Alice" },
                          ],
                        },
                        value: { text: "Inspect email", color: "green" },
                      },
                    ],
                    defaultValue: { text: "Inspect email", color: "warn" },
                  },
                ],
              },
            },
          },
        ],
        options: {
          ...originalWindow!.options,
          refresh: {
            type: "Realtime",
            intervalSeconds: 10,
            throttleSeconds: 0,
          },
        },
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const rows = page
      .locator('[data-table-name="users"]')
      .getByTestId("TableBody")
      .getByRole("row");
    const alice = rows.filter({ hasText: "Alice" });
    await expect(
      rows
        .filter({ hasText: "Bob" })
        .getByRole("button", { name: "Start", exact: true }),
    ).toHaveCount(0);
    const actions = alice.getByRole("group", { name: "Actions", exact: true });
    await expect(actions).toHaveCount(1);
    const users = page.locator('[data-table-name="users"]');
    await users.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    const columnList = page.getByTestId("SearchList.List");
    await expect(columnList.locator('[data-key="actions"]')).toContainText(
      "3 action buttons · 2 stored, 1 function",
    );
    await expect(columnList.locator('[data-key="action"]')).toContainText(
      "Stored action",
    );
    await page.getByTestId("Popup.close").last().click();
    await expect(
      actions.getByRole("button", { name: "Review", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    await expect(
      actions.getByRole("button", { name: "Inspect email", exact: true }),
    ).toHaveClass(/btn-color-green/);
    await actions
      .getByRole("button", { name: "Inspect email", exact: true })
      .click();
    await page
      .getByTestId("ActionPopup")
      .getByRole("button", { name: "Inspect email", exact: true })
      .click();
    await expect(
      page.getByTestId("ActionPopup").getByLabel("Action result"),
    ).toContainText("alice@example.com");
    await page.getByTestId("Popup.close").last().click();
    /* Stored actions bind the chosen lookup and prompt for required extra inputs. */
    for (const [methodName, argName, text, note] of [
      ["reviewUserWithNote", undefined, "Review with note", "Stored review"],
      ["ambiguousUser", "user", "Review", undefined],
    ] as const) {
      await project.db.users!.update!(
        { name: "Alice" },
        { review_action: { methodName, argName, text } },
      );
      await actions.getByRole("button", { name: text, exact: true }).click();
      const form = page.getByTestId("ActionPopup");
      await expect(form).toBeVisible();
      await expect(form.getByLabel("user", { exact: true })).toHaveCount(0);
      await expect(
        form.getByTestId("Popup.header").getByRole("heading", { level: 6 }),
      ).toHaveText("Alice");
      const run = form.getByRole("button", { name: text, exact: true });
      if (note) {
        await run.click();
        await expect(form.getByText("Required", { exact: true })).toBeVisible();
        await expect(form.getByRole("status")).toHaveCount(0);
        await form.getByLabel("note", { exact: true }).fill(note);
      }
      await run.click();
      await expect(form.getByRole("status")).toHaveText("Action completed");
      await expect(form.getByLabel("Action result")).toHaveText(
        aliceActionResult(note),
      );
      await form.getByTestId("Popup.close").click();
    }
    await project.db.users!.update!({ name: "Alice" }, { review_action: null });
    await expect(
      actions.getByRole("button", { name: "Review", exact: true }),
    ).toHaveCount(0);
    await page.reload();
    await expect(
      actions.getByRole("button", { name: "Inspect email", exact: true }),
    ).toBeVisible();
    await alice.getByRole("button", { name: "Start", exact: true }).click();
    await expect(page.getByTestId("ActionPopup")).toHaveCount(0);
    const stop = alice.getByRole("button", { name: "Stop", exact: true });
    await expect(stop).toHaveAttribute("aria-busy", "true");
    await expect(stop).not.toHaveAttribute("aria-disabled", "true");
    await alice
      .getByRole("button", { name: "Action details", exact: true })
      .click();
    await expect(
      page.getByTestId("Popup.content").locator("strong"),
    ).toHaveText("Processing");
    await expect(page.getByTestId("Popup.content")).toContainText(
      "alice@example.com",
    );
    const relatedChats = page.getByRole("region", {
      name: "Related agent chats",
    });
    await expect(relatedChats).toContainText("No related agent chats");
    const model = await state.db.llm_models!.findOne({
      provider_id: "Ollama",
    });
    const connection = await state.db.connections!.findOne({
      name: config.id,
    });
    const stateConnection = await state.db.connections!.findOne({
      is_state_db: true,
    });
    if (!connection || !stateConnection) {
      throw new Error("Missing project or state connection for related chats");
    }
    for (const [name, tableName, rowParts, connectionId] of [
      [
        "Alice action",
        "users",
        [{ id: record.id, name: "Old name" }],
        connection.id,
      ],
      [
        "Alice lookup",
        "users",
        [{ email: "bob@example.com" }, { email: record.email }],
        connection.id,
      ],
      ["Other row", "users", [{ id: -1 }], connection.id],
      ["Other table", "tasks", [{ id: record.id }], connection.id],
      ["Other connection", "users", [{ id: record.id }], stateConnection.id],
    ] as const) {
      const relatedRecord = {
        tableName,
        rowParts: [...rowParts],
        ...(name === "Alice action" ? { functionName: "startUserAction" } : {}),
      };
      const chat = await state.db.llm_chats!.insert(
        {
          name,
          user_id: (await state.db.users!.findOne({ username: "admin" }))!.id,
          connection_id: connectionId,
          model: model!.id,
          agent_info: {
            type: "agent",
            prompt: "Test action",
            outputSchema: {},
            relatedRecord,
          },
        },
        { returning: "*" },
      );
      expect(chat.agent_info).toMatchObject({ relatedRecord });
      chatIds.push(chat.id);
      await state.db.llm_messages!.insert({
        chat_id: chat.id,
        llm_model_id: model!.id,
        total_tokens: 0,
        message: [{ type: "text", text: `${name} activity` }],
      });
    }
    const originalChats = ["Alice lookup", "Alice action"];
    await expect(relatedChats.getByRole("button")).toHaveText(originalChats);
    /* Keep the original chat matches while progress updates offscreen. */
    await state.db.windows!.update(usersWindowFilter, {
      filter: [{ fieldName: "name", type: "$eq", value: "Bob" }],
    });
    await expect(alice).toHaveCount(0);
    await project.db.users!.update!(
      { name: "Alice" },
      {
        email: "changed@example.com",
        action: {
          text: "Stop",
          methodName: "stopUserAction",
          isLoading: true,
          details: "**Almost done**",
        },
      },
    );
    await expect(
      page.getByTestId("Popup.content").locator("strong"),
    ).toHaveText("Almost done");
    await expect(relatedChats.getByRole("button")).toHaveText(originalChats);
    await page.getByTestId("Popup.close").last().click();
    await state.db.windows!.update(usersWindowFilter, {
      filter: originalWindow!.filter,
    });
    await stop.click();
    await alice.getByRole("button", { name: "Retry", exact: true }).click();
    await expect(stop).toBeVisible();
    await project.db.users!.update!(
      { name: "Alice" },
      {
        action: {
          text: "Done",
          disabledInfo: "Already complete",
          details: "**Result** saved",
        },
      },
    );
    await expect(
      alice.getByRole("button", { name: "Done", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    await alice
      .getByRole("button", { name: "Action details", exact: true })
      .click();
    await expect(
      page.getByTestId("Popup.content").locator("strong"),
    ).toHaveText("Result");
    await page.getByTestId("Popup.close").last().click();
    await project.db.users!.update!(
      { name: "Alice" },
      { action: { text: "Unavailable", methodName: "missing" } },
    );
    await expect(
      alice.getByRole("button", { name: "Unavailable", exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    // Chats remain accessible without Markdown details or an available action.
    await alice
      .getByRole("button", { name: "Action details", exact: true })
      .click();
    await relatedChats
      .getByRole("button", { name: "Alice action", exact: true })
      .click();
    await expect(page.getByTestId("AskLLM.popup")).toContainText(
      "Alice action activity",
    );
    await page.getByTestId("Popup.close").last().click();
    await expect(
      project.sql!("SELECT prostgles.validate_jsonb_schema($1, $2::jsonb)", [
        JSON.stringify(config.tableConfig.users.columns.action.jsonbSchema),
        JSON.stringify({ isLoading: "wrong" }),
      ]),
    ).rejects.toMatchObject({
      column: "",
      hint: expect.stringContaining("isLoading"),
    });
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: originalWindow!.columns,
        filter: originalWindow!.filter,
        options: originalWindow!.options,
      },
    );
    await project.db.users!.update!({ id: record.id }, { email: record.email });
    await project.db.users!.update!({}, { action: null, review_action: null });
    await state.db.llm_chats!.delete({ id: { $in: chatIds } });
    await state.db.llm_credentials!.delete({ id: credential!.id });
    state.disconnect();
    project.disconnect();
  }
});

test("action columns hide functions whose lookup filters do not match the row", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  try {
    expect(project.methodSchema!.filteredUser!.inputSchema).toMatchObject({
      user: {
        filter: {
          $and: [
            { email: { $ilike: "alice@%" } },
            {
              name: {
                $ne: {
                  $prostglesContext: {
                    objectName: "user",
                    objectPropertyName: "id",
                  },
                },
              },
            },
          ],
        },
      },
    });
    const actionRows = await project.db.users!.find!(
      {},
      {
        select: { id: 1, name: 1, [ROW_ACTIONS_COLUMN]: 1 },
      },
    );
    expect(
      actionRows.find((row) => row.name === "Alice")?.[ROW_ACTIONS_COLUMN],
    ).toContain("filteredUser");
    const bobRecord = actionRows.find((row) => row.name === "Bob");
    assert.ok(bobRecord);
    expect(bobRecord[ROW_ACTIONS_COLUMN]).not.toContain("filteredUser");
    await expect(
      project.methods!.filteredUser!({ user: aliceLookup }),
    ).resolves.toEqual({ received: aliceLookup });
    await expect(
      project.methods!.filteredUser!({ user: pickKeys(bobRecord, ["id"]) }),
    ).rejects.toBeDefined();
    await project.db.users!.update!(
      {},
      {
        action: {
          text: "Stored lookup",
          methodName: "filteredUser",
          details: "Workflow details",
        },
        review_action: { text: "Grouped stored", methodName: "filteredUser" },
      },
    );
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: [
          { name: "name", show: true },
          { name: "email", show: false },
          { name: "id", show: false },
          { name: "manager_id", show: false },
          { name: "review_action", show: false },
          { name: "action", show: true },
          {
            name: "filtered_single",
            show: true,
            format: {
              type: "Action",
              params: {
                methodName: "filteredUser",
                argName: "user",
                conditions: [],
                defaultValue: { text: "Single lookup" },
              },
            },
          },
          {
            name: "filtered_group",
            show: true,
            width: 500,
            format: {
              type: "ActionColumns",
              params: {
                actions: [
                  { columnName: "review_action" },
                  {
                    methodName: "filteredUser",
                    argName: "user",
                    conditions: [],
                    defaultValue: { text: "Row lookup" },
                  },
                  {
                    methodName: "filteredEmail",
                    argName: "email",
                    conditions: [],
                    defaultValue: { text: "Value lookup" },
                  },
                  {
                    methodName: "inspectUser",
                    argName: "user",
                    conditions: [],
                    defaultValue: { text: "Unfiltered" },
                  },
                ],
              },
            },
          },
        ],
        options: {
          ...originalWindow!.options,
          refresh: {
            type: "Realtime",
            intervalSeconds: 10,
            throttleSeconds: 0,
          },
        },
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const rows = page
      .locator('[data-table-name="users"]')
      .getByTestId("TableBody")
      .getByRole("row");
    const alice = rows.filter({ hasText: "Alice" });
    const bob = rows.filter({ hasText: "Bob" });
    for (const name of [
      "Stored lookup",
      "Grouped stored",
      "Single lookup",
      "Row lookup",
      "Value lookup",
    ]) {
      await expect(
        alice.getByRole("button", { name, exact: true }),
      ).toBeVisible();
      await expect(bob.getByRole("button", { name, exact: true })).toHaveCount(
        0,
      );
    }
    await expect(
      bob.getByRole("button", { name: "Unfiltered", exact: true }),
    ).toBeVisible();
    await bob
      .getByRole("button", { name: "Action details", exact: true })
      .first()
      .click();
    await expect(page.getByTestId("Popup.content")).toContainText(
      "Workflow details",
    );
    await page.getByTestId("Popup.close").last().click();
    await alice
      .getByRole("button", { name: "Value lookup", exact: true })
      .click();
    await page
      .getByTestId("ActionPopup")
      .getByRole("button", { name: "Value lookup", exact: true })
      .click();
    await expect(
      page.getByTestId("ActionPopup").getByLabel("Action result"),
    ).toContainText("alice@example.com");
    await page.getByTestId("Popup.close").last().click();

    /* An open stored action keeps its popup but cannot run after its lookup stops matching. */
    await alice
      .getByRole("button", { name: "Stored lookup", exact: true })
      .click();
    const storedPopup = page.getByTestId("ActionPopup");
    const storedRun = storedPopup.getByRole("button", {
      name: "Stored lookup",
      exact: true,
    });
    /* Hidden source fields still control visibility, and live updates restore it. */
    await project.db.users!.update!(
      { name: "Alice" },
      { email: "changed@example.com" },
    );
    for (const name of [
      "Stored lookup",
      "Grouped stored",
      "Single lookup",
      "Row lookup",
    ]) {
      await expect(
        alice.getByRole("button", { name, exact: true }),
      ).toHaveCount(0);
    }
    await expect(storedRun).toBeDisabled();
    await project.db.users!.update!(
      { name: "Alice" },
      { email: "alice@example.com" },
    );
    await expect(
      alice.getByRole("button", { name: "Row lookup", exact: true }),
    ).toBeVisible();
    await expect(storedRun).toBeEnabled();
    await storedPopup.getByTestId("Popup.close").click();

    // A stored action can switch methods; linked changes must refresh the new lookup too.
    await project.db.users!.update!(
      {},
      { action: { text: "Stored lookup", methodName: "filteredEmail" } },
    );
    await project.db.tasks!.update!({ status: "open" }, { status: "closed" });
    for (const name of ["Stored lookup", "Value lookup"]) {
      await expect(
        alice.getByRole("button", { name, exact: true }),
      ).toHaveCount(0);
    }
    await expect(
      alice.getByRole("button", { name: "Row lookup", exact: true }),
    ).toBeVisible();
    await project.db.tasks!.update!({ title: "Open one" }, { status: "open" });
    await expect(
      alice.getByRole("button", { name: "Stored lookup", exact: true }),
    ).toBeVisible();
    await expect(
      alice.getByRole("button", { name: "Value lookup", exact: true }),
    ).toBeVisible();
    await page.reload();
    await expect(
      bob.getByRole("button", { name: "Value lookup", exact: true }),
    ).toHaveCount(0);
    await expect(
      alice.getByRole("button", { name: "Value lookup", exact: true }),
    ).toBeVisible();
  } finally {
    await state.db.windows!.update(
      { id: originalWindow!.id },
      {
        columns: originalWindow!.columns,
        options: originalWindow!.options,
      },
    );
    await project.db.users!.update!(
      { name: "Alice" },
      { email: "alice@example.com" },
    );
    await project.db.users!.update!({}, { action: null, review_action: null });
    await project.db.tasks!.update!(
      { title: { $in: ["Open one", "Open two"] } },
      { status: "open" },
    );
    state.disconnect();
    project.disconnect();
  }
});

test("action columns configure and open row and value lookup functions", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalColumns = configuredColumns;
  try {
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalColumns.filter((c) => !c.nested),
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const alice = users
      .getByTestId("TableBody")
      .getByRole("row")
      .filter({ hasText: "Alice" });

    for (const [methodName, argName, buttonText] of [
      ["inspectUser", "user", "Inspect user"],
      ["inspectEmail", "email", "Inspect email"],
    ] as const) {
      await users.getByTestId("AddColumnMenu").click();
      await page.getByText("Add action column", { exact: true }).click();
      await page.getByTestId("ActionFormat.function").click();
      const functionOptions = page
        .getByTestId("ActionFormat.function")
        .getByTestId("SearchList.List");
      await expect(functionOptions).toBeVisible();
      await expect(functionOptions).not.toContainText("unrelated");
      await functionOptions
        .getByText(`${methodName} (${argName})`, { exact: true })
        .click();
      await page.getByLabel("Button text", { exact: true }).fill(buttonText);
      await page
        .locator('[data-action-property="icon"]')
        .getByRole("button", { name: "Set icon...", exact: true })
        .click();
      await page.getByLabel("Search icons", { exact: true }).fill("Play");
      await page
        .getByTestId("Popup.content")
        .last()
        .locator(".text-ellipsis")
        .filter({ hasText: /^Play$/ })
        .click();
      await page.getByTestId("ActionFormat.variant").click();
      await page
        .getByTestId("SearchList.List")
        .locator('[data-key="outline"]')
        .click();
      /* Header placement can opt out of defaults and then restore inheritance. */
      const placementControls = page.locator(
        '[data-action-property="cardPlacement"]',
      );
      await placementControls
        .getByRole("button", { name: "Use default", exact: true })
        .click();
      await page
        .getByTestId("SearchList.List")
        .locator('[data-key="header"]')
        .click();
      await placementControls
        .getByRole("button", { name: "header", exact: true })
        .click();
      await page
        .getByTestId("SearchList.List")
        .locator('[data-key="body"]')
        .click();
      await placementControls
        .getByRole("button", { name: "Reset selection", exact: true })
        .click();
      await page
        .getByRole("button", { name: "Add action column", exact: true })
        .click();
      const button = alice.getByRole("button", {
        name: buttonText,
        exact: true,
      });
      await expect(button).toHaveClass(/btn-outline/);
      await expect(button.locator("svg")).toHaveCount(1);
      const savedWindow = await state.db.windows!.findOne(usersWindowFilter);
      const savedColumn = savedWindow!.columns?.find(
        (column) => column.label === buttonText,
      );
      const [savedAction] =
        savedColumn?.format?.type === "ActionColumns" ?
          savedColumn.format.params.actions
        : [];
      if (!savedAction || !("methodName" in savedAction)) {
        throw new Error("Expected the saved function action");
      }
      expect(savedAction.methodName).toBe(methodName);
      expect(savedAction.defaultValue?.cardPlacement).toBeUndefined();
      await button.click();
      const form = page.getByTestId("ActionPopup");
      await expect(form).toBeVisible();
      await form.getByRole("button", { name: buttonText, exact: true }).click();
      await expect(form.getByLabel("Action result")).toHaveText(
        argName === "user" ? aliceActionResult() : (
          JSON.stringify({ received: "alice@example.com" }, null, 2)
        ),
      );
      await page.getByTestId("Popup.close").last().click();
    }

    const configuredWindow = await state.db.windows!.findOne(usersWindowFilter);
    await state.db.windows!.update(
      { id: configuredWindow!.id },
      {
        columns: configuredWindow!.columns!.map((column: ColumnConfig) =>
          column.format?.type === "Action" ?
            {
              ...column,
              format: {
                type: "Action",
                params: {
                  methodName: column.format.params.methodName,
                  defaultValue: column.format.params.defaultValue,
                },
              },
            }
          : column,
        ),
      },
    );
    await page.reload();
    await expect(
      alice.getByRole("button", { name: "Inspect user", exact: true }),
    ).toBeVisible();
    await users.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    await expect(
      page
        .getByTestId("SearchList.List")
        .locator("[data-key]")
        .filter({ hasText: "Inspect email" }),
    ).toContainText("Function button");
    await page.getByTestId("Popup.close").last().click();
    await alice
      .getByRole("button", { name: "Inspect email", exact: true })
      .click();
    await page
      .getByTestId("ActionPopup")
      .getByRole("button", { name: "Inspect email", exact: true })
      .click();
    await expect(
      page.getByTestId("ActionPopup").getByLabel("Action result"),
    ).toContainText("alice@example.com");
    await page.getByTestId("Popup.close").last().click();

    const emailHeader = users
      .getByRole("columnheader")
      .filter({ hasText: "Inspect email" });
    await emailHeader.click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    await page.getByLabel("Button text", { exact: true }).fill("Check email");
    await page.getByTestId("Popup.close").last().click();
    await expect(
      alice.getByRole("button", { name: "Check email", exact: true }),
    ).toBeVisible();
    await emailHeader.click({ button: "right" });
    await page.getByText("Remove action column", { exact: true }).click();
    await expect(
      alice.getByRole("button", { name: "Check email", exact: true }),
    ).toHaveCount(0);

    // Tables without a relevant lookup still expose the disabled menu item.
    const windowId = await users.getAttribute("data-box-id");
    expect(windowId).toBeTruthy();
    await state.db.windows!.update(
      { id: windowId! },
      { table_name: "tasks", columns: null },
    );
    await page.reload();
    const tasks = page.locator(`[data-box-id="${windowId}"]`);
    await expect(
      tasks.getByRole("columnheader", { name: "Title", exact: true }),
    ).toBeVisible();
    await tasks.getByTestId("AddColumnMenu").click();
    const actionItem = page
      .getByTestId("SearchList.List")
      .locator('[data-key="Action"]');
    await expect(actionItem).toHaveAttribute(
      "title",
      "No functions have a RowLookup or ValueLookup for this table",
    );
    await expect(actionItem).toHaveAttribute("aria-disabled", "true");
    await state.db.windows!.update({ id: windowId! }, { table_name: "users" });
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalColumns,
    });
    await state.db.windows!.update(
      { table_name: "tasks" },
      { table_name: "users", columns: originalColumns },
    );
    state.disconnect();
  }
});

test("CLI action columns validate bindings and conditions before publishing", async () => {
  const sourcePath = `${configPath}/index.js`;
  const originalSource = readFileSync(sourcePath, "utf8");
  const invalidActions = [
    {
      params: { methodName: "inspectUser", mustConfirm: true },
      message: "mustConfirm",
    },
    {
      params: { methodName: "missingAction" },
      message: 'Action function "missingAction" is not available',
    },
    {
      params: { methodName: "inspectUser", argName: "missing" },
      message: 'named "missing"',
    },
    {
      params: { methodName: "unrelated" },
      message: "needs a RowLookup or ValueLookup",
    },
    { params: { methodName: "ambiguousUser" }, message: "specify argName" },
    {
      params: {
        methodName: "inspectUser",
        conditions: [{ filter: { name: "Alice" }, value: {} }],
      },
      message: "validation_action",
    },
    {
      params: {
        methodName: "inspectUser",
        conditions: [{ filter: { $and: ["Alice"] }, value: {} }],
      },
      message: "validation_action",
    },
    {
      params: {
        methodName: "inspectUser",
        conditions: [
          {
            filter: { $and: [{ fieldName: "missing", type: "=", value: 1 }] },
            value: {},
          },
        ],
      },
      message: "invalid action conditions",
    },
  ];
  const sync = () => deployment.syncSchema();
  try {
    /* Both values of runImmediately are invalid on job controls, even without params. */
    writeFileSync(
      sourcePath,
      originalSource + getEditableTargetControl({ runImmediately: true }),
    );
    await expect(sync()).rejects.toMatchObject({
      message: expect.stringMatching(
        /startTargetJob.*runImmediately.*mustConfirm/,
      ),
    });
    const invalidJobColumn = {
      format: {
        type: "Action",
        params: { methodName: "rerunTargetJob", runImmediately: false },
      },
    } satisfies Pick<ColumnConfig, "format">;
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options.action_jobs = {
          columns: { rerun: ${JSON.stringify(invalidJobColumn)} }
        };`,
    );
    await expect(sync()).rejects.toMatchObject({
      error: expect.stringMatching(
        /columns.rerun.*runImmediately.*mustConfirm/,
      ),
    });
    for (const { params, message } of invalidActions) {
      writeFileSync(
        sourcePath,
        originalSource +
          `
module.exports.workspaces[0].windows[0].columns.push(${JSON.stringify({
            name: "validation_action",
            show: true,
            format: { type: "Action", params },
          })});`,
      );
      await expect(sync()).rejects.toMatchObject({
        error: expect.stringContaining(message),
      });
    }
    for (const columns of [
      {
        invalid_job: {
          renderAs: {
            type: "ActionColumns",
            params: { actions: [{ methodsForJobColumn: "missing_job_id" }] },
          },
        },
      },
      {
        invalid_action: {
          format: { type: "Action", params: { methodName: "missingFunction" } },
        },
      },
      {
        invalid_link: {
          nested: {
            path: [{ table: "tasks", on: [{ id: "user_id" }] }],
            columns: [
              {
                name: "invalid_action",
                format: {
                  type: "Action",
                  params: { methodName: "missingFunction" },
                },
              },
            ],
          },
        },
      },
    ]) {
      writeFileSync(
        sourcePath,
        originalSource +
          `\nmodule.exports.connection.table_options.users.columns = ${JSON.stringify(columns)};`,
      );
      await expect(sync()).rejects.toMatchObject({
        error: expect.stringContaining("table_options.users.columns.invalid_"),
      });
    }
    writeFileSync(
      sourcePath,
      originalSource +
        `\nmodule.exports.connection.table_options.users.referenceDisplay = ${JSON.stringify(
          {
            columns: [
              {
                name: "name",
                format: {
                  type: "Action",
                  params: { methodName: "missingFunction" },
                },
              },
            ],
          },
        )};`,
    );
    await expect(sync()).rejects.toMatchObject({
      error: expect.stringContaining(
        "table_options.users.referenceDisplay.columns.name",
      ),
    });
    for (const display of [
      { action: { defaultValue: { color: "invalid" } } },
      { action: { job: { runningText: "Running" } } },
      {
        action: {
          conditions: [
            {
              filter: { $and: [{ fieldName: "missing", type: "=", value: 1 }] },
              value: {},
            },
          ],
        },
      },
    ]) {
      writeFileSync(
        sourcePath,
        originalSource +
          `\nmodule.exports.functions.admins.functions.inspectUser.display = ${JSON.stringify(display)};`,
      );
      await expect(sync()).rejects.toMatchObject({
        error: expect.stringContaining(
          "functions.admins.functions.inspectUser.display",
        ),
      });
    }
    /* Stored actions with extra inputs remain publishable because they use a form. */
    writeFileSync(
      sourcePath,
      originalSource +
        `
module.exports.tableConfig.users.columns.review_action = ${JSON.stringify(createActionColumn("reviewUserWithNote", { text: "Review" }))};`,
    );
    const { project: storedActionProject } = await sync();
    expect(storedActionProject.methods!.reviewUserWithNote).toBeDefined();
    storedActionProject.disconnect();
    writeFileSync(
      sourcePath,
      originalSource +
        `
module.exports.workspaces[0].windows[0].columns.push(${JSON.stringify({
          name: "validation_actions",
          show: true,
          format: {
            type: "ActionColumns",
            params: {
              actions: [
                {
                  methodName: "inspectUser",
                  defaultValue: { text: "Inspect" },
                },
                {
                  methodName: "ambiguousUser",
                  argName: "user",
                  defaultValue: { text: "Inspect user" },
                },
                {
                  methodName: "reviewUserWithNote",
                  defaultValue: { text: "Review" },
                  conditions: [
                    {
                      filter: {
                        $or: [
                          {
                            $and: [
                              { fieldName: "name", type: "=", value: "Alice" },
                            ],
                          },
                        ],
                      },
                      value: { text: "Review Alice" },
                    },
                  ],
                },
              ],
            },
          },
        })});`,
    );
    const { project } = await sync();
    expect(project.methods!.reviewUserWithNote).toBeDefined();
    project.disconnect();
  } finally {
    writeFileSync(sourcePath, originalSource);
    await sync();
  }
});

test("action columns compute button properties with CASE and linked conditions", async ({
  page,
}) => {
  const state = await deployment.connectStateAs("admin");
  const project = await deployment.connectProjectAs("admin");
  const originalColumns = configuredColumns;
  const originalWindow = await state.db.windows!.findOne(usersWindowFilter);
  const originalAliceAction = await project.db.users!.findOne!(
    { name: "Alice" },
    { select: ["action"] },
  );
  const isAlice = {
    $and: [{ fieldName: "name", type: "=" as const, value: "Alice" }],
  };
  const taskPath = [{ table: "tasks", on: [{ id: "user_id" }] }];
  const action = {
    name: "dynamic_action",
    label: "Dynamic action",
    show: true,
    format: {
      type: "Action",
      params: {
        methodName: "inspectUser",
        conditions: [
          {
            filter: isAlice,
            value: {
              text: "Review Alice",
              icon: "Check",
              variant: "outline",
              color: "green",
            },
          },
          {
            filter: isAlice,
            value: {
              text: "Must not override the first match",
              color: "danger",
              isLoading: true,
            },
          },
          {
            filter: { $and: [{ fieldName: "name", type: "=", value: "Bob" }] },
            value: {
              text: "Inspect user",
              variant: "faded",
              color: "warn",
              disabledInfo: "Bob is unavailable",
            },
          },
        ],
        defaultValue: {
          text: "Inspect user",
          icon: "Play",
          variant: "faded",
          color: "warn",
          disabledInfo: "Waiting for a matching condition",
          isLoading: true,
        },
      },
    },
  } satisfies ColumnConfig;
  const columns = [...originalColumns.filter((c) => !c.nested), action];
  try {
    /* RowLookup must send only the key, even with stored JSONB state. */
    await project.db.users!.update!(
      { name: "Alice" },
      { action: { text: "Ready" } },
    );
    await project.db.users!.insert!({
      name: "No tasks",
      email: "no-tasks@example.com",
    });
    await state.db.windows!.update(usersWindowFilter, {
      columns,
      options: {
        ...originalWindow!.options,
        refresh: {
          type: "Realtime",
          intervalSeconds: 10,
          throttleSeconds: 0,
        },
      },
    });
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(
      `${deployment.dashboardUrl}?workspaceId=${originalWindow!.workspace_id}`,
    );
    const users = page.locator('[data-table-name="users"]');
    const rows = users.getByTestId("TableBody").getByRole("row");
    const alice = rows.filter({
      has: page.getByRole("cell", { name: "Alice", exact: true }),
    });
    const bob = rows.filter({ hasText: "Bob" });
    const button = alice.getByRole("button", {
      name: "Review Alice",
      exact: true,
    });
    /* A matching CASE branch replaces the fallback disabled/loading state. */
    await expect(button).toBeEnabled();
    await expect(button).not.toHaveAttribute("aria-busy", "true");
    await expect(button).toHaveClass(/btn-outline/);
    await expect(button).toHaveClass(/btn-color-green/);
    await expect(button.locator("svg")).toHaveCount(1);
    const bobButton = bob.getByRole("button", {
      name: "Inspect user",
      exact: true,
    });
    await expect(bobButton).toHaveClass(/btn-faded/);
    await expect(bobButton).toHaveClass(/btn-color-warn/);
    await expect(bobButton).toHaveAttribute("aria-disabled", "true");
    await expect(bobButton).toHaveAttribute("title", "Bob is unavailable");
    await expect(bobButton).not.toHaveAttribute("aria-busy", "true");
    /* Rows matching no CASE branch retain the fallback disabled/loading state. */
    const noTasks = rows
      .filter({ hasText: "No tasks" })
      .getByRole("button", { name: "Inspect user", exact: true });
    await expect(noTasks).toHaveClass(/btn-color-warn/);
    await expect(noTasks).toBeDisabled();
    await expect(noTasks).toHaveAttribute("aria-busy", "true");

    await button.click();
    await page
      .getByTestId("ActionPopup")
      .getByRole("button", { name: "Review Alice", exact: true })
      .click();
    await expect(
      page.getByTestId("ActionPopup").getByLabel("Action result"),
    ).toHaveText(aliceActionResult());
    await page.getByTestId("Popup.close").last().click();

    // Editing preserves the join and condition configuration.
    await users
      .getByRole("columnheader")
      .filter({ hasText: "Dynamic action" })
      .click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    const stateEditor = page.locator("[data-action-case]");
    await stateEditor.locator("summary").click();
    await expect(stateEditor.getByTestId("RenderFilter.edit")).toHaveText([
      "When (1)",
      "When (2)",
      "When (3)",
    ]);
    await stateEditor
      .getByRole("button", { name: "Add condition", exact: true })
      .click();
    await stateEditor.getByTestId("RenderFilter.edit").last().click();
    await page
      .getByTestId("GroupedFilterControl")
      .getByTestId("SmartAddFilter")
      .click();
    await page
      .getByTestId("SearchList.List")
      .locator('[data-key="name"]')
      .last()
      .click();
    await page.getByTestId("FilterWrapper.typeSelect").click();
    await page.getByTestId("SearchList.List").locator('[data-key="="]').click();
    await page
      .getByTestId("FilterWrapper")
      .locator('.SmartSearch input[type="text"]')
      .fill("No tasks");
    await page.locator('[data-label="No tasks"]').last().click();
    await page.getByTestId("RenderFilter.done").click();
    await stateEditor
      .getByLabel("Button text", { exact: true })
      .last()
      .fill("Inspect no tasks");
    await page.getByTestId("Popup.close").last().click();
    await expect(
      rows
        .filter({ hasText: "No tasks" })
        .getByRole("button", { name: "Inspect no tasks", exact: true }),
    ).toBeVisible();

    const linkedAction = {
      ...action,
      format: {
        ...action.format,
        params: {
          methodName: "inspectUser",
          argName: "user",
          joinPath: taskPath,
          conditions: [
            {
              filter: {
                $and: [{ fieldName: "status", type: "=", value: "processing" }],
              },
              value: { text: "Review Alice", color: "danger", isLoading: true },
            },
            {
              filter: {
                $and: [{ fieldName: "status", type: "=", value: "open" }],
              },
              value: {
                text: "Review Alice",
                color: "green",
                variant: "outline",
              },
            },
          ],
          defaultValue: { text: "Review Alice", color: "warn" },
        },
      },
    } satisfies ColumnConfig;
    await state.db.windows!.update(usersWindowFilter, {
      columns: [...columns.slice(0, -1), linkedAction],
    });
    await expect(button).toHaveClass(/btn-color-green/);
    // One CASE refreshes the whole state when a linked row changes.
    await project.db.tasks!.update!(
      { title: "Open one" },
      { status: "processing" },
    );
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button).not.toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveClass(/btn-color-danger/);
    await expect(button).toHaveClass(/btn-filled/);
    await button.click();
    await page
      .getByTestId("ActionPopup")
      .getByRole("button", { name: "Review Alice", exact: true })
      .click();
    await expect(
      page.getByTestId("ActionPopup").getByLabel("Action result"),
    ).toHaveText(aliceActionResult());
    await page.getByTestId("Popup.close").last().click();
    await state.db.windows!.update(usersWindowFilter, {
      columns: [
        ...columns.slice(0, -1),
        {
          ...linkedAction,
          format: {
            ...linkedAction.format,
            params: {
              ...linkedAction.format.params,
              conditions: linkedAction.format.params.conditions.map(
                (condition, index) =>
                  index ? condition : (
                    {
                      ...condition,
                      value: {
                        ...condition.value,
                        disabledInfo: "Processing",
                      },
                    }
                  ),
              ),
            },
          },
        },
      ],
    });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAttribute("title", "Processing");
    await project.db.tasks!.update!(
      { title: "Open one" },
      { status: "closed" },
    );
    await project.db.tasks!.update!(
      { title: "Open two" },
      { status: "closed" },
    );
    await expect(button).not.toHaveAttribute("aria-busy", "true");
    await expect(button).toHaveClass(/btn-color-warn/);
    await expect(
      rows
        .filter({ hasText: "No tasks" })
        .getByRole("button", { name: "Review Alice", exact: true }),
    ).toHaveClass(/btn-color-warn/);
    await users
      .getByRole("columnheader")
      .filter({ hasText: "Dynamic action" })
      .click({ button: "right" });
    await page.getByText("Render as", { exact: true }).click();
    await stateEditor.locator("summary").click();
    await expect(stateEditor.getByTestId("JoinPathSelectorV2")).toContainText(
      "Tasks",
    );
    await expect(stateEditor.getByTestId("RenderFilter.edit")).toHaveText([
      "When (1)",
      "When (2)",
    ]);
    await page.getByTestId("Popup.close").last().click();

    const iconOnly = {
      ...action,
      format: {
        ...action.format,
        params: {
          ...action.format.params,
          conditions: [],
          defaultValue: { icon: "Play" },
        },
      },
    };
    await state.db.windows!.update(usersWindowFilter, {
      columns: [...columns.slice(0, -1), iconOnly],
    });
    const iconButton = alice.getByRole("button", {
      name: "inspectUser",
      exact: true,
    });
    await expect(iconButton).toHaveText("");
    await expect(iconButton.locator("svg")).toHaveCount(1);
    await page.reload();
    await expect(iconButton).toHaveText("");
  } finally {
    await state.db.windows!.update(usersWindowFilter, {
      columns: originalColumns,
      options: originalWindow!.options,
    });
    await project.db.tasks!.update!(
      { title: { $in: ["Open one", "Open two"] } },
      { status: "open" },
    );
    await project.db.users!.delete!({ email: "no-tasks@example.com" });
    await project.db.users!.update!(
      { name: "Alice" },
      { action: originalAliceAction?.action ?? null },
    );
    state.disconnect();
    project.disconnect();
  }
});
