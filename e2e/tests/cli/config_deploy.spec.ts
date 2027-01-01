import { envNames } from "../../../common/envNames";
import { expect, test } from "../utils/fixtures";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { USERS } from "utils/constants";
import * as pg from "pg";

import {
  login,
  openTable,
  setOrAddWorkspace,
  type PageWIds,
} from "../utils/utils";
import { getDataKey } from "Testing";
import { sidKeyName } from "../../../common/authTypesAndConstants";
import { CONFIG_TEST } from "../configTest/constants";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import type {
  SchemaConfig,
  SchemaConfigDatabase,
} from "../../../server/dist/server/src/schemaConfig";
import { CHANNELS, SQL_COMMAND_TABLE_METHODS } from "prostgles-types";
import type {
  DetailedFilter,
  DetailedJoinedFilter,
  GroupedDetailedFilter,
} from "../../../common/filterUtils";
import { createConfigTestProject } from "../utils/createConfigTestProject";

test("checkFilterDetailed works with grouped existsJoined", async ({
  page,
}) => {
  let sessionId = "";
  let memberId = "";
  const membershipFilter = {
    $and: [
      {
        type: "$existsJoined",
        path: [
          {
            table: "memberships",
            on: [{ project_id: "project_id", discipline_id: "discipline_id" }],
          },
        ],
        filter: {
          $and: [
            {
              fieldName: "user_id",
              type: "=",
              contextValue: { objectName: "user", objectPropertyName: "id" },
            },
            {
              $or: [
                {
                  fieldName: "role",
                  type: "$in",
                  value: ["contributor", "reviewer"],
                },
                { fieldName: "role", type: "=", value: "manager" },
              ],
            },
          ],
        },
      },
    ],
  } satisfies GroupedDetailedFilter;
  const configPath = createConfigTestProject({
    id: "joined-permissions-e2e",
    connection: {
      table_options: {
        records: { label: "Project records", icon: "FileDocumentOutline" },
        memberships: {
          label: "Project members",
          columns: { user_id: { label: "Member" } },
        },
      },
    },
    joins: [
      {
        tables: ["records", "memberships"],
        on: [{ project_id: "project_id", discipline_id: "discipline_id" }],
      },
    ],
    tableConfig: {
      memberships: {
        columns: {
          id: "serial PRIMARY KEY",
          project_id: "integer NOT NULL",
          discipline_id: "integer NOT NULL",
          user_id: "text NOT NULL",
          role: "text NOT NULL",
        },
      },
      records: {
        columns: {
          id: "serial PRIMARY KEY",
          project_id: "integer NOT NULL",
          discipline_id: "integer NOT NULL",
          value: "text NOT NULL",
        },
      },
    },
    accessControl: [
      {
        userTypes: ["default"],
        dbPermissions: {
          type: "Custom",
          customTables: [
            { tableName: "memberships", select: { fields: "*" } },
            {
              tableName: "records",
              select: { fields: "*", forcedFilterDetailed: membershipFilter },
              insert: { fields: "*", checkFilterDetailed: membershipFilter },
              update: {
                fields: "*",
                forcedFilterDetailed: membershipFilter,
                checkFilterDetailed: membershipFilter,
              },
              delete: {
                filterFields: "*",
                forcedFilterDetailed: membershipFilter,
              },
            },
          ],
        },
      },
    ],
  });
  const deployment = await createTestDeployment({
    configPath,
    configId: "joined-permissions-e2e",
    projectRole: "owner",
    separateProjectCluster: true,
    logPath: test.info().outputPath("joined-permissions-server.log"),
    users: [
      { key: "admin", type: "admin" },
      { key: "default", username: "member@example.com", type: "default" },
      { key: "public", type: "public" },
    ],
    seed: async ({ projectDatabase, stateDatabase }) => {
      const {
        rows: [session],
      } = await stateDatabase.query(
        "SELECT id FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'admin')",
      );
      sessionId = session.id;
      const {
        rows: [user],
      } = await stateDatabase.query(
        "SELECT id FROM users WHERE username = $1",
        ["member@example.com"],
      );
      memberId = user.id;
      await projectDatabase.query(
        `INSERT INTO memberships (project_id, discipline_id, user_id, role) VALUES
        (1, 1, $1, 'viewer'), (1, 1, 'another-user', 'manager'),
        (1, 2, $1, 'contributor'), (2, 1, $1, 'reviewer'), (2, 2, $1, 'manager')`,
        [user.id],
      );
      await projectDatabase.query(
        "INSERT INTO records (project_id, discipline_id, value) VALUES (1, 1, 'protected'), (1, 2, 'editable')",
      );
    },
  });
  try {
    const state = await deployment.connectStateAs("admin");
    /*
     * Reproduce two dashboards creating the default workspace at once: intercept
     * this dashboard's insert after its count returned zero, create the same
     * workspace through a second connection, then forward the original insert.
     * Verify onConflict: "DoNothing" lets the dashboard load with one workspace.
     */
    let concurrentWorkspaceCreation: Promise<unknown> | undefined;
    await page.routeWebSocket(
      (url) => url.pathname.startsWith("/ws-api-dbs"),
      (socket) => {
        const server = socket.connectToServer();
        socket.onMessage(async (message) => {
          if (typeof message === "string" && message.startsWith("42")) {
            const [channel, request] = JSON.parse(
              message.slice(message.indexOf("[")),
            );
            if (
              channel === CHANNELS._preffix &&
              request.tableName === "workspaces" &&
              request.command === "insert"
            ) {
              /* Another dashboard creates the workspace after this one's count. */
              concurrentWorkspaceCreation ??= state.db.workspaces!.insert(
                request.param1,
              );
              await concurrentWorkspaceCreation;
            }
          }
          server.send(message);
        });
      },
    );
    await page
      .context()
      .addCookies([
        { name: sidKeyName, value: sessionId, url: deployment.endpoint },
      ]);
    await page.goto(deployment.endpoint);
    await page
      .locator('[data-key="joined-permissions-e2e"]')
      .getByTestId("Connection.openConnection")
      .click();
    await openTable(page, "records", true);
    expect(concurrentWorkspaceCreation).toBeDefined();
    expect(await state.db.workspaces!.find({ name: "default" })).toHaveLength(
      1,
    );
    const accessRules = await state.db.access_control!.find({});
    expect(accessRules).toHaveLength(1);
    const accessRule = accessRules[0]!;
    expect(accessRule.dbPermissions).toMatchObject({
      type: "Custom",
      customTables: [{ tableName: "memberships" }, { tableName: "records" }],
    });
    await state.db.access_control!.update(
      { id: accessRule.id },
      { llm_budget: { amount_usd: 1.23, interval: "2 hours" } },
    );
    expect(
      await state.db.access_control!.findOne({ id: accessRule.id }),
    ).toMatchObject({ llm_budget: { amount_usd: 1.23, interval: "2 hours" } });
    await state.db.access_control!.update(
      { id: accessRule.id },
      { llm_budget: accessRule.llm_budget },
    );
    const windowFilter = {
      ...membershipFilter.$and[0]!,
      filter: {
        $and: [
          { fieldName: "user_id", type: "=", value: memberId },
          {
            $or: [
              { fieldName: "role", type: "=", value: "contributor" },
              { fieldName: "role", type: "=", value: "reviewer" },
            ],
          },
        ],
      } satisfies GroupedDetailedFilter,
    } satisfies DetailedFilter;
    await state.db.windows!.update(
      { table_name: "records" },
      { filter: [windowFilter], options: { showFilters: true } },
    );
    const joined = page.getByTestId("JoinedFilterControl");
    await expect(joined).toBeVisible();
    await expect(joined.getByTestId("FilterWrapper")).toHaveCount(3);
    await expect(joined.locator(".SmartFilter")).toHaveCount(0);
    const groups = joined.getByTestId("GroupedFilterControl");
    await expect(groups).toHaveCount(2);
    await expect(
      groups.nth(1).getByRole("button", { name: "or", exact: true }),
    ).toHaveText("or");
    const collapseJoined = joined.getByTitle(
      "Expand/collapse joined conditions",
    );
    await expect(collapseJoined).toHaveText("Project members");
    const disableFilter = joined.getByTitle("Disable filter", { exact: true });
    await expect(disableFilter).toHaveCount(4);
    await expect(joined.getByTitle("Delete joined filter")).toBeVisible();
    await expect(joined.locator(".Select")).toHaveCount(4);

    /* Enabling direct or nested children enables their join; disabling does not. */
    const childFilters = joined.getByTestId("FilterWrapper");
    for (const childFilter of [childFilters.first(), childFilters.last()]) {
      await joined
        .locator(".JoinedFilterControl_Header")
        .getByTitle("Disable filter", { exact: true })
        .click();
      await childFilter.getByTitle("Disable filter", { exact: true }).click();
      await expect(joined).toHaveAttribute("data-filter-disabled", "true");
      await childFilter.getByTitle("Enable filter", { exact: true }).click();
      await expect(joined).not.toHaveAttribute("data-filter-disabled");
    }
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne({
          table_name: "records",
        });
        return window?.filter[0];
      })
      .toMatchObject({
        disabled: false,
        filter: {
          $and: [{ disabled: false }, { $or: [{}, { disabled: false }] }],
        },
      });
    await collapseJoined.click();
    const summaries = page
      .locator('[data-table-name="records"]')
      .locator(".FilterWrapper_MinimisedRoot");
    await expect(summaries).toHaveCount(3);
    await expect(joined.getByTestId("FilterWrapper")).toHaveCount(0);
    await expect(summaries.nth(1)).toContainText('"contributor"');
    await expect(summaries.nth(1).locator(".FilterWrapper_Type")).toHaveText(
      "=",
    );
    await expect(disableFilter).toHaveCount(1);
    await expect(joined.getByTitle("Delete joined filter")).toHaveCount(0);
    await expect(
      joined.getByTitle("Delete group", { exact: true }),
    ).toHaveCount(0);
    await expect(joined.locator(".Select")).toHaveCount(0);
    await expect(
      joined.getByRole("button", { name: "and", exact: true }),
    ).toHaveCount(0);
    await expect(
      joined.getByRole("button", { name: "or", exact: true }),
    ).toHaveCount(0);
    expect(
      await joined.evaluate((el) => getComputedStyle(el).borderRadius),
    ).toBe(
      await summaries
        .first()
        .evaluate((el) => getComputedStyle(el).borderRadius),
    );
    await disableFilter.click();
    const enableFilter = joined.getByTitle("Enable filter", { exact: true });
    await expect(enableFilter).toHaveCount(1);
    await enableFilter.click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne({
          table_name: "records",
        });
        return window?.filter[0];
      })
      .toMatchObject({ disabled: false });
    const minimisedFilters: DetailedJoinedFilter["filter"][] = [
      { fieldName: "user_id", type: "=", value: memberId },
      { $and: windowFilter.filter.$and.slice(0, 1) },
      { $or: windowFilter.filter.$and.slice(0, 1) },
      {
        $and: [
          windowFilter.filter.$and[0]!,
          { fieldName: "role", type: "=", value: "contributor" },
        ],
      },
    ];
    for (const filter of minimisedFilters) {
      await state.db.windows!.update(
        { table_name: "records" },
        { filter: [{ ...windowFilter, filter, minimised: true }] },
      );
      await page.reload();
      const conditionCount =
        "fieldName" in filter ? 1
        : "$and" in filter ? filter.$and.length
        : filter.$or.length;
      await expect(summaries).toHaveCount(conditionCount);
      await expect(joined.getByTitle("Combine conditions")).toHaveCount(0);
      if (conditionCount === 1) {
        /* Single joined conditions use the simple editor in both display modes. */
        await expect(joined).toHaveCount(0);
        await expect(
          summaries.getByTestId("FilterWrapper_FieldName"),
        ).toHaveText("Project members.Member");
        await expect(
          summaries.getByRole("img", { name: "exists", exact: true }),
        ).toBeVisible();
        await summaries.click();
        const singleFilter = page
          .locator('[data-table-name="records"]')
          .getByTestId("FilterWrapper");
        await expect(joined).toHaveCount(0);
        await expect(
          singleFilter.getByTestId("FilterWrapper_Field"),
        ).toHaveText("Project members.Member");
        await singleFilter
          .getByTitle("Disable filter", { exact: true })
          .click();
        await singleFilter.getByTitle("Enable filter", { exact: true }).click();
        await singleFilter.getByTestId("FilterWrapper_Field").click();
        await expect
          .poll(async () => {
            const window = await state.db.windows!.findOne({
              table_name: "records",
            });
            return window?.filter[0];
          })
          .toMatchObject({
            ...windowFilter,
            filter,
            minimised: true,
            disabled: false,
          });
        await state.db.windows!.update(
          { table_name: "records" },
          {
            filter: [
              {
                ...windowFilter,
                type: "$notExistsJoined",
                filter,
                minimised: true,
              },
            ],
          },
        );
        await expect(
          summaries.getByRole("img", { name: "not exists", exact: true }),
        ).toBeVisible();
        await summaries.click();
        await expect(singleFilter).toBeVisible();
        await expect(singleFilter.getByTitle("Delete filter")).toBeVisible();
        await expect(
          singleFilter.getByTitle("Add condition or group"),
        ).toBeVisible();
      }
    }
    await state.db.windows!.update(
      { table_name: "records" },
      { filter: [{ ...windowFilter, minimised: true }] },
    );
    await page.reload();
    await expect(summaries).toHaveCount(3);
    await summaries.nth(1).click();
    await expect(joined.getByTestId("FilterWrapper")).toHaveCount(3);
    await expect(disableFilter).toHaveCount(4);
    await expect(joined.getByTitle("Delete joined filter")).toBeVisible();
    await expect(joined.locator(".Select")).toHaveCount(4);
    await joined
      .getByRole("button", { name: "Add group", exact: true })
      .last()
      .click();
    await expect(groups).toHaveCount(3);
    await joined
      .getByRole("button", { name: "Delete group", exact: true })
      .last()
      .click();
    await expect(groups).toHaveCount(2);
    const roleFilter = joined
      .getByTestId("FilterWrapper")
      .filter({ has: page.locator('input[value="reviewer"]') });
    await roleFilter.locator("input").fill("manager");
    await page.getByRole("option", { name: "manager", exact: true }).click();
    await expect
      .poll(async () => {
        const window = await state.db.windows!.findOne({
          table_name: "records",
        });
        return JSON.stringify(window?.filter);
      })
      .toContain('"manager"');
    await page.reload();
    await expect(joined).toBeVisible();
    await expect(joined.locator('input[value="manager"]')).toBeVisible();
    await expect(groups).toHaveCount(2);
    const admin = await deployment.connectProjectAs("admin");
    expect(await admin.db.records!.find!({ value: "protected" })).toHaveLength(
      1,
    );
    admin.disconnect();
    await expect(deployment.connectProjectAs("public")).rejects.toBeTruthy();
    const { db, socket } = await deployment.connectProjectAs("default");
    const records = db.records!;
    expect(await records.find!({})).toMatchObject([{ value: "editable" }]);
    await expect(
      records.insert!({ project_id: 1, discipline_id: 1, value: "denied" }),
    ).rejects.toBeDefined();
    await expect(
      records.insert!({
        project_id: 3,
        discipline_id: 2,
        value: "wrong project",
      }),
    ).rejects.toBeDefined();
    await expect(
      records.insert!({
        project_id: 2,
        discipline_id: 3,
        value: "wrong discipline",
      }),
    ).rejects.toBeDefined();
    for (const [project_id, discipline_id] of [
      [1, 2],
      [2, 1],
      [2, 2],
    ]) {
      await records.insert!({ project_id, discipline_id, value: "allowed" });
    }
    await records.update!({ value: "editable" }, { value: "updated" });
    await expect(
      records.update!({ value: "updated" }, { discipline_id: 1 }),
    ).rejects.toBeDefined();
    expect(await records.find!({ value: "updated" })).toHaveLength(1);
    expect(
      await records.update!(
        { value: "protected" },
        { value: "stolen" },
        { returning: "*" },
      ),
    ).toEqual([]);
    expect(
      await records.delete!({ value: "protected" }, { returning: "*" }),
    ).toEqual([]);
    let liveValues: unknown[] = [];
    const subscription = await records.subscribe!({}, {}, (rows) => {
      liveValues = rows.map((row) => row.value);
    });
    await expect.poll(() => liveValues).toContain("updated");
    expect(liveValues).not.toContain("protected");
    await subscription.unsubscribe();
    await page.getByTestId("dashboard.goToConnConfig").click();
    await page.getByTestId("config.ac").click();
    await expect(page.locator(".ExistingAccessRules_Item")).toHaveCount(1);
    await expect(
      page.locator(".ExistingAccessRules_Item_Header"),
    ).toContainText("default");
    await expect(
      page.getByText("This is a CLI app.", { exact: false }),
    ).toBeVisible();
    await page.locator(".ExistingAccessRules_Item_Header").click();
    await test.step("Context filters preview and validate using the rule's user", async () => {
      const selectRule = page
        .locator(getDataKey("records"))
        .getByTestId("selectRuleAdvanced");
      await selectRule.click();
      /* Table metadata and header navigation stay consistent across sections. */
      const rulePopup = page.getByRole("dialog").filter({
        has: page.getByTestId("TablePermissionControls.close"),
      });
      const ruleHeader = rulePopup.getByTestId("Popup.header");
      await expect(
        ruleHeader.getByRole("heading", {
          name: "Project records",
          exact: true,
        }),
      ).toBeVisible();
      const popupWidth = await rulePopup.evaluate(
        (element) => getComputedStyle(element).width,
      );
      for (const section of ["Insert", "Update", "Delete", "Sync", "Select"]) {
        await ruleHeader
          .getByRole("button", { name: section, exact: true })
          .click();
        await expect(rulePopup).toHaveCSS("width", popupWidth);
      }
      const filteredRows = page
        .getByTestId("ForcedFilterControl")
        .getByRole("button", { name: "4 rows", exact: true });
      await expect(filteredRows).toBeVisible();
      await filteredRows.click();
      await expect(page.getByText("4 records", { exact: true })).toBeVisible();
      await page.getByTestId("Popup.close").last().click();

      const contextSelector = rulePopup
        .getByTestId("ForcedFilterControl")
        .locator(getDataKey("user_id"))
        .getByTestId("ContextDataSelector");
      await expect(contextSelector).toHaveText("{{user.id}}");
      await contextSelector.click();
      await page.locator(getDataKey("user.username")).click();
      await expect(
        page.getByTestId("ForcedFilterControl").getByRole("button", {
          name: "0 rows",
          exact: true,
        }),
      ).toBeVisible();
      await expect(page.locator(".FilterWrapper_Error")).toHaveCount(0);
      await contextSelector.click();
      await page.locator(getDataKey("user.id")).click();
      await expect(filteredRows).toBeVisible();
      await page.getByTestId("TablePermissionControls.close").click();
      await selectRule.click();
      await expect(contextSelector).toHaveText("{{user.id}}");
      await expect(filteredRows).toBeVisible();
      await page.getByTestId("TablePermissionControls.close").click();
    });
    await page
      .getByTestId("config.ac.edit.type")
      .getByRole("button", { name: "Run SQL", exact: true })
      .click();
    await page.getByRole("checkbox", { name: "Run SQL", exact: true }).check();
    await page.getByTestId("config.ac.save").click();
    await expect(
      page.getByText("Rule updated!", { exact: true }),
    ).toBeVisible();
    await expect.poll(() => socket.connected).toBe(false);
    const sqlClient = await deployment.connectProjectAs("default");
    try {
      expect(
        await sqlClient.db.records!.find!({ value: "protected" }),
      ).toHaveLength(1);
      expect(
        await sqlClient.sql!("SELECT 42", {}, { returnType: "value" }),
      ).toBe(42);
    } finally {
      sqlClient.disconnect();
    }
    const connection = await state.db.connections!.findOne({
      name: "joined-permissions-e2e",
    });
    const config = JSON.parse(
      readFileSync(join(configPath, "index.js"), "utf8")
        .replace("module.exports = ", "")
        .slice(0, -1),
    );
    const workspace = await state.db.workspaces!.insert(
      {
        name: "Shared records",
        connection_id: connection!.id,
        user_id: (await state.db.users!.findOne({ username: "admin" }))!.id,
        published: true,
      },
      { returning: "*" },
    );
    const method = await state.db.published_methods!.insert(
      {
        name: "sharedRecordCount",
        connection_id: connection!.id,
        run: "exports.run = async () => 42;",
      },
      { returning: "*" },
    );
    for (const permissions of [
      accessRule.dbPermissions,
      { type: "Run SQL", allowSQL: true },
      undefined,
    ]) {
      writeFileSync(
        join(configPath, "index.js"),
        `module.exports = ${JSON.stringify({
          ...config,
          accessControl: permissions && [
            {
              userTypes: ["default"],
              dbPermissions: permissions,
              dbsPermissions: {
                viewPublishedWorkspaces: { workspaceNames: ["Shared records"] },
              },
              publishedMethods: ["sharedRecordCount"],
            },
            {
              userTypes: ["public"],
              dbPermissions: {
                type: "Custom",
                customTables: [{ tableName: "memberships", select: true }],
              },
            },
          ],
        })};`,
      );
      await deployment.syncSchema();
      if (permissions === accessRule.dbPermissions) {
        const restoredClient = await deployment.connectProjectAs("default");
        try {
          expect(
            await restoredClient.db.records!.find!({ value: "protected" }),
          ).toEqual([]);
        } finally {
          restoredClient.disconnect();
        }
      }
      const syncedRules = await state.db.access_control!.find({});
      expect(syncedRules).toHaveLength(permissions ? 2 : 0);
      if (permissions)
        expect(syncedRules[0]).toMatchObject({
          dbPermissions: permissions,
          dbsPermissions: {
            viewPublishedWorkspaces: { workspaceIds: [workspace.id] },
          },
        });
      if (permissions) {
        expect(await state.db.access_control_methods!.find({})).toEqual([
          {
            access_control_id: syncedRules[0]!.id,
            published_method_id: method.id,
          },
        ]);
        const publicClient = await deployment.connectProjectAs("public");
        expect(publicClient.db.records).toBeUndefined();
        expect(await publicClient.db.memberships!.find!({})).not.toHaveLength(
          0,
        );
        publicClient.disconnect();
        const member = await deployment.connectProjectAs("default");
        expect(await member.methods!.sharedRecordCount!({})).toBe(42);
        member.disconnect();
      }
      expect(await state.db.access_control_connections!.find({})).toEqual(
        permissions ?
          syncedRules.map((rule) => ({
            access_control_id: rule.id,
            connection_id: connection!.id,
          }))
        : [],
      );
      if (permissions === accessRule.dbPermissions) {
        expect(await state.db.access_control_user_types!.find({})).toEqual([
          { access_control_id: syncedRules[0]!.id, user_type: "default" },
          { access_control_id: syncedRules[1]!.id, user_type: "public" },
        ]);
        const validSource = readFileSync(join(configPath, "index.js"), "utf8");
        for (const invalidSource of [
          validSource.replace("Shared records", "Missing workspace"),
          validSource.replace("sharedRecordCount", "Missing function"),
          validSource.replace('"userTypes":["default"]', '"userTypes":[]'),
        ]) {
          writeFileSync(join(configPath, "index.js"), invalidSource);
          await expect(deployment.syncSchema()).rejects.toBeDefined();
          expect(await state.db.access_control!.find({})).toEqual(syncedRules);
        }
        writeFileSync(join(configPath, "index.js"), validSource);
        await state.db.access_control_user_types!.delete({
          access_control_id: syncedRules[0]!.id,
        });
        await state.db.access_control_connections!.delete({
          access_control_id: syncedRules[0]!.id,
        });
        await state.db.access_control!.delete({ id: syncedRules[0]!.id });
        expect(await state.db.access_control!.find({})).toEqual([
          syncedRules[1],
        ]);
      }
    }
  } finally {
    await deployment.dispose();
    rmSync(configPath, { recursive: true, force: true });
  }
});

test("CLI sync resets removed login settings and seeds the project diagram only once", async ({
  request,
}) => {
  const sharedLogin = {
    auth_providers: {
      website_url: "http://127.0.0.1",
      signupMode: "invitationOnly",
    },
    login_rate_limit_enabled: false,
    login_rate_limit: { maxAttemptsPerHour: 9, groupBy: "ip" },
  } satisfies SchemaConfigDatabase;
  const schemaDiagram = {
    positions: { records: { x: 20, y: 30 } },
    transform: { scale: 2, translate: { x: 5, y: 10 } },
  } satisfies SchemaConfig["schemaDiagram"];
  const config = {
    id: "database-config-sync-e2e",
    databaseConfig: sharedLogin,
    schemaDiagram,
    tableConfig: { records: { columns: { id: "serial PRIMARY KEY" } } },
    accessControl: [
      {
        userTypes: ["default"],
        dbPermissions: {
          type: "Custom",
          customTables: [{ tableName: "records", select: { fields: "*" } }],
        },
      },
    ],
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(
    config,
    test.info().outputPath("config"),
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    users: [
      { key: "admin", type: "admin" },
      { key: "reader", type: "default" },
    ],
  });
  try {
    const admin = await deployment.connectStateAs("admin");
    const databaseConfigs = admin.db.database_configs!;
    const stateFilter = { db_name: deployment.stateDatabaseName };
    const stateConfig = await databaseConfigs.findOne(stateFilter);
    const projectConfig = await databaseConfigs.findOne({
      db_name: deployment.projectDatabaseName,
    });
    if (!stateConfig || !projectConfig) {
      throw new Error("Missing state or project database configuration");
    }
    expect(stateConfig).toMatchObject(sharedLogin);
    const login = await request.post(`${deployment.endpoint}/auth/login`, {
      data: { username: "admin", password: "admin" },
      maxRedirects: 0,
    });
    expect(login.status()).toBe(302);
    expect(login.headers()["set-cookie"]).toContain("sid_token=");
    expect(login.headers()["set-cookie"]).toContain("Secure");

    const diagrams = admin.db.schema_diagrams!;
    const projectDiagram = { database_id: projectConfig.id };
    const seededDiagram = { ...projectDiagram, ...schemaDiagram };
    expect(await diagrams.find({})).toEqual([seededDiagram]);
    await diagrams.insert({ database_id: stateConfig.id, ...schemaDiagram });
    const reader = await deployment.connectStateAs("reader");
    expect(await reader.db.database_configs!.find({})).toEqual([
      { id: projectConfig.id },
    ]);
    const readerDiagrams = reader.db.schema_diagrams!;
    expect(await readerDiagrams.find({})).toEqual([seededDiagram]);
    const { insert, update, delete: remove } = SQL_COMMAND_TABLE_METHODS;
    for (const method of [...insert, ...update, ...remove]) {
      expect(readerDiagrams).not.toHaveProperty(method);
    }

    const editedPositions = { records: { x: 100, y: 200 } };
    await diagrams.upsert(projectDiagram, { positions: editedPositions });
    const updatedConfig = {
      ...config,
      databaseConfig: {},
    } satisfies SchemaConfig;
    writeFileSync(
      join(configPath, "index.js"),
      `module.exports = ${JSON.stringify(updatedConfig)};`,
    );
    await deployment.syncSchema();
    expect(await diagrams.findOne(projectDiagram)).toEqual({
      ...seededDiagram,
      positions: editedPositions,
    });
    expect(await databaseConfigs.findOne(stateFilter)).toMatchObject({
      login_rate_limit_enabled: true,
      login_rate_limit: { maxAttemptsPerHour: 5, groupBy: "ip" },
      auth_providers: null,
    });
    await databaseConfigs.update(stateFilter, {
      login_rate_limit: sharedLogin.login_rate_limit,
    });
    await diagrams.upsert(projectDiagram, { positions: null, transform: null });
    await deployment.syncSchema();
    expect(await diagrams.findOne(projectDiagram)).toEqual({
      ...projectDiagram,
      positions: null,
      transform: null,
    });
    expect(await databaseConfigs.findOne(stateFilter)).toMatchObject({
      login_rate_limit: sharedLogin.login_rate_limit,
    });
  } finally {
    await deployment.dispose();
  }
});

test("CLI readiness waits for file table configuration before seeding", async () => {
  const configPath = createConfigTestProject(
    {
      id: "startup-readiness-e2e",
      databaseConfig: {
        file_table_config: {
          fileTable: "files",
          storageType: { type: "local" },
        },
      },
      tableConfig: {
        startup_checks: {
          columns: {
            id: "integer PRIMARY KEY",
            mounts: "integer NOT NULL",
            ready: "boolean NOT NULL",
          },
        },
        documents: {
          columns: {
            id: "serial PRIMARY KEY",
            file_id: "uuid REFERENCES files(id)",
          },
        },
      },
    },
    test.info().outputPath("config"),
  );
  const inactiveConfigPath = join(configPath, "unbuilt-sample");
  mkdirSync(inactiveConfigPath);
  writeFileSync(
    join(inactiveConfigPath, "package.json"),
    JSON.stringify({ main: "dist/index.js" }),
  );
  writeFileSync(
    join(configPath, "index.js"),
    readFileSync(join(configPath, "index.js"), "utf8") +
      `
module.exports.tableConfig.startup_checks.onMount = async ({ _db }) => {
  // A saved, unopened sample must not prevent the application from starting.
  const stateUrl = new URL(process.env[${JSON.stringify(envNames.pgServerUrl)}]);
  stateUrl.pathname = process.env[${JSON.stringify(envNames.stateDbName)}];
  const state = new (require("pg").Client)({ connectionString: stateUrl.toString() });
  await state.connect();
  try {
    await state.query(
      "INSERT INTO database_configs (db_name, db_host, db_port, config_sync) VALUES ('unbuilt_sample', 'localhost', 5432, $1) ON CONFLICT DO NOTHING",
      [${JSON.stringify({ type: "sample-schema", configPath: inactiveConfigPath, lastSynced: new Date().toISOString(), toggleableProperties: {} })}],
    );
    await state.query("INSERT INTO connections (name, db_name, type) SELECT 'Unbuilt sample', 'unbuilt_sample', 'Standard' WHERE NOT EXISTS (SELECT 1 FROM connections WHERE db_name = 'unbuilt_sample')");
  } finally {
    await state.end();
  }
  await _db.none("INSERT INTO startup_checks VALUES (1, 1, false) ON CONFLICT (id) DO UPDATE SET mounts = startup_checks.mounts + 1, ready = false");
  await _db.any("SELECT pg_sleep(1)");
  await _db.none("UPDATE startup_checks SET ready = true");
};`,
  );
  const deployment = await createTestDeployment({
    configPath,
    configId: "startup-readiness-e2e",
    logPath: test.info().outputPath("startup-readiness-server.log"),
    seed: async ({ projectDatabase }) => {
      const before = await projectDatabase.query(
        "SELECT * FROM startup_checks",
      );
      expect(before.rows[0]).toMatchObject({ ready: true });
      await projectDatabase.query("BEGIN");
      try {
        await projectDatabase.query(
          "LOCK TABLE documents IN ROW EXCLUSIVE MODE",
        );
        // Keep seeding active long enough for delayed startup subscriptions to run.
        await projectDatabase.query("SELECT pg_sleep(2)");
        const file = await projectDatabase.query(
          "INSERT INTO files (original_name, data) VALUES ('seed.pdf', decode('01', 'hex')) RETURNING id",
        );
        await projectDatabase.query(
          "INSERT INTO documents (file_id) VALUES ($1)",
          [file.rows[0].id],
        );
        const after = await projectDatabase.query(
          "SELECT * FROM startup_checks",
        );
        expect(after.rows).toEqual(before.rows);
        await projectDatabase.query("COMMIT");
      } catch (error) {
        await projectDatabase.query("ROLLBACK");
        throw error;
      }
    },
  });
  await deployment.dispose();
});

test("connection updates create metadata for a new database target", async () => {
  const configId = "connection-retarget-e2e";
  const configPath = createConfigTestProject({ id: configId });
  const deployment = await createTestDeployment({
    configPath,
    configId,
    logPath: test.info().outputPath("connection-retarget-server.log"),
  });
  try {
    const state = await deployment.connectStateAs("admin");
    const projectConnection = await state.db.connections!.findOne({
      name: configId,
    });
    expect(projectConnection).toBeTruthy();
    const { connection, database_config: originalConfig } = await state.methods!
      .createConnection!({
      connection: {
        name: "Retargeted connection",
        type: "Connection URI",
        db_conn: projectConnection!.db_conn,
      },
      origin: deployment.endpoint,
    });
    const targetUrl = new URL(connection.db_conn!);
    targetUrl.hostname =
      targetUrl.hostname === "localhost" ? "127.0.0.1" : "localhost";
    const targetFilter = {
      db_name: connection.db_name,
      db_host: targetUrl.hostname,
      db_port: connection.db_port,
    };
    expect(await state.db.database_configs!.findOne(targetFilter)).toBeFalsy();
    const { connection: updatedConnection, database_config: targetConfig } =
      await state.methods!.createConnection!({
        connection: { ...connection, db_conn: targetUrl.toString() },
        origin: deployment.endpoint,
      });
    expect(updatedConnection).toMatchObject({
      id: connection.id,
      ...targetFilter,
    });
    expect(targetConfig).toMatchObject(targetFilter);
    expect(targetConfig.cors).toEqual({
      allowedOrigins: [deployment.endpoint],
    });
    expect(
      await state.db.database_configs!.findOne({ id: originalConfig.id }),
    ).toEqual(originalConfig);
  } finally {
    await deployment.dispose();
  }
});

test("CLI config sync serializes hot reload and restart", async () => {
  const configPath = createConfigTestProject(
    {
      id: "lifecycle-sync-e2e",
      tableConfig: {
        records: {
          columns: {
            id: "serial PRIMARY KEY",
            name: "text NOT NULL",
            legacy_value: "text",
          },
        },
      },
      workspaces: [
        {
          name: "Records",
          layout: {
            id: "root",
            type: "tab",
            size: 1,
            activeTabKey: "records",
            items: [
              {
                id: "records",
                type: "item",
                size: 1,
                tableName: "records",
                viewType: "table",
              },
            ],
          },
          windows: [{ id: "records", type: "table", table_name: "records" }],
        },
      ],
      accessControl: [
        {
          userTypes: ["default"],
          dbPermissions: {
            type: "Custom",
            customTables: [
              {
                tableName: "records",
                select: { fields: ["id", "name", "legacy_value"] },
              },
            ],
          },
        },
      ],
    },
    test.info().outputPath("config"),
  );
  const source =
    readFileSync(join(configPath, "index.js"), "utf8") +
    `
module.exports.connection = { web_app_directory: ${JSON.stringify(test.info().outputPath("config"))} };
module.exports.onInitSQL = "CREATE TABLE IF NOT EXISTS sql_initialized (id integer PRIMARY KEY)";
module.exports.tableConfig.records.columns.sql_ready = "integer REFERENCES sql_initialized(id)";
const stats = globalThis.lifecycleSyncStats ??= {
  mounts: 0, cleanups: 0, destroys: 0, overlappingDestroy: 0, retiredUpdates: 0, schemaErrors: []
};
module.exports.onMount = async ({ dbo }) => {
  stats.mounts++;
  // Exercise the permission validation used by dev schema generation.
  try { await dbo.records.dboBuilder.getTsDefinitions(); }
  catch (error) { stats.schemaErrors.push(String(error)); }
  return () => { stats.cleanups++; };
};
module.exports.functions = {
  admins: { userFilter: { type: "admin" }, functions: {
    observeLifecycle: { inputSchema: { connectionId: "string" }, run: ({ connectionId }) => {
      const runtime = ${JSON.stringify(join(serverDirectory, "dist/server/src"))};
      const { connectionManager } = require(runtime + "/index");
      const { prgl } = connectionManager.getConnectionStartedInstance(connectionId);
      const { update, destroy } = prgl;
      let updating = 0, retired = false;
      prgl.update = async (...args) => {
        if (retired) stats.retiredUpdates++;
        updating++;
        try {
          await new Promise(resolve => setTimeout(resolve, 300));
          return await update(...args);
        } finally { updating--; }
      };
      prgl.destroy = async () => {
        stats.destroys++;
        if (updating) stats.overlappingDestroy++;
        retired = true;
        return destroy();
      };
    } },
    lifecycleStatus: { inputSchema: {}, run: () => stats }
  } }
};`;
  writeFileSync(join(configPath, "index.js"), source);
  const deployment = await createTestDeployment({
    configPath,
    configId: "lifecycle-sync-e2e",
    logPath: test.info().outputPath("lifecycle-sync-server.log"),
    users: [
      { key: "member", type: "default" },
      { key: "maintainer", type: "admin" },
    ],
  });
  try {
    const state = await deployment.connectStateAs("maintainer");
    const connection = (await state.db.connections!.findOne({
      name: "lifecycle-sync-e2e",
    }))!;
    const memberState = await deployment.connectStateAs("member");
    expect(memberState.methods?.syncSchema).toBeUndefined();
    memberState.disconnect();
    for (let i = 1; i <= 2; i++) {
      const before = await deployment.connectProjectAs("maintainer");
      await before.methods!.observeLifecycle!({ connectionId: connection.id });
      // Changing tableConfig forces the subscription to rebuild the live DBO.
      writeFileSync(
        join(configPath, "index.js"),
        source +
          `
module.exports.onInitSQL = "ALTER TABLE records DROP COLUMN IF EXISTS legacy_value";
delete module.exports.tableConfig.records.columns.legacy_value;
module.exports.tableConfig.records.columns.revision = "integer DEFAULT ${i}";
module.exports.accessControl[0].dbPermissions.customTables[0].select.fields = ["id", "name", "revision"];
module.exports.accessControl[0].dbPermissions.customTables[0].insert = ${i === 1};`,
      );
      await state.db.connections!.update(
        { id: connection.id },
        { name: `Lifecycle revision ${i}` },
      );
      const { project: after, connection: syncedConnection } =
        await deployment.syncSchema();
      expect(before.socket.connected).toBe(false);
      expect(after.socket.connected).toBe(true);
      expect(syncedConnection.id).toBe(connection.id);
      expect(syncedConnection.name).toBe(`Lifecycle revision ${i}`);
      const member = await deployment.connectProjectAs("member");
      if (i === 1) {
        await member.db.records!.insert!({ name: "member" });
      } else {
        expect(member.db.records!.insert).toBeUndefined();
      }
      expect(await member.db.records!.find!()).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: "member", revision: 1 }),
        ]),
      );
      member.disconnect();
      const row = await after.db.records!.insert!(
        { name: "synced" },
        { returning: "*" },
      );
      expect(row.revision).toBe(i);
      await after.db.records!.update!({ id: row.id }, { name: "updated" });
      expect(await after.db.records!.findOne!({ id: row.id })).toMatchObject({
        name: "updated",
      });
      expect(await after.methods!.lifecycleStatus!({})).toEqual({
        mounts: i + 1,
        cleanups: i,
        destroys: i,
        overlappingDestroy: 0,
        retiredUpdates: 0,
        schemaErrors: [],
      });
      after.disconnect();
    }
    const configFile = join(configPath, "index.js");
    const validSource = readFileSync(configFile, "utf8");
    writeFileSync(
      configFile,
      validSource +
        `
module.exports.accessControl[0].dbPermissions.customTables[0].insert = true;
module.exports.accessControl[0].publishedMethods = ["missing-function"];`,
    );
    await expect(deployment.syncSchema()).rejects.toBeTruthy();
    expect(
      await state.db.access_control!.findOne({
        $existsJoined: {
          access_control_connections: { connection_id: connection.id },
        },
      }),
    ).toMatchObject({ dbPermissions: { customTables: [{ insert: false }] } });
    await expect(deployment.connectProjectAs("member")).rejects.toBeTruthy();
    writeFileSync(configFile, validSource);
    const { project: recovered } = await deployment.syncSchema();
    expect(await recovered.methods!.lifecycleStatus!({})).toMatchObject({
      mounts: 4,
      schemaErrors: [],
    });
    recovered.disconnect();
    const serverLog = readFileSync(deployment.logPath, "utf8");
    expect(serverLog).not.toContain(
      "Connection pool of the database object has been destroyed",
    );
    expect(serverLog).not.toContain("watchSchema: Schema refresh failed");
  } finally {
    await deployment.dispose();
  }
});

test("CLI permission sync preserves shared connections, workspaces and source functions", async ({
  page,
}) => {
  const configPath = createConfigTestProject({
    id: "permission-sync-e2e",
    tableConfig: {
      records: {
        columns: { id: "serial PRIMARY KEY", name: "text NOT NULL" },
      },
      details: {
        columns: {
          id: "serial PRIMARY KEY",
          record_id: "integer REFERENCES records(id)",
        },
      },
    },
    workspaces: [
      {
        name: "Shared records",
        layout: {
          id: "root",
          type: "tab",
          size: 1,
          items: [
            {
              id: "records",
              type: "item",
              tableName: "records",
              viewType: "table",
              size: 1,
            },
          ],
          activeTabKey: "records",
        },
        windows: [
          {
            id: "records",
            type: "table",
            table_name: "records",
            columns: [
              { name: "id", width: 100, show: false },
              { name: "name", width: 200 },
              {
                name: "Details",
                width: 150,
                nested: {
                  path: [{ table: "details", on: [{ id: "record_id" }] }],
                  limit: 10,
                  columns: [
                    { name: "id", width: 100, show: false },
                    {
                      name: "Count",
                      width: 100,
                      display: "drillable-records",
                      computedConfig: { aggregation: "countAll" },
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
    accessControl: [
      {
        userTypes: ["default"],
        dbPermissions: {
          type: "Custom",
          customTables: [
            { tableName: "records", select: true },
            { tableName: "details", select: true },
          ],
        },
        dbsPermissions: {
          viewPublishedWorkspaces: { workspaceNames: ["Shared records"] },
        },
      },
    ],
  });
  const source =
    readFileSync(join(configPath, "index.js"), "utf8") +
    `
module.exports.functions = {
  members: { userFilter: { type: "default" }, functions: {
    sourceFunction: { inputSchema: {}, run: () => 42 },
    attemptSharedDashboardReset: { inputSchema: {}, run: (_input, { context }) => context.resetSharedWorkspaces() }
  } },
  admins: { userFilter: { type: "admin" }, functions: {
    syncSampleSchema: { inputSchema: { connectionId: "string" }, run: ({ connectionId }) => {
      const runtime = ${JSON.stringify(join(serverDirectory, "dist/server/src"))};
      const { syncSchemaConfig } = require(runtime + "/ConnectionManager/syncSchemaConfig");
      const { statePrgl } = require(runtime + "/init/startProstgles");
      return syncSchemaConfig({ dbs: statePrgl.db, connectionId,
        configPath: ${JSON.stringify(configPath)}, type: "sample-schema" });
    } }
  } }
};`;
  writeFileSync(join(configPath, "index.js"), source);
  const deployment = await createTestDeployment({
    configPath,
    configId: "permission-sync-e2e",
    projectRole: "owner",
    separateProjectCluster: true,
    logPath: test.info().outputPath("permission-sync-server.log"),
    users: [
      { key: "admin", type: "admin" },
      { key: "default", type: "default" },
    ],
    seed: async ({ projectDatabase, stateDatabase }) => {
      await projectDatabase.query(`
        INSERT INTO records (name) VALUES ('Solar Farm');
        INSERT INTO details (record_id) VALUES (1), (1);
      `);
      await test.step("PostgreSQL defaults partial table options and preserves explicit settings", async () => {
        const defaultOptions = {
          maxCellChars: 500,
          showFilters: false,
          refresh: { type: "Realtime", throttleSeconds: 1, intervalSeconds: 1 },
        };
        const cases = [
          { type: "table", options: {} },
          {
            type: "table",
            options: { showFilters: true, filterOperand: "OR" },
          },
          {
            type: "table",
            options: {
              maxCellChars: 0,
              refresh: { type: "None", throttleSeconds: 0, intervalSeconds: 5 },
            },
          },
          {
            type: "table",
            options: {
              refresh: {
                type: "Interval",
                throttleSeconds: 0,
                intervalSeconds: 30,
              },
            },
          },
          { type: "sql", options: { hideTable: true } },
        ];
        for (const { type, options } of cases) {
          const {
            rows: [inserted],
          } = await stateDatabase.query<{
            id: string;
            options: Record<string, unknown>;
          }>(
            `INSERT INTO windows (user_id, last_updated, type, options)
            SELECT id, 1, $1, $2::jsonb FROM users WHERE username = 'admin'
            RETURNING id, options`,
            [type, JSON.stringify(options)],
          );
          if (!inserted) throw new Error("Expected a saved window");
          const expectedOptions =
            type === "table" ? { ...defaultOptions, ...options } : options;
          expect(inserted.options).toEqual(expectedOptions);
          const {
            rows: [updated],
          } = await stateDatabase.query<{ options: Record<string, unknown> }>(
            "UPDATE windows SET options = $1::jsonb WHERE id = $2 RETURNING options",
            [JSON.stringify(options), inserted.id],
          );
          expect(updated?.options).toEqual(expectedOptions);

          await stateDatabase.query("DELETE FROM windows WHERE id = $1", [
            inserted.id,
          ]);
        }
      });
    },
  });
  try {
    const state = await deployment.connectStateAs("admin");
    const connection = (await state.db.connections!.findOne({
      name: "permission-sync-e2e",
    }))!;
    const connectionFilter = {
      $existsJoined: {
        access_control_connections: { connection_id: connection.id },
      },
    };
    const rule = (await state.db.access_control!.findOne(connectionFilter))!;
    const userTypes = state.db.access_control_user_types!;
    const ruleFilter = { access_control_id: rule.id };
    await userTypes.insert({ ...ruleFilter, user_type: "admin" });
    const mixedTypesError = {
      message: "Cannot mix 'public' and non-public user types",
    };
    await expect(
      userTypes.insert({ ...ruleFilter, user_type: "public" }),
    ).rejects.toMatchObject(mixedTypesError);
    await expect(
      userTypes.update(
        { ...ruleFilter, user_type: "admin" },
        { user_type: "public" },
      ),
    ).rejects.toMatchObject(mixedTypesError);
    expect(await userTypes.count(ruleFilter)).toBe(2);
    await userTypes.delete({ ...ruleFilter, user_type: "admin" });
    await expect(
      state.db.access_control!.insert({
        database_id: rule.database_id,
        dbPermissions: rule.dbPermissions,
        access_control_user_types: [
          { user_type: "public" },
          { user_type: "default" },
        ],
      }),
    ).rejects.toMatchObject(mixedTypesError);
    const memberState = await deployment.connectStateAs("default");
    const workspace = (await memberState.db.workspaces!.findOne({
      connection_id: connection.id,
      name: "Shared records",
      published: true,
    }))!;
    const admin = (await state.db.users!.findOne({ username: "admin" }))!;
    expect(workspace.user_id).not.toBe(admin.id);
    expect(await state.db.workspaces!.findOne({ id: workspace.id })).toEqual(
      workspace,
    );
    await test.step("Bundled sample workspace options pass database validation", async () => {
      for (const sampleSchema of await state.methods!.getSampleSchemas!()) {
        if (sampleSchema.type !== "dir" || !sampleSchema.workspaceConfig)
          continue;
        for (const sampleWorkspace of sampleSchema.workspaceConfig.workspaces) {
          const updatedWorkspaces = await state.db.workspaces!.update(
            { id: workspace.id },
            { options: sampleWorkspace.options },
            { returning: "*" },
          );
          expect(updatedWorkspaces?.[0]?.options).toEqual(
            sampleWorkspace.options,
          );
        }
      }
      await state.db.workspaces!.update(
        { id: workspace.id },
        { options: workspace.options },
      );
    });
    const window = (await state.db.windows!.findOne({
      workspace_id: workspace.id,
    }))!;
    expect(window.options).toMatchObject({
      maxCellChars: 500,
      showFilters: false,
      refresh: { type: "Realtime", throttleSeconds: 1, intervalSeconds: 1 },
    });
    expect(window.columns).toMatchObject([
      { name: "id", show: false },
      { name: "name", show: true },
      {
        name: "Details",
        show: true,
        nested: {
          columns: [
            { name: "id", show: false },
            { name: "Count", show: true },
          ],
        },
      },
    ]);
    expect(workspace.layout).toMatchObject({
      activeTabKey: window.id,
      items: [{ id: window.id }],
    });
    expect(window.columns[2].nested.columns[1].computedConfig.funcDef.key).toBe(
      "$countAll",
    );
    const mapSql = "SELECT NULL AS geom";
    const generatedWindows = [
      { id: "query", type: "sql", name: "Generated query", sql: "SELECT 1" },
      { id: "method", type: "method", method_name: "sourceFunction" },
      {
        id: "bars",
        type: "barchart",
        title: "Generated bars",
        table_name: "records",
        labelColumn: "name",
        numericAxis: { column: "id", aggregation: "sum" },
      },
      {
        id: "filtered",
        type: "table",
        table_name: "records",
        filterOperand: "OR",
      },
      {
        id: "map",
        type: "map",
        layers: [{ sql: mapSql, geoColumn: "geom" }],
      },
      {
        id: "time",
        type: "timechart",
        layers: [
          {
            sql: "SELECT now() AS date",
            dateColumn: "date",
            yAxis: "count(*)",
          },
        ],
      },
    ];
    const generated = {
      name: "Generated workspace",
      layout: {
        id: "root",
        type: "tab",
        size: 1,
        activeTabKey: "query",
        items: generatedWindows.map(({ id, type }) => ({
          id,
          type: "item",
          viewType: type === "barchart" ? "table" : type,
          tableName: null,
          size: 1,
        })),
      },
      windows: generatedWindows,
    };
    const args = {
      connectionId: connection.id,
      toolUseId: "workspace-loader-test",
      workspaces: [generated],
    };
    await expect(
      memberState.methods!.loadGeneratedWorkspaces!(args),
    ).rejects.toMatchObject({
      message: "Not allowed to create workspaces",
    });
    const [loaded] = await state.methods!.loadGeneratedWorkspaces!(args);
    if (!loaded) throw new Error("Expected a generated workspace");
    expect(loaded).toMatchObject({
      name: generated.name,
      user_id: admin.id,
      source: { tool_use_id: args.toolUseId },
      layout_mode: "fixed",
    });
    const loadedWindows = await state.db.windows!.find({
      workspace_id: loaded.id,
    });
    expect(loadedWindows).toHaveLength(generatedWindows.length);
    for (const tableWindow of loadedWindows.filter(
      ({ type }) => type === "table",
    )) {
      expect(tableWindow.options).toMatchObject({
        maxCellChars: 500,
        showFilters: false,
        refresh: { type: "Realtime", throttleSeconds: 1, intervalSeconds: 1 },
      });
    }
    const ids = loaded.layout.items.map(({ id }) => id);
    expect(new Set(ids)).toEqual(new Set(loadedWindows.map(({ id }) => id)));
    expect(loaded.layout.activeTabKey).toBe(ids[0]);
    expect(loadedWindows.every(({ user_id }) => user_id === admin.id)).toBe(
      true,
    );
    expect(
      loadedWindows.find(({ title }) => title === "Generated bars")?.columns[1]
        .computedConfig.funcDef.key,
    ).toBe("$sum");
    const links = await state.db.links!.find({ workspace_id: loaded.id });
    expect(links).toHaveLength(2);
    expect(
      links.find(({ options }) => options.type === "map")?.options,
    ).toMatchObject({
      dataSource: { type: "sql", sql: mapSql, withStatement: "" },
    });
    for (const link of links) {
      expect(link.w1_id).toBe(link.w2_id);
      expect(link.user_id).toBe(admin.id);
      expect(loadedWindows.find(({ id }) => id === link.w1_id)?.type).toBe(
        link.options.type,
      );
    }
    await state.db.workspaces!.delete({ id: loaded.id });
    // A failure in a later workspace must roll back the entire request.
    await expect(
      state.methods!.loadGeneratedWorkspaces!({
        ...args,
        workspaces: [generated, generated],
      }),
    ).rejects.toBeTruthy();
    expect(await state.db.workspaces!.count({ name: generated.name })).toBe(0);
    expect(await memberState.db.windows!.findOne({ id: window.id })).toEqual(
      window,
    );
    // Published access must not expose another admin's private dashboards.
    const [privateWindow] = await state.sql!(
      `WITH private_workspace AS (
        INSERT INTO workspaces (connection_id, user_id, name, last_updated)
        SELECT connection_id, user_id, 'Private records', last_updated
        FROM workspaces WHERE id = $1 RETURNING id, user_id, last_updated
      )
      INSERT INTO windows (workspace_id, user_id, last_updated, table_name, type)
      SELECT id, user_id, last_updated, 'records', 'table' FROM private_workspace
      RETURNING id, workspace_id`,
      [workspace.id],
      { returnType: "rows" },
    );
    if (!privateWindow) throw new Error("Expected a private window");
    expect(
      await state.db.workspaces!.findOne({ id: privateWindow.workspace_id }),
    ).toBeNull();
    expect(
      await state.db.windows!.findOne({ id: privateWindow.id }),
    ).toBeNull();
    for (const result of [
      await state.db.workspaces!.update(
        { id: privateWindow.workspace_id },
        { name: "Not allowed" },
        { returning: "*" },
      ),
      await state.db.workspaces!.delete(
        { id: privateWindow.workspace_id },
        { returning: "*" },
      ),
      await state.db.windows!.update(
        { id: privateWindow.id },
        { name: "Not allowed" },
        { returning: "*" },
      ),
      await state.db.windows!.delete(
        { id: privateWindow.id },
        { returning: "*" },
      ),
    ]) {
      expect(result).toEqual([]);
    }
    await expect(
      state.db.windows!.insert({
        user_id: workspace.user_id,
        workspace_id: privateWindow.workspace_id,
        type: "sql",
        sql: "SELECT 1",
      }),
    ).rejects.toBeDefined();
    await state.sql!("DELETE FROM workspaces WHERE id = $1", [
      privateWindow.workspace_id,
    ]);
    expect(
      await state.db.workspaces!.update(
        { id: workspace.id },
        { options: { ...workspace.options, hideCounts: false } },
        { returning: "*" },
      ),
    ).toMatchObject([{ id: workspace.id, user_id: workspace.user_id }]);
    expect(
      await state.db.windows!.update(
        { id: window.id },
        { name: "Admin edited" },
        { returning: "*" },
      ),
    ).toMatchObject([{ id: window.id, user_id: window.user_id }]);
    const addedWindow = await state.db.windows!.insert(
      {
        user_id: workspace.user_id,
        workspace_id: workspace.id,
        type: "sql",
        sql: "SELECT 1",
      },
      { returning: "*" },
    );
    const addedLink = await state.db.links!.insert(
      {
        user_id: workspace.user_id,
        workspace_id: workspace.id,
        w1_id: addedWindow.id,
        w2_id: window.id,
        options: { type: "table", tablePath: [] },
      },
      { returning: "*" },
    );
    expect(addedWindow.user_id).toBe(admin.id);
    expect(addedLink.user_id).toBe(admin.id);
    expect(
      await state.db.links!.update(
        { id: addedLink.id },
        { disabled: true },
        { returning: "*" },
      ),
    ).toMatchObject([{ user_id: admin.id, disabled: true }]);
    expect(
      await state.db.links!.delete({ id: addedLink.id }, { returning: "*" }),
    ).toHaveLength(1);
    await state.db.windows!.delete({ id: addedWindow.id });
    // Existing configured dashboards may already be stored without visibility defaults.
    await state.sql!(
      `UPDATE windows SET columns = jsonb_set(
        jsonb_set(columns, '{1}', (columns->1) - 'show'),
        '{2,nested,columns,1}', (columns #> '{2,nested,columns,1}') - 'show'
      ) WHERE id = $1`,
      [window.id],
    );
    const checkDashboard = async (user: "admin" | "default") => {
      await page.context().addCookies(deployment.storageStateAs(user).cookies);
      await page.goto(deployment.dashboardUrl);
      await expect(page.getByTestId("WorkspaceMenu.list")).toContainText(
        workspace.name,
      );
      /* Desktop workspace navigation appears in the sidebar, outside the top bar. */
      await expect(
        page.locator(".TopControls").getByTestId("WorkspaceMenu.list"),
      ).toHaveCount(0);
      await expect(
        page
          .getByTestId("DashboardMenuContent")
          .getByTestId("WorkspaceMenu.list"),
      ).toBeVisible();
      if (user === "default") {
        /* Published-workspace viewers have no SQL editor or table search. */
        await expect(page.getByTestId("dashboard.menu.sqlEditor")).toHaveCount(
          0,
        );
        await expect(
          page.getByTestId("dashboard.menu.tablesSearchList"),
        ).toHaveCount(0);
      }
      const table = page.locator('[data-table-name="records"]');
      await expect(table.getByTestId("TableBody")).toContainText("Solar Farm");
      await expect(table.getByTestId("LinkedColumn.OpenRecords")).toHaveText(
        "2",
      );
      await expect(
        table.locator('[role="columnheader"][data-key="id"]'),
      ).toHaveCount(0);
    };
    await checkDashboard("default");
    expect(rule.dbsPermissions).toEqual({
      viewPublishedWorkspaces: { workspaceIds: [workspace.id] },
    });
    expect(
      await memberState.db.workspaces!.findOne({ id: workspace.id }),
    ).toBeTruthy();
    await memberState.methods!.startConnection!({
      connectionId: connection.id,
    });
    expect(
      await state.sql!(
        "SELECT count(*)::int FROM workspaces WHERE connection_id = $1 AND name = $2",
        [connection.id, workspace.name],
        { returnType: "value" },
      ),
    ).toBe(1);
    await page
      .context()
      .addCookies(deployment.storageStateAs("default").cookies);
    await page.goto(deployment.dashboardUrl);
    await expect(page.getByTestId("WorkspaceMenu.list")).toContainText(
      workspace.name,
    );
    await expect(
      page.getByText("Workspace not found", { exact: true }),
    ).toHaveCount(0);
    /* Published-workspace viewers cannot create or clone workspaces. */
    await expect(
      page.getByTestId("WorkspaceMenuDropDown.WorkspaceAddBtn"),
    ).toHaveCount(0);
    await page.getByTitle("Workspace actions").click();
    await expect(page.getByTestId("WorkspaceMenu.CloneWorkspace")).toHaveCount(
      0,
    );
    await page.keyboard.press("Escape");
    /* Menu pinning changes only the member's preferences and can be restored. */
    const memberPinToggle = page
      .getByTestId("DashboardMenuContent")
      .locator("footer")
      .getByTestId("DashboardMenu.togglePinned");
    await memberPinToggle.click();
    await expect(page.getByTestId("DashboardMenuContent")).toBeHidden();
    await expect
      .poll(
        async () =>
          (await memberState.db.users!.findOne({}))?.options?.pinnedMenu,
      )
      .toBe(false);
    expect((await state.db.users!.findOne({ id: admin.id }))?.options).toEqual(
      admin.options,
    );
    await page.getByTestId("dashboard.menu").click();
    await memberPinToggle.click();
    await expect(memberPinToggle).toHaveAttribute("data-key", "pinned");
    expect(
      await state.sql!(
        "SELECT count(*)::int FROM workspaces WHERE connection_id = $1",
        [connection.id],
        { returnType: "value" },
      ),
    ).toBe(1);
    const member = await deployment.connectProjectAs("default");
    expect(await member.methods!.sourceFunction!({})).toBe(42);
    await expect(
      member.methods!.attemptSharedDashboardReset!({}),
    ).rejects.toMatchObject({
      message: "Only admins can reset shared dashboards",
    });
    let schemaUpdates = 0;
    member.socket.on(CHANNELS.SCHEMA, () => {
      schemaUpdates++;
    });
    await state.db.access_control!.update(
      { id: rule.id },
      { dbPermissions: { type: "Run SQL", allowSQL: true } },
    );
    await expect.poll(() => schemaUpdates).toBeGreaterThan(0);
    expect(await member.methods!.sourceFunction!({})).toBe(42);
    await expect
      .poll(async () => {
        const refreshed = await deployment.connectProjectAs("default");
        try {
          if (!refreshed.sql) return undefined;
          expect(await refreshed.methods!.sourceFunction!({})).toBe(42);
          return await refreshed.sql("SELECT 42", {}, { returnType: "value" });
        } finally {
          refreshed.disconnect();
        }
      })
      .toBe(42);
    const { connection: sibling } = await state.methods!.createConnection!({
      connection: {
        name: "permission-sync-sibling",
        type: "Connection URI",
        db_conn: connection.db_conn,
      },
      origin: deployment.endpoint,
    });
    await state.db.access_control_connections!.insert({
      access_control_id: rule.id,
      connection_id: sibling.id,
    });
    const siblingRule = await state.db.access_control!.insert(
      {
        database_id: rule.database_id,
        dbPermissions: { type: "Custom", customTables: [] },
        access_control_user_types: [{ user_type: "public" }],
        access_control_connections: [{ connection_id: sibling.id }],
      },
      { returning: "*" },
    );
    /* Seed sibling grants to catch accidental cascades during sync. */
    await state.sql!(
      `WITH provider AS (
        INSERT INTO llm_providers (id, api_url) VALUES ('cascade-test', 'http://localhost') RETURNING id
      ), credential AS (
        INSERT INTO llm_credentials (user_id, provider_id, name)
        SELECT $1, id, 'cascade-test' FROM provider RETURNING id
      ), credential_grant AS (
        INSERT INTO access_control_llm_credentials (access_control_id, credential_id)
        SELECT $2, id FROM credential
      )
      INSERT INTO access_control_llm_prompts (access_control_id, prompt_id)
      SELECT $2, id FROM llm_prompts LIMIT 1`,
      [
        (await state.db.users!.findOne({ username: "admin" }))!.id,
        siblingRule.id,
      ],
    );
    const getPreservedRules = () =>
      state.db.access_control!.find(
        { id: { $in: [rule.id, siblingRule.id] } },
        {
          orderBy: { id: 1 },
          select: {
            "*": 1,
            access_control_llm_credentials: "*",
            access_control_llm_prompts: "*",
          },
        },
      );
    const preservedRules = await getPreservedRules();
    for (const configuredSource of [
      source,
      source + "\nmodule.exports.accessControl = []; ",
    ]) {
      writeFileSync(join(configPath, "index.js"), configuredSource);
      await deployment.syncSchema();
      expect(await getPreservedRules()).toEqual(preservedRules);
      expect(
        await state.db.access_control_connections!.find({
          access_control_id: rule.id,
        }),
      ).toEqual([{ access_control_id: rule.id, connection_id: sibling.id }]);
      expect(
        await state.sql!(
          "SELECT count(*)::int FROM workspaces WHERE connection_id = $1 AND name = $2",
          [connection.id, workspace.name],
          { returnType: "value" },
        ),
      ).toBe(1);
    }
    expect(await state.db.access_control!.find(connectionFilter)).toEqual([]);
    expect(
      preservedRules.find(({ id }) => id === siblingRule.id)
        ?.access_control_llm_credentials,
    ).toHaveLength(1);
    await state.db.access_control!.delete({ id: siblingRule.id });
    const revoked = await deployment.connectStateAs("default");
    expect(await revoked.db.connections!.find({ id: connection.id })).toEqual(
      [],
    );
    await expect(
      revoked.methods!.startConnection!({ connectionId: connection.id }),
    ).rejects.toBeTruthy();
    revoked.disconnect();
    member.disconnect();
    await checkDashboard("admin");
    /* Fixed workspaces start with collapsed sections that can be opened manually. */
    const dashboardMenu = page.getByTestId("DashboardMenuContent");
    const collapsedSections = dashboardMenu
      .locator(".Section__Header")
      .getByRole("button", { expanded: false });
    await expect(collapsedSections).toHaveCount(4);
    await dashboardMenu.getByRole("button", { name: "Tables/views" }).click();
    await expect(
      page.getByTestId("dashboard.menu.tablesSearchList"),
    ).toBeVisible();
    /* Admins see new workspaces, workspace search, and delete/clone actions. */
    const otherWorkspace = await state.db.workspaces!.insert(
      {
        connection_id: connection.id,
        user_id: admin.id,
        name: "Menu navigation",
        layout_mode: "fixed",
      },
      { returning: "*" },
    );
    const workspaceList = page.getByTestId("WorkspaceMenu.list");
    const currentWorkspaceRow = workspaceList.locator(
      getDataKey(workspace.name),
    );
    const otherWorkspaceRow = workspaceList.locator(
      getDataKey(otherWorkspace.name),
    );
    await expect(otherWorkspaceRow).toBeVisible();
    await expect(
      workspaceList.getByTestId("WorkspaceMenu.SearchList"),
    ).toBeVisible();
    await otherWorkspaceRow.hover();
    await otherWorkspaceRow.getByTitle("Workspace actions").click();
    await expect(page.getByTestId("WorkspaceDeleteBtn")).toBeVisible();
    await expect(
      page.getByTestId("WorkspaceMenu.CloneWorkspace"),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    /* Desktop workspace rows stack vertically above the SQL editor. */
    const currentWorkspaceBounds = (await currentWorkspaceRow.boundingBox())!;
    const otherWorkspaceBounds = (await otherWorkspaceRow.boundingBox())!;
    const sqlEditorBounds = (await page
      .getByTestId("dashboard.menu.sqlEditor")
      .boundingBox())!;
    expect(otherWorkspaceBounds.y).toBeGreaterThanOrEqual(
      currentWorkspaceBounds.y + currentWorkspaceBounds.height,
    );
    expect(sqlEditorBounds.y).toBeGreaterThan(otherWorkspaceBounds.y);
    await page.screenshot({
      path: test.info().outputPath("workspace-menu-desktop.png"),
    });
    /* Desktop switching updates the URL and keeps the workspace list visible. */
    await otherWorkspaceRow
      .getByText(otherWorkspace.name, { exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(otherWorkspace.id));
    await expect(collapsedSections).toHaveCount(4);
    await expect(workspaceList).toBeVisible();
    await expect(otherWorkspaceRow).toBeVisible();
    await currentWorkspaceRow
      .getByText(workspace.name, { exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(workspace.id));
    await expect(page.getByTestId("DashboardMenu")).toHaveCount(0);
    await expect(workspaceList).toBeVisible();

    /* Mobile switching updates the URL and label, then closes the list. */
    const desktopViewport = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const mobileWorkspaceSelector = page
      .locator(".TopControls")
      .getByTestId("WorkspaceMenuDropDown");
    await expect(mobileWorkspaceSelector).toHaveText(workspace.name);
    await expect(workspaceList).toHaveCount(0);
    await mobileWorkspaceSelector.click();
    await otherWorkspaceRow
      .getByText(otherWorkspace.name, { exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(otherWorkspace.id));
    await expect(mobileWorkspaceSelector).toHaveText(otherWorkspace.name);
    await expect(workspaceList).toHaveCount(0);
    await mobileWorkspaceSelector.click();
    await currentWorkspaceRow
      .getByText(workspace.name, { exact: true })
      .click();
    await expect(page).toHaveURL(new RegExp(workspace.id));
    await page.screenshot({
      path: test.info().outputPath("workspace-menu-mobile.png"),
    });
    await page.setViewportSize(desktopViewport);
    await page.reload();
    await state.db.workspaces!.delete({ id: otherWorkspace.id });
    await page.getByTestId("WorkspaceMenu.toggleWorkspaceLayoutMode").click();
    await expect
      .poll(
        async () =>
          (await state.db.workspaces!.findOne({ id: workspace.id }))
            ?.layout_mode,
      )
      .toBe("editable");
    await page.reload();
    await expect(page.getByTestId("WorkspaceMenu.list")).toContainText(
      workspace.name,
    );
    expect(
      await state.db.workspaces!.find({ connection_id: connection.id }),
    ).toMatchObject([
      { id: workspace.id, user_id: workspace.user_id, layout_mode: "editable" },
    ]);
    const adminProject = await deployment.connectProjectAs("admin");
    writeFileSync(
      join(configPath, "index.js"),
      source +
        `
module.exports.workspaces[0].name = "Sample records";
module.exports.accessControl = [];`,
    );
    const sampleFilter = { connection_id: sibling.id, name: "Sample records" };
    let sampleWorkspaceId: string | undefined;
    for (let i = 0; i < 2; i++) {
      await adminProject.methods!.syncSampleSchema!({
        connectionId: sibling.id,
      });
      const samples = await state.db.workspaces!.find(sampleFilter);
      expect(samples).toHaveLength(1);
      expect(samples[0]).toMatchObject({
        published: true,
        user_id: workspace.user_id,
        ...(sampleWorkspaceId && { id: sampleWorkspaceId }),
      });
      sampleWorkspaceId = samples[0]!.id;
      expect(
        await state.db.windows!.count({
          workspace_id: sampleWorkspaceId,
          user_id: workspace.user_id,
        }),
      ).toBe(1);
    }
    await state.methods!.startConnection!({ connectionId: sibling.id });
    expect(await state.db.workspaces!.count(sampleFilter)).toBe(1);
    expect(
      await state.db.database_configs!.findOne({ id: rule.database_id }),
    ).toMatchObject({ config_sync: { type: "sample-schema" } });
    writeFileSync(
      join(configPath, "index.js"),
      source + '\nmodule.exports.workspaces[0].name = "Rejected sample";',
    );
    await expect(
      adminProject.methods!.syncSampleSchema!({ connectionId: sibling.id }),
    ).rejects.toBeDefined();
    expect(
      await state.db.workspaces!.count({
        connection_id: sibling.id,
        name: "Rejected sample",
      }),
    ).toBe(0);
    adminProject.disconnect();
  } finally {
    await deployment.dispose();
    rmSync(configPath, { recursive: true, force: true });
  }
});

const serverDirectory = resolve(__dirname, "../../../server");
const cliPath = join(serverDirectory, "dist/server/src/cli/cli.js");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const configTestDirectory = resolve(__dirname, "../configTest");

const getCliEnvironment = (overrides: NodeJS.ProcessEnv = {}) => {
  const environment = { ...process.env, ...overrides };
  delete environment[envNames.test];
  return environment;
};

const run = (command: string, args: string[], cwd: string) => {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 100 * 1024 * 1024,
  });

  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(
      [
        `${command} ${args.join(" ")} failed with status ${result.status}`,
        result.stdout,
        result.stderr,
      ].join("\n"),
    );
  }

  return result.stdout;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const getPackedPaths = (output: string) => {
  const result: unknown = JSON.parse(output);
  if (!Array.isArray(result)) {
    throw new Error("npm pack did not return an array");
  }

  const packageInfo = result.at(0);
  if (!isRecord(packageInfo) || !Array.isArray(packageInfo.files)) {
    throw new Error("npm pack output does not contain package files");
  }

  return packageInfo.files.map((file) => {
    if (!isRecord(file) || typeof file.path !== "string") {
      throw new Error("npm pack output contains an invalid file entry");
    }
    return file.path;
  });
};

const stopProcess = async (child: ChildProcess) => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise<void>((resolve) => child.once("exit", resolve));
  if (process.platform === "win32" || !child.pid) {
    child.kill("SIGTERM");
  } else {
    process.kill(-child.pid, "SIGTERM");
  }
  const didExit = await Promise.race([
    exited.then(() => true),
    new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 5_000)),
  ]);
  if (!didExit) {
    if (process.platform === "win32" || !child.pid) {
      child.kill("SIGKILL");
    } else {
      process.kill(-child.pid, "SIGKILL");
    }
    await exited;
  }
};

const startConfigScript = (
  script: "dev" | "start",
  cwd: string,
  env: NodeJS.ProcessEnv,
) => {
  const child = spawn(npmCommand, ["run", script], {
    cwd,
    env,
    stdio: "pipe",
    detached: process.platform !== "win32",
  });
  let output = "";
  const append = (chunk: Buffer) => {
    output += chunk.toString();
  };
  child.stdout.on("data", append);
  child.stderr.on("data", append);
  const getOutput = () => {
    const exit = child.exitCode ?? child.signalCode;
    if (exit !== null) {
      throw new Error(`npm run ${script} exited (${exit})\n${output}`);
    }
    return output;
  };
  const waitForOutput = (message: string) =>
    expect.poll(getOutput, { timeout: 60_000 }).toContain(message);
  return { child, waitForOutput };
};

const serverStartedMessage = "Server started {";

test.describe("Published config CLI", () => {
  test.setTimeout(30_000);

  test.beforeAll(() => {
    run(
      process.execPath,
      [join(serverDirectory, "scripts", "preparePackage.mjs")],
      serverDirectory,
    );
  });

  test("creates a config project whose build and dev scripts run", async () => {
    test.setTimeout(240_000);
    expect(existsSync(cliPath)).toBe(true);

    const temporaryDirectory = mkdtempSync(
      join(tmpdir(), "prostgles-config-e2e-"),
    );
    const configDirectory = join(temporaryDirectory, "config");
    let configProcess: ReturnType<typeof startConfigScript> | undefined;

    try {
      run(
        process.execPath,
        [cliPath, "create", configDirectory, "--skip-install"],
        serverDirectory,
      );

      expect(existsSync(join(configDirectory, "package.json"))).toBe(true);
      expect(existsSync(join(configDirectory, "tsconfig.json"))).toBe(true);
      expect(existsSync(join(configDirectory, "eslint.config.mjs"))).toBe(true);
      expect(existsSync(join(configDirectory, "AGENTS.md"))).toBe(true);
      expect(existsSync(join(configDirectory, ".env.example"))).toBe(true);
      expect(existsSync(join(configDirectory, ".gitignore"))).toBe(true);
      expect(existsSync(join(configDirectory, "src", "index.ts"))).toBe(true);
      expect(
        existsSync(join(configDirectory, "tests", "deployment.test.ts")),
      ).toBe(true);
      expect(
        existsSync(join(configDirectory, "generated", "DBGeneratedSchema.ts")),
      ).toBe(true);
      const initialGeneratedSchema = readFileSync(
        join(configDirectory, "generated", "DBGeneratedSchema.ts"),
        "utf8",
      );
      expect(initialGeneratedSchema).toContain(
        "export type ClientDBSchema = DBGeneratedSchema;",
      );
      expect(initialGeneratedSchema).toContain("export type ClientSchemas = [");
      expect(initialGeneratedSchema).not.toContain('userType: "default"');
      for (const folder of [
        "accessControl",
        "functions",
        "jobs",
        "tables",
        "services",
      ]) {
        expect(existsSync(join(configDirectory, "src", folder)), folder).toBe(
          true,
        );
      }

      expect(
        readFileSync(join(configDirectory, "package.json"), "utf8"),
      ).toContain(`"dev": "prostgles dev --config ."`);
      expect(
        readFileSync(join(configDirectory, "package.json"), "utf8"),
      ).toContain(`"start": "prostgles start --config ."`);
      expect(
        readFileSync(join(configDirectory, "package.json"), "utf8"),
      ).toContain(`"lint": "eslint ."`);
      expect(
        readFileSync(join(configDirectory, "package.json"), "utf8"),
      ).toContain(`"test": "npm run build`);
      expect(
        readFileSync(join(configDirectory, "package.json"), "utf8"),
      ).toContain(`build/tests/**/*.test.js`);
      expect(
        readFileSync(join(configDirectory, "src", "index.ts"), "utf8"),
      ).toContain(`import { defineConfig } from "@prostgles/app";`);
      expect(
        readFileSync(join(configDirectory, "src", "index.ts"), "utf8"),
      ).not.toContain("db_conn");
      expect(
        readFileSync(join(configDirectory, "src", "index.ts"), "utf8"),
      ).not.toContain("db_name");
      expect(
        readFileSync(join(configDirectory, "src", "index.ts"), "utf8"),
      ).toContain("table_options: tableOptions");
      const envExample = readFileSync(
        join(configDirectory, ".env.example"),
        "utf8",
      );
      expect(envExample).toContain("PRGL_USERNAME=admin");
      expect(envExample.split("\n")).toContain(`${envNames.adminPassword}=`);
      expect(existsSync(join(configDirectory, ".env"))).toBe(true);
      /* Generated env covers app/e2e server URLs, database names and prefixes. */
      expect(envExample).toContain("PROSTGLES_PG_SERVER_URL=");
      expect(envExample).toContain(`${envNames.stateDbName}=config_state`);
      expect(envExample).toContain("PROSTGLES_APP_DB_NAME=");
      expect(envExample).toContain("PROSTGLES_E2E_PG_SERVER_URL=");
      expect(envExample).toContain("PROSTGLES_E2E_DB_NAMES_PREFIX=");
      expect(envExample).toContain("PROSTGLES_TEST_POSTGRES_IMAGE=");
      expect(envExample).not.toContain("PROSTGLES_TEST_DATABASE_URL=");
      const deploymentTest = readFileSync(
        join(configDirectory, "tests", "deployment.test.ts"),
        "utf8",
      );
      expect(deploymentTest).toContain("createTestDeployment");
      expect(deploymentTest).toContain('configId: "config"');
      expect(deploymentTest).toContain('connectProjectAs("admin")');
      expect(deploymentTest).not.toContain('connectProjectAs("default")');
      expect(
        readFileSync(join(configDirectory, ".gitignore"), "utf8"),
      ).toContain("node_modules/");
      expect(
        readFileSync(join(configDirectory, ".gitignore"), "utf8"),
      ).toContain(".env");
      expect(
        readFileSync(join(configDirectory, ".gitignore"), "utf8"),
      ).toContain(".prostgles/test-logs/");
      expect(
        readFileSync(join(configDirectory, "AGENTS.md"), "utf8"),
      ).toContain("not serialization between requests");

      writeFileSync(
        join(configDirectory, "src", "functions", "inferred.functions.ts"),
        `import { createFunctionsDefinerWithContext, defineFunction } from "@prostgles/app";
import type { ProstglesContext } from "@prostgles/app";
import type { DBGeneratedSchema } from "../../generated/DBGeneratedSchema";
import type { services } from "../services/services";

const defineFunctions = createFunctionsDefinerWithContext<
  DBGeneratedSchema,
  ProstglesContext<typeof services>
>();

export const inferredFunctions = defineFunctions({
  cliFunction: defineFunction({
    inputSchema: { message: "string" },
    run: ({ message }, { context, dbo }) => {
      message satisfies string;
      void context.serviceManager.getServiceWithRetries("myService");
      void dbo;
      return { message, length: message.length };
    },
  }),
});
`,
      );
      writeFileSync(
        join(configDirectory, "src", "index.ts"),
        `import { createFunctionGroupDefinerWithContext, defineConfig } from "@prostgles/app";
import type { ProstglesContext } from "@prostgles/app";
import type { DBGeneratedSchema } from "../generated/DBGeneratedSchema";
import { inferredFunctions } from "./functions/inferred.functions";
import { services } from "./services/services";
const defineFunctionGroup = createFunctionGroupDefinerWithContext<
  DBGeneratedSchema,
  ProstglesContext<typeof services>
>();
const prostgles = defineConfig<DBGeneratedSchema>();

export default prostgles({
  id: "typed-cli-test",
  services,
  tableConfig: {},
  onInitSQL: "CREATE TABLE IF NOT EXISTS client_schema_items (id SERIAL PRIMARY KEY, name TEXT NOT NULL)",
  accessControl: [{
    userTypes: ["default"],
    dbPermissions: {
      type: "Custom",
      customTables: [{ tableName: "client_schema_items", select: true }],
    },
  }],
  workspaces: [{
    name: "Configured workspace",
    layout: {
      id: "root",
      type: "tab",
      size: 1,
      activeTabKey: "configured-query",
      items: [{
        id: "configured-query",
        type: "item",
        tableName: null,
        viewType: "sql",
        size: 1,
      }],
    },
    windows: [{
      id: "configured-query",
      type: "sql",
      name: "Configured query",
      sql: "SELECT 1",
    }],
  }],
  functions: {
    public: defineFunctionGroup({
      userFilter: {},
      functions: inferredFunctions,
    }),
  },
  onMount: async ({ context }) => {
    const service = await context.serviceManager
      .getServiceWithRetries("myService", console.log)
      .catch(console.error);
    await service?.endpoints["/hey"](undefined).then(res => {
      res satisfies string;
      console.log("response-is-" + res);
    }).catch(console.error);
  }
});
`,
      );

      const packageJsonPath = join(configDirectory, "package.json");
      const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));
      expect(packageJson.dependencies["@prostgles/app"]).toBe(
        `file:${serverDirectory}`,
      );
      run(
        npmCommand,
        ["install", "--ignore-scripts", "--no-package-lock", "--install-links"],
        configDirectory,
      );

      const helperHookPath = join(
        configDirectory,
        "src",
        "tables",
        "users.tableHooks.ts",
      );
      writeFileSync(helperHookPath, "export const usersTableHooks = {};\n");
      const lintResult = spawnSync(npmCommand, ["run", "lint"], {
        cwd: configDirectory,
        encoding: "utf8",
      });
      expect(lintResult.status, lintResult.stdout + lintResult.stderr).toBe(0);
      rmSync(helperHookPath);

      run(npmCommand, ["test"], configDirectory);

      expect(
        existsSync(join(configDirectory, "build", "src", "index.js")),
      ).toBe(true);

      configProcess = startConfigScript(
        "dev",
        configDirectory,
        getCliEnvironment({
          [envNames.pgServerUrl]: "postgres://usr:psw@127.0.0.1:5432",
          [envNames.stateDbName]: CONFIG_TEST.applicationStateDatabaseName,
          [envNames.appDbName]: CONFIG_TEST.applicationDatabaseName,
          [envNames.uiPort]: "0",
        }),
      );

      await configProcess.waitForOutput(serverStartedMessage);
      const generatedSchema = readFileSync(
        join(configDirectory, "generated", "DBGeneratedSchema.ts"),
        "utf8",
      );
      expect(generatedSchema).toContain(`"cliFunction": (args:`);
      expect(generatedSchema).toContain("message: string;");
      expect(generatedSchema).toContain(
        "Promise<{ message: string; length: number }>;",
      );
      expect(generatedSchema).toContain("export type ClientDBSchema = {");
      expect(generatedSchema).toContain("export type ClientSchemas = [");
      expect(generatedSchema).toContain(
        '{ userType: "default"; schema: DefaultSchema }',
      );
      const defaultSchema = generatedSchema
        .split("export type DefaultSchema = {")[1]
        ?.split("/** Permissive write inputs")[0];
      expect(defaultSchema).toContain(
        '"client_schema_items": DBGeneratedSchema["client_schema_items"]',
      );
      await configProcess.waitForOutput("response-is-Hello from myService!");
    } finally {
      if (configProcess) await stopProcess(configProcess.child);
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  });

  test("the npm package includes licenses and excludes runtime data", () => {
    const runtimeDirectories = [
      "prostgles_media",
      "prostgles_storage",
      "prostgles_backups",
      "prostgles_certificates",
    ];

    const sentinels = runtimeDirectories.map((directory) => {
      const absoluteDirectory = join(serverDirectory, directory);
      const existed = existsSync(absoluteDirectory);
      mkdirSync(absoluteDirectory, { recursive: true });

      const sentinel = join(
        absoluteDirectory,
        `e2e-npm-pack-sentinel-${process.pid}.txt`,
      );
      writeFileSync(sentinel, "must not be published\n");

      return { absoluteDirectory, directory, existed, sentinel };
    });

    try {
      const packedPaths = getPackedPaths(
        run(
          npmCommand,
          ["pack", "--dry-run", "--json", "--ignore-scripts"],
          serverDirectory,
        ),
      );

      expect(packedPaths).toContain("dist/server/src/cli/cli.js");
      expect(packedPaths).toContain("LICENSE");
      expect(packedPaths).toContain("LICENSE-EXCEPTION");
      expect(packedPaths).toContain("dist/server/src/schemaConfig.js");
      expect(packedPaths).toContain("dist/server/src/schemaConfig.d.ts");

      for (const { directory, sentinel } of sentinels) {
        expect(packedPaths).not.toContain(
          `${directory}/${sentinel.split("/").at(-1)}`,
        );
        expect(
          packedPaths.some(
            (packedPath) =>
              packedPath === directory ||
              packedPath.startsWith(`${directory}/`),
          ),
        ).toBe(false);
      }
    } finally {
      for (const { absoluteDirectory, existed, sentinel } of sentinels) {
        rmSync(sentinel, { force: true });

        if (!existed && readdirSync(absoluteDirectory).length === 0) {
          rmdirSync(absoluteDirectory);
        }
      }
    }
  });

  test("runs the start script and applies its access-control rules", async ({
    page: p,
  }) => {
    const page: PageWIds = p;
    test.setTimeout(180_000);
    expect(existsSync(cliPath)).toBe(true);

    const {
      applicationDatabaseName,
      applicationStateDatabaseName,
      configFunctionName,
      configFunctionResult,
      deniedFunctionName,
      deniedTableName,
      port,
      schemaName,
      tableName,
      workspaceName,
      workspaceWindowName,
    } = CONFIG_TEST;
    const connection = new pg.Client({
      host: "127.0.0.1",
      port: 5432,
      user: "usr",
      password: "psw",
      database: "postgres",
    });
    await connection.connect();
    /** The CLI must create both databases. */
    await connection.query(
      `DROP DATABASE IF EXISTS ${applicationStateDatabaseName} WITH (FORCE);`,
    );
    await connection.query(
      `DROP DATABASE IF EXISTS ${applicationDatabaseName} WITH (FORCE);`,
    );

    connection.on("error", console.error);
    await connection.end();

    let configProcess: ReturnType<typeof startConfigScript> | undefined;

    try {
      rmSync(join(configTestDirectory, "node_modules", "@prostgles", "app"), {
        recursive: true,
        force: true,
      });
      run(
        npmCommand,
        ["install", "--ignore-scripts", "--no-package-lock", "--install-links"],
        configTestDirectory,
      );
      const configEnvironment = getCliEnvironment({
        [envNames.pgServerUrl]: "postgres://usr:psw@127.0.0.1:5432/postgres",
        [envNames.stateDbName]: applicationStateDatabaseName,
        [envNames.appDbName]: applicationDatabaseName,
        [envNames.uiPort]: String(port),
        [envNames.adminUsername]: USERS.test_user,
        [envNames.adminPassword]: USERS.test_user,
      });
      configProcess = startConfigScript(
        "start",
        configTestDirectory,
        configEnvironment,
      );
      await configProcess.waitForOutput(serverStartedMessage);

      const url = `http://localhost:${port}`;
      await login(page, USERS.test_user, url);

      const connection = page.locator(
        `[data-key=${JSON.stringify(applicationDatabaseName)}]`,
      );
      await expect(connection).toBeVisible({ timeout: 20_000 });
      await connection
        .locator('[data-command="Connection.openConnection"]')
        .click();
      // Configured workspaces have a fixed layout; use a personal workspace to open views.
      await setOrAddWorkspace(page, "CLI test workspace");
      const tablesList = page.getByTestId("dashboard.menu.tablesSearchList");
      const publishedTableName = [schemaName, tableName].join(".");
      await expect(
        tablesList.locator(`[data-key=${JSON.stringify(publishedTableName)}]`),
      ).toBeVisible();
      await expect(
        tablesList.locator(
          `[data-key=${JSON.stringify([schemaName, deniedTableName].join("."))}]`,
        ),
      ).toBeVisible();

      const publishedRows = await page.evaluate(
        async (qualifiedTableName) =>
          await (window as any).db[qualifiedTableName].find(),
        publishedTableName,
      );
      expect(publishedRows).toEqual([{ id: 1, name: "started from config" }]);

      const configuredWorkspace = await page.evaluate(
        async ({ connectionName, workspaceName }) => {
          const dbs = (window as any).dbs;
          const connection = await dbs.connections.findOne({
            name: connectionName,
          });
          return await dbs.workspaces.findOne(
            { connection_id: connection.id, name: workspaceName },
            { select: { "*": 1, windows: "*" } },
          );
        },
        { connectionName: applicationDatabaseName, workspaceName },
      );
      expect(configuredWorkspace).toMatchObject({
        name: workspaceName,
        windows: [{ name: workspaceWindowName, type: "sql" }],
      });

      const functionsList = page.getByTestId(
        "dashboard.menu.serverSideFunctionsList",
      );
      await expect(
        functionsList.locator(getDataKey(deniedFunctionName)),
      ).not.toBeAttached();
      await functionsList.locator(getDataKey(configFunctionName)).click();

      await page.getByText("Run", { exact: true }).click();

      await expect(page.getByTestId("W_MethodControls")).toContainText(
        configFunctionResult,
      );
    } finally {
      if (configProcess) {
        await stopProcess(configProcess.child);
      }
    }
  });
});
