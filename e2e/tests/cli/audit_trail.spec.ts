import { sidKeyName } from "../../../common/authTypesAndConstants";
import { PERFORMANCE_ATTRIBUTES } from "../../../common/performanceMonitor";
import { AUDIT_TABLE_COLUMN_NAMES } from "../../../server/node_modules/prostgles-types";
import { expect, test } from "../utils/fixtures";
import { rmSync } from "node:fs";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { trackTableRequests } from "../utils/trackTableRequests";
import type {
  SchemaConfig,
  SchemaConfigAccessControl,
} from "../../../server/dist/server/src/schemaConfig";
import {
  createTestDeployment,
  type TestDeployment,
} from "../../../server/dist/server/src/testing";
import { getDataKey } from "../utils/Testing";
import { openTable, type PageWIds } from "../utils/utils";

const sourceColumns = {
  tenant_id: "text NOT NULL",
  id: "integer NOT NULL",
  name: "text NOT NULL",
};

// Composite IDs and separate tables exercise both history filters.
const config = {
  id: "audit-e2e",
  audit: {
    tableName: "audit_events",
    tables: { records: 1, other_records: 1, record_links: 1, reviews: 1 },
  },
  databaseConfig: { sync_users: true },
  connection: {
    table_options: {
      users: {
        card: {
          headerColumn: "name",
          avatarColumn: "username",
          summaryFields: ["id", "status"],
        },
        referenceDisplay: { columns: [{ name: "name" }, { name: "username" }] },
        columns: { username: { renderAs: { type: "Avatar" } } },
      },
      records: {
        icon: "TextBoxOutline",
        card: { headerColumn: "name", subHeaderColumns: ["tenant_id", "id"] },
        auditPaths: [
          ["record_links"],
          [
            {
              table: "record_links",
              on: [{ tenant_id: "tenant_id", id: "record_id" }],
            },
            "reviews",
          ],
        ],
      },
      reviews: {
        label: "Review notes",
        icon: "CommentTextOutline",
        card: { headerColumn: "note" },
      },
      text_versions: {
        sort: [{ key: "id", asc: false }],
        columns: {
          new_text: {
            renderAs: {
              type: "Text Diff",
              params: { oldColumn: "old_text", newColumn: "new_text" },
            },
          },
        },
      },
    },
  },
  tableConfig: {
    users: {
      columns: {
        id: "uuid PRIMARY KEY",
        username: "text NOT NULL",
        name: "text",
        status: "text NOT NULL",
        last_updated: "bigint NOT NULL",
      },
    },
    text_versions: {
      columns: {
        id: "integer PRIMARY KEY",
        old_text: "text",
        new_text: "text",
      },
    },
    records: {
      columns: sourceColumns,
      constraints: { records_pk: "PRIMARY KEY (tenant_id, id)" },
    },
    reviews: { columns: { id: "integer PRIMARY KEY", note: "text" } },
    record_links: {
      columns: {
        id: "integer PRIMARY KEY",
        tenant_id: "text NOT NULL",
        record_id: "integer NOT NULL",
        review_id: "integer REFERENCES reviews(id)",
      },
      constraints: {
        parent:
          "FOREIGN KEY (tenant_id, record_id) REFERENCES records(tenant_id, id)",
      },
    },
    other_records: {
      columns: {
        ...sourceColumns,
        details: "jsonb",
        optional_value: "text",
        amount: "integer",
        enabled: "boolean",
      },
      constraints: { other_records_pk: "PRIMARY KEY (tenant_id, id)" },
    },
    unaudited: { columns: { id: "integer PRIMARY KEY" } },
  },
} satisfies SchemaConfig;

const unnamedActorUsername = "untitled-actor";
let deployment: TestDeployment;
let disposeDeployment: (() => Promise<void>) | undefined;
let configPath: string;
let sessionId: string;
let restrictedSessionId: string;
let accessRuleId: number;
let auditRequests: ReturnType<typeof trackTableRequests>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  configPath = createConfigTestProject(config);
  deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    users: [
      { key: "admin", type: "admin" },
      { key: unnamedActorUsername, type: "admin" },
      { key: "default", username: "restricted", type: "default" },
    ],
    logPath: test.info().outputPath("audit-server.log"),
    seed: async ({ stateDatabase, projectDatabase }) => {
      await stateDatabase.query(
        "UPDATE users SET name = 'Audit Administrator' WHERE username = 'admin'",
      );
      const session = await stateDatabase.query(
        "SELECT id FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'admin')",
      );
      sessionId = session.rows[0].id;
      const restrictedSession = await stateDatabase.query(
        "SELECT id FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'restricted')",
      );
      restrictedSessionId = restrictedSession.rows[0].id;
      const linkedHistoryPermissions = {
        type: "Custom",
        customTables: [
          { tableName: "records", select: true },
          {
            tableName: "record_links",
            select: {
              fields: "*",
              forcedFilterDetailed: {
                $and: [{ fieldName: "id", type: "=", value: 1 }],
              },
            },
          },
          { tableName: "reviews", select: { fields: { id: 1 } } },
        ],
      } satisfies SchemaConfigAccessControl["dbPermissions"];
      const rule = await stateDatabase.query(
        `
        INSERT INTO access_control (database_id, "dbPermissions", "dbsPermissions")
        SELECT d.id, $2, '{"createWorkspaces":true}'
        FROM database_configs d JOIN connections c USING (db_name, db_host, db_port)
        WHERE c.name = $1 RETURNING id
      `,
        [config.id, linkedHistoryPermissions],
      );
      accessRuleId = rule.rows[0].id;
      await stateDatabase.query(
        "INSERT INTO access_control_user_types (access_control_id, user_type) VALUES ($1, 'default')",
        [accessRuleId],
      );
      await stateDatabase.query(
        "INSERT INTO access_control_connections (access_control_id, connection_id) SELECT $1, id FROM connections WHERE name = $2",
        [accessRuleId, config.id],
      );
      await stateDatabase.query(
        `INSERT INTO workspaces (connection_id, user_id, name, last_updated)
         SELECT c.id, u.id, 'Audit tests', 0
         FROM connections c CROSS JOIN users u
         WHERE c.name = $1 AND u.username IN ('admin', 'restricted')`,
        [config.id],
      );

      await projectDatabase.query(
        "INSERT INTO text_versions VALUES (1, $1, $2), (2, NULL, 'added text'), (3, 'removed text', NULL), (4, 'clear text', ''), (5, 'a🐈bKEEPx', 'a🐕bKEEPy'), (6, 'same text', 'same text')",
        ['first line\n  old "value"\n', 'first line\n  new "value"\n'],
      );
      await projectDatabase.query(`
        INSERT INTO records VALUES ('a', 1, 'original'), ('b', 1, 'other tenant'), ('a', 2, 'other row');
        INSERT INTO records VALUES ('linked', 2, 'linked parent');
        INSERT INTO reviews VALUES (10, 'shared review'), (11, 'private review'), (12, 'unrelated review');
        INSERT INTO record_links VALUES (1, 'linked', 2, 10), (2, 'linked', 2, 10), (3, 'linked', 2, 11), (4, 'a', 2, 12);
        INSERT INTO other_records VALUES ('a', 1, 'other entity');
        UPDATE records SET name = 'updated' WHERE tenant_id = 'a' AND id = 1;
        INSERT INTO unaudited VALUES (1);
      `);
    },
  });
  disposeDeployment = deployment.dispose;
});

test.afterAll(async () => {
  await disposeDeployment?.();
  if (configPath) rmSync(configPath, { recursive: true, force: true });
});

test.beforeEach(async ({ page }) => {
  auditRequests = trackTableRequests(page, config.audit.tableName);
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
});

const openParentHistory = async (page: PageWIds) => {
  await page
    .getByTestId("dashboard.menu.tablesSearchList")
    .locator(getDataKey("records"))
    .click();
  await page
    .locator('[data-table-name="records"]')
    .getByRole("row")
    .filter({ hasText: "linked parent" })
    .getByTestId("dashboard.window.viewEditRow")
    .click();
  await page.getByTestId("AuditTrail.open").click();
  const history = page.getByRole("dialog").filter({ hasText: "History ·" });
  const rows = history.getByTestId("TableBody").getByRole("row");
  const toggle = history.getByText("Include linked records");
  const { table_name, new_id } = AUDIT_TABLE_COLUMN_NAMES;
  const tableCells = rows.locator(
    `[${PERFORMANCE_ATTRIBUTES.column}="${table_name}"]`,
  );
  const recordCells = rows.locator(
    `[${PERFORMANCE_ATTRIBUTES.column}="${new_id}"]`,
  );
  await expect(rows).toHaveCount(1);
  return { history, rows, toggle, tableCells, recordCells };
};

test("linked history respects intermediate row permissions and masks snapshots", async ({
  page,
}) => {
  const reviewRequests = trackTableRequests(page, "reviews");
  await page.context().clearCookies();
  await page.context().addCookies(deployment.storageStateAs("default").cookies);
  await page.goto(deployment.endpoint);
  await expect(page).toHaveURL(deployment.dashboardUrl);
  const { rows, history, toggle, recordCells } = await openParentHistory(page);
  auditRequests.length = 0;
  reviewRequests.length = 0;
  await toggle.click();
  await expect(rows).toHaveCount(3);
  expect(auditRequests).toMatchObject([{ command: "find" }]);
  expect(reviewRequests).toHaveLength(0);
  await expect(rows).toContainText([
    "Record Links",
    "Review notes",
    "linked parent",
  ]);
  await expect(recordCells).toContainText(["id=1", "id=10", "linked parent"]);
  await expect(history).not.toContainText("shared review");
  await expect(history).not.toContainText("private review");
});

test("linked history follows current composite links and shows each event once", async ({
  page,
}) => {
  const { rows, history, toggle, tableCells, recordCells } =
    await openParentHistory(page);
  const fullscreen = history.getByTestId("Popup.toggleFullscreen");
  const fullWidth = await page.evaluate(() => `${window.innerWidth}px`);
  await fullscreen.click();
  await toggle.click();
  await expect(rows).toHaveCount(6);
  await expect(history).toHaveCSS("width", fullWidth);
  await fullscreen.click();
  await expect(history).not.toHaveCSS("width", fullWidth);
  await expect(rows.filter({ hasText: "shared review" })).toHaveCount(1);
  await expect(history).not.toContainText("unrelated review");
  await expect(history.locator(".table-column-label")).toContainText([
    "Table",
    "Record",
  ]);
  await expect(tableCells.first()).toHaveText("Record Links");
  const reviews = tableCells.filter({ hasText: "Review notes" });
  await expect(reviews.locator("svg")).toHaveCount(2);
  await expect(recordCells.first()).toHaveText("id=3");
  await expect(recordCells).toContainText(["shared review", "linked parent"]);
  await expect(recordCells.last()).toContainText("linked · 2");
  await expect(history.getByTestId("Pagination.lastPage")).toHaveCount(0);
  const setPageSize = async (size: number) => {
    await history.getByTestId("Pagination.pageSize").click();
    await page
      .getByTestId("Pagination.pageSize")
      .locator(getDataKey(String(size)))
      .click();
  };
  await setPageSize(5);
  await expect(rows).toHaveCount(5);
  await history.getByTestId("SearchList.Input").fill("INSERT");
  await history
    .getByRole("option")
    .getByText("INSERT", { exact: true })
    .click();
  const expandFilter = history.getByTitle("Click to expand/collapse");
  await expect(expandFilter).toBeVisible();
  await history.getByTestId("Pagination.nextPage").click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("linked parent");
  await expandFilter.click();
  await expect(history.getByTestId("Pagination.page")).toHaveValue("2");
  await history.getByTestId("FilterWrapper.deleteFilter").click();
  await expect(rows).toHaveCount(5);

  /* Reset the page and resize in a single query, including one lookahead row. */
  await history.getByTestId("Pagination.nextPage").click();
  await expect(rows).toHaveCount(1);
  auditRequests.length = 0;
  await setPageSize(10);
  await expect(rows).toHaveCount(6);
  await expect(history.getByTestId("Pagination.page")).toHaveValue("1");
  const pageRequests = auditRequests.filter(
    ({ param2 }) => param2?.offset != null,
  );
  expect(pageRequests).toMatchObject([
    { command: "find", param2: { offset: 0, limit: 11 } },
  ]);

  const client = await deployment.connectProjectAs(unnamedActorUsername);
  try {
    await client.db.reviews!.update!({ id: 10 }, { note: "reviewed again" });
    await expect(recordCells.first()).toHaveText("reviewed again");
    await expect(recordCells).toContainText([
      "reviewed again",
      "shared review",
    ]);
    await expect(rows.filter({ hasText: "reviewed again" })).toHaveCount(1);
    await client.db.record_links!.update!({ id: 3 }, { tenant_id: "a" });
    await expect(rows.last()).toContainText("linked parent");
    await expect(history).not.toContainText("private review");
    await toggle.click();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("linked parent");
  } finally {
    client.disconnect();
  }
});

test("history is scoped to the row, newest first, live, and read-only", async ({
  page,
}) => {
  await openTable(page, "records", true);
  const row = page
    .locator('[data-table-name="records"]')
    .getByRole("row")
    .filter({ hasText: "updated" });
  await row.getByTestId("dashboard.window.viewEditRow").click();
  const form = page
    .getByRole("dialog")
    .filter({ has: page.getByTestId("SmartForm") });
  /* History reuses the record title/icon and omits form-only controls. */
  const formTitle = form.getByTestId("SmartForm.header.tableIconAndName");
  await expect(formTitle).toHaveText("updated");
  await form.getByTestId("AuditTrail.open").click();
  const history = page.getByRole("dialog").filter({ hasText: "History ·" });
  const historyHeader = history.getByTestId("Popup.header");
  const historyTitle = historyHeader.getByRole("heading", { level: 4 });
  const historySubtitle = historyHeader.getByRole("heading", { level: 6 });
  await expect(historyTitle).toHaveText(await formTitle.innerText());
  await expect(historySubtitle).toHaveText("History · Records");
  expect((await historySubtitle.boundingBox())?.x).toBe(
    (await historyTitle.boundingBox())?.x,
  );
  expect(
    await historyHeader.locator("svg path").first().getAttribute("d"),
  ).toBe(await formTitle.locator("svg path").getAttribute("d"));
  await expect(history.getByTestId("AuditTrail.open")).toHaveCount(0);
  await expect(history.getByTitle("Show card")).toHaveCount(0);
  const rows = history.getByTestId("TableBody").getByRole("row");
  await expect(history.locator(".table-column-label")).toHaveText([
    "Time",
    "Action",
    "User",
    "Execution context",
    "Changes",
  ]);
  /* Change details receive more width than the time and action columns. */
  const headers = history.getByRole("columnheader");
  const timeWidth = (await headers.nth(0).boundingBox())!.width;
  const actionWidth = (await headers.nth(1).boundingBox())!.width;
  const changesWidth = (await headers
    .filter({ hasText: "Changes" })
    .boundingBox())!.width;
  expect(changesWidth).toBeGreaterThan(timeWidth);
  expect(changesWidth).toBeGreaterThan(actionWidth);
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("UPDATE");
  await expect(rows.nth(1)).toContainText("INSERT");
  await expect(rows.nth(1).getByRole("cell").nth(3)).toBeEmpty();
  await expect(rows.first().locator('span[title*="seconds"]')).toHaveCount(1);
  await expect(rows.first().locator("time")).toHaveText(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
  );
  await expect(history).not.toContainText("other tenant");
  await expect(history).not.toContainText("other row");
  await expect(history).not.toContainText("other entity");
  await expect(history.getByTestId("dashboard.window.viewEditRow")).toHaveCount(
    0,
  );
  await expect(history.getByTestId("SmartForm.update")).toHaveCount(0);
  await expect(history.getByTestId("SmartForm.delete")).toHaveCount(0);

  /* Header search and suggestions stay scoped to this record's history. */
  const search = historyHeader.getByTestId("SearchList.Input");
  /* Configured columns exclude hidden table names and unrelated users. */
  for (const term of ["records", "admin"]) {
    await search.fill(term);
    await expect(history.getByTestId("SearchList.List")).toContainText(
      "No results",
    );
  }
  await search.fill("records");
  await expect(history.getByTestId("SearchList.List")).toContainText(
    "No results",
  );
  await search.press("Enter");
  await expect(rows).toHaveCount(0);
  await history.getByTitle("Click to expand/collapse").click();
  await history.getByTestId("FilterWrapper.deleteFilter").click();
  await expect(rows).toHaveCount(2);
  await search.fill("other tenant");
  await expect(history.getByTestId("SearchList.List")).toContainText(
    "No results",
  );
  await search.press("Enter");
  await expect(rows).toHaveCount(0);
  await history.getByTitle("Click to expand/collapse").click();
  await history.getByTestId("FilterWrapper.deleteFilter").click();
  await expect(rows).toHaveCount(2);
  /* JSON suggestion titles expose the full value instead of object coercion. */
  await search.fill("updated");
  const updatedRowSuggestion = history
    .getByTestId("SearchList.List")
    .getByRole("option")
    .filter({ hasText: "Changes:" });
  await expect(updatedRowSuggestion).toBeVisible();
  expect(
    JSON.parse((await updatedRowSuggestion.getAttribute("title")) ?? "null"),
  ).toEqual({ name: ["original", "updated"] });
  await search.fill("UPDATE");
  await history
    .getByTestId("SearchList.List")
    .getByText("UPDATE", { exact: true })
    .click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("UPDATE");

  const summary = rows.first().getByTitle("View JSON diff");
  await expect(summary.locator("strong")).toHaveText("name");
  await expect(summary.locator("del")).toHaveText("original");
  await expect(summary).toHaveCSS("font-weight", "400");
  await expect(summary.locator("del")).toHaveCSS("font-weight", "400");
  await expect(summary.locator("strong")).toHaveCSS("font-weight", "700");
  await expect(summary.locator("del")).toHaveCSS(
    "text-decoration-line",
    "line-through",
  );
  await expect(summary.locator("del + span")).toHaveText("updated");
  await expect(summary).toHaveCSS("color", "rgb(30, 64, 175)");
  await summary.click();
  const diff = page.getByRole("dialog").filter({ hasText: "JSON diff" });
  await expect(diff.locator(".view-line").first()).toHaveCSS(
    "text-align",
    "left",
  );
  await diff.getByTitle("Side-by-side diff").click();
  await expect(
    diff.locator(".original .view-lines[role=presentation]"),
  ).toContainText("original");
  await expect(
    diff.locator(".modified .view-lines[role=presentation]"),
  ).toContainText("updated");
  await diff.getByTitle("Inline diff").click();
  await expect(diff.getByText("Before", { exact: true })).toHaveCount(0);
  await diff.getByTestId("Popup.close").click();

  const client = await deployment.connectProjectAs("admin");
  try {
    await expect
      .poll(() => client.db.users!.findOne!({ username: "admin" }))
      .toMatchObject({ name: "Audit Administrator" });
    await client.db.records!.update!(
      { tenant_id: "a", id: 1 },
      { name: "live change", id: 10 },
    );
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("Audit Administrator");
    /* The actor's name and single avatar share one record button. */
    const actor = rows.first().getByRole("cell").nth(2);
    await expect(actor.getByRole("button")).toHaveCount(1);
    await expect(actor.getByRole("button")).toContainText(
      "Audit Administrator",
    );
    await expect(actor.getByRole("img")).toHaveCount(1);
    await expect(actor.getByRole("img", { name: "admin" })).toBeVisible();
    await expect(rows.first()).not.toContainText('"type":');
    const updatedSummary = rows.first().getByTitle("View JSON diff");
    await expect(updatedSummary.locator("strong")).toHaveText(["id", "name"]);
    await expect(updatedSummary.locator("del")).toHaveText(["1", "updated"]);
    await expect(updatedSummary.locator("del + span")).toHaveText([
      "10",
      "live change",
    ]);
    await rows.first().getByTitle("View JSON diff").click();
    await expect(
      diff.locator(".modified .view-lines[role=presentation]"),
    ).toContainText("live change");
    await diff.getByTestId("Popup.close").click();
  } finally {
    client.disconnect();
  }
  await history.getByTitle("Click to expand/collapse").click();
  await history.getByTestId("FilterWrapper.deleteFilter").click();
  await expect(rows).toHaveCount(3);
  /* Actor suggestions and Enter search follow the configured username join. */
  await search.fill("restricted");
  await expect(history.getByTestId("SearchList.List")).toContainText(
    "No results",
  );
  await search.fill("admin");
  const actorSuggestion = history
    .getByTestId("SearchList.List")
    .getByRole("option")
    .filter({ hasText: "User.username:" });
  await expect(actorSuggestion).toHaveCount(1);
  await actorSuggestion.click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("live change");
  await history.getByTitle("Click to expand/collapse").click();
  await history.getByTestId("FilterWrapper.deleteFilter").click();
  await expect(rows).toHaveCount(3);
  await search.fill("admin");
  await expect(actorSuggestion).toBeVisible();
  await search.press("Enter");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("live change");
  await history.getByTitle("Click to expand/collapse").click();
  await history.getByTestId("FilterWrapper.deleteFilter").click();
  await expect(rows).toHaveCount(3);
  await history.getByTestId("Popup.close").click();
  await expect(history).toHaveCount(0);
  await expect(form).toBeVisible();
  await form.getByTestId("AuditTrail.open").click();
  await expect(rows).toHaveCount(3);
});

test("rows without auditing have no history button", async ({ page }) => {
  await openTable(page, "unaudited", true);
  await page.getByTestId("dashboard.window.viewEditRow").click();
  await expect(page.getByTestId("SmartForm")).toBeVisible();
  await expect(page.getByTestId("AuditTrail.open")).toHaveCount(0);
});

test("card history stays on the original record after realtime deletion", async ({
  page,
}) => {
  await openTable(page, "records", true);
  const table = page.locator('[data-table-name="records"]');
  await table.getByTestId("dashboard.window.menu").click();
  await page.getByText("Display options", { exact: true }).click();
  await page
    .getByTestId("table.options.displayMode")
    .locator('[data-key="card"]')
    .click();
  await page.getByTestId("table.options.cardView.groupBy").click();
  await page
    .getByTestId("SearchList.List")
    .locator('[data-key="tenant_id"]')
    .click();
  await page.keyboard.press("Escape");
  const card = page
    .getByTestId("CardView.row")
    .filter({ hasText: "other tenant" });
  await expect(card.getByTestId("CardView.DragHeader")).toBeVisible();
  await card.hover();
  const historyButton = card.getByTestId("AuditTrail.open");
  const editButton = card.getByTestId("dashboard.window.viewEditRow");
  await expect(editButton).toBeVisible();
  const historyBox = await historyButton.boundingBox();
  const editBox = await editButton.boundingBox();
  expect(historyBox!.y).toBe(editBox!.y);
  expect(historyBox!.height).toBe(editBox!.height);
  expect(historyBox!.x + historyBox!.width).toBeLessThanOrEqual(editBox!.x);
  await historyButton.click({ position: { x: 8, y: 8 } });
  const history = page.getByRole("dialog").filter({ hasText: "History ·" });
  const historyRows = history.getByTestId("TableBody").getByRole("row");
  await expect(historyRows).toHaveCount(1);
  const summary = history.getByTitle("View JSON diff");
  await expect(summary).toContainText("other tenant");
  await expect(summary.locator("del")).toHaveCount(0);
  await expect(summary).not.toContainText("—");
  await expect(summary).toHaveCSS("color", "rgb(22, 101, 52)");
  await summary.click();
  const diff = page.getByRole("dialog").filter({ hasText: "JSON diff" });
  await expect(
    diff.locator(".modified .view-lines[role=presentation]"),
  ).toContainText("other tenant");
  await diff.getByTestId("Popup.close").click();
  await expect(page.getByTestId("SmartForm")).toHaveCount(0);

  await history.getByTestId("SearchList.Input").fill("INSERT");
  await history
    .getByRole("option")
    .getByText("INSERT", { exact: true })
    .click();
  const client = await deployment.connectProjectAs("admin");
  try {
    await client.db.records!.delete!({ tenant_id: "b", id: 1 });
    await expect(card).toHaveCount(0);
    await expect(
      history.getByRole("heading", { name: "other tenant" }),
    ).toBeVisible();
    await expect(historyRows).toHaveCount(1);
    await history.getByTitle("Click to expand/collapse").click();
    await history.getByTestId("FilterWrapper.deleteFilter").click();
    await expect(historyRows).toContainText(["DELETE", "INSERT"]);
    await history.getByTestId("Popup.close").click();
    await expect(history).toHaveCount(0);

    await openTable(page, "audit_events", true);
    await expect(
      page
        .locator('[data-table-name="audit_events"] .table-column-label')
        .filter({ hasText: /\S/ }),
    ).toHaveText([
      "Time",
      "Action",
      "Table",
      "User",
      "Execution context",
      "Changes",
    ]);
    const auditRows = page
      .locator('[data-table-name="audit_events"]')
      .getByTestId("TableBody")
      .getByRole("row");
    await expect(auditRows.first()).toContainText("DELETE");
    await expect(auditRows.first()).toContainText("Audit Administrator");
    await expect(
      auditRows.first().locator('span[title*="seconds"]'),
    ).toHaveCount(1);
    await expect(auditRows.first().locator("time")).toHaveText(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    );
    const deleted = page
      .locator('[data-table-name="audit_events"]')
      .getByRole("row")
      .filter({ hasText: "DELETE" })
      .getByTitle("View JSON diff");
    await expect(deleted.locator("del")).toHaveCount(0);
    await expect(deleted).toContainText("other tenant");
    await expect(deleted).not.toContainText("→");
    await expect(deleted).toHaveCSS("color", "rgb(153, 27, 27)");
    await deleted.click();
    await diff.getByTitle("Side-by-side diff").click();
    await expect(
      diff.locator(".original .view-lines[role=presentation]"),
    ).toContainText("other tenant");
    await diff.getByTestId("Popup.close").click();
    const auditTable = page.locator('[data-table-name="audit_events"]');
    await auditTable.getByTestId("dashboard.window.toggleFilterBar").click();
    /* Ordinary search columns use their configured labels too. */
    for (const [term, label] of [
      [new Date().getUTCFullYear().toString(), "Time"],
      ["DELETE", "Action"],
      ["records", "Table"],
    ] as const) {
      await auditTable.getByTestId("SearchList.Input").fill(term);
      await expect(
        auditTable
          .getByTestId("SearchList.List")
          .getByText(`${label}:`, { exact: true })
          .first(),
      ).toBeVisible();
    }
    /* The main table reuses the configured actor search from row history. */
    await auditTable.getByTestId("SearchList.Input").fill("admin");
    await auditTable
      .getByTestId("SearchList.List")
      .getByRole("option")
      .filter({ hasText: "User.username:" })
      .click();
    await expect(auditRows).toHaveCount(2);
    await expect(
      auditRows.filter({ hasText: "Audit Administrator" }),
    ).toHaveCount(2);
    /* Searching again retains the existing nested user filter. */
    await auditTable.getByTestId("SearchList.Input").fill("admin");
    await expect(
      auditTable
        .getByTestId("SearchList.List")
        .getByRole("option")
        .filter({ hasText: "User.username:" }),
    ).toBeVisible();
    await auditTable.getByTestId("SearchList.Input").fill("");
    await auditTable.getByTitle("Click to expand/collapse").click();
    await auditTable.getByTestId("FilterWrapper.deleteFilter").click();
    await auditTable.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    const contextColumn = page
      .locator('[data-key="db_context"]')
      .getByRole("checkbox");
    await expect(contextColumn).not.toBeChecked();
    await page.locator('[data-key="db_context"]').click();
    await page.keyboard.press("Escape");
    await expect(auditTable.locator(".table-column-label")).toContainText([
      "Db Context",
    ]);
    await auditTable.getByTestId("dashboard.window.menu").click();
    await page.getByText("Columns", { exact: true }).click();
    await expect(contextColumn).toBeChecked();
    await page.keyboard.press("Escape");
    await auditTable.getByTestId("dashboard.window.menu").click();
    await page.getByText("Display options", { exact: true }).click();
    await page
      .getByTestId("table.options.displayMode")
      .locator('[data-key="card"]')
      .click();
    await page.keyboard.press("Escape");
    await expect(auditTable.getByTestId("CardView.row").first()).toContainText(
      "Audit Administrator",
    );
  } finally {
    client.disconnect();
  }
});

test("audit users compose the configured reference fields when the title is empty", async ({
  page,
}) => {
  const client = await deployment.connectProjectAs(unnamedActorUsername);
  try {
    await client.db.records!.insert!({
      tenant_id: "fallback",
      id: 1,
      name: "username fallback",
    });
    await openTable(page, "audit_events", true);
    const row = page
      .locator('[data-table-name="audit_events"]')
      .getByTestId("TableBody")
      .getByRole("row")
      .first();
    await expect(row).toContainText("username fallback");
    await expect(row).toContainText(unnamedActorUsername);
    await expect(row).not.toContainText('"type":');
    /* A null title keeps the username as text and a single avatar. */
    const actor = row.getByRole("cell").filter({
      has: page.getByRole("img", { name: unnamedActorUsername }),
    });
    await expect(actor.getByRole("button")).toHaveCount(1);
    await expect(actor.getByRole("button")).toContainText(unnamedActorUsername);
    await expect(actor.getByRole("img")).toHaveCount(1);
    await expect(
      actor.getByRole("img", { name: unnamedActorUsername }),
    ).toBeVisible();
    await expect(actor.getByText("NULL", { exact: true })).toBeVisible();
    await actor.getByTestId("LinkedColumn.OpenRecord").click();
    const details = page.getByRole("dialog").last();
    const users = details.getByTestId("SmartCardList");
    await expect(users.locator(".SmartCard")).toHaveCount(1);
    await expect(
      users.getByRole("img", { name: unnamedActorUsername }),
    ).toBeVisible();
    await expect(users.locator("label")).toHaveText(["Id", "Status"]);
    await users.getByRole("button", { name: "More details" }).click();
    await expect(users.locator("label")).toContainText(["Last Updated"]);
    await expect(details.locator(".SmartCardListControls")).toHaveCount(0);
    await expect(details.getByTestId("Popup.header")).toHaveCount(0);
    await users.getByRole("button", { name: "Close", exact: true }).click();
    await expect(details).toHaveCount(0);
  } finally {
    client.disconnect();
  }
});

test("audit users respect user table and title permissions", async ({
  page,
}) => {
  const recordName = "audit actor permissions";
  const client = await deployment.connectProjectAs("admin");
  try {
    await client.db.records!.insert!({
      tenant_id: "permissions",
      id: 1,
      name: recordName,
    });
  } finally {
    client.disconnect();
  }
  const state = await deployment.connectStateAs("admin");
  try {
    const admin = await state.db.users!.findOne({ username: "admin" });
    for (const canReadUsers of [true, false]) {
      await state.db.access_control!.update(
        { id: accessRuleId },
        {
          dbPermissions: {
            type: "Custom",
            customTables: [
              { tableName: "records", select: true },
              { tableName: "audit_events", select: true },
              {
                tableName: "users",
                select:
                  canReadUsers ? { fields: { id: 1, username: 1 } } : false,
              },
            ],
          },
        },
      );
      await page.context().clearCookies();
      await page
        .context()
        .addCookies(deployment.storageStateAs("default").cookies);
      await page.goto(deployment.endpoint);
      await expect(page).toHaveURL(deployment.dashboardUrl);
      await openTable(page, "audit_events", true);
      const row = page
        .locator('[data-table-name="audit_events"]')
        .getByTestId("TableBody")
        .getByRole("row")
        .filter({ hasText: recordName });
      await expect(row).toContainText(canReadUsers ? "admin" : admin!.id);
      await expect(row).not.toContainText("Audit Administrator");
      const auditTable = page.locator('[data-table-name="audit_events"]');
      if (!(await auditTable.getByTestId("SmartFilterBar").isVisible())) {
        await auditTable
          .getByTestId("dashboard.window.toggleFilterBar")
          .click();
      }
      await auditTable.getByTestId("SearchList.Input").fill("admin");
      const suggestions = auditTable.getByTestId("SearchList.List");
      await expect(suggestions).toContainText(
        canReadUsers ? "User.Username:" : '"type":',
      );
      await auditTable.getByTestId("SearchList.Input").fill("");
      if (canReadUsers) {
        await expect(
          row.locator('[data-command^="LinkedColumn.OpenRecord"]'),
        ).toHaveCount(1);
        await expect(row).not.toContainText('"type":');
        await row.getByTestId("LinkedColumn.OpenRecord").click();
        const details = page.getByRole("dialog").last();
        await expect(details.locator("label")).toHaveText(["Id"]);
        await expect(details).not.toContainText("Audit Administrator");
        await expect(
          details.getByRole("button", { name: "More details" }),
        ).toHaveCount(0);
        await details.getByTestId("Popup.close").click();
      } else {
        await expect(row.getByTestId("LinkedColumn.OpenRecord")).toHaveCount(0);
      }
    }
  } finally {
    state.disconnect();
  }
});

for (const restriction of [
  "row identifiers",
  "audit table",
  "audit columns",
] as const) {
  test(`insufficient privileges for ${restriction} keeps the dashboard usable`, async ({
    page,
  }) => {
    const state = await deployment.connectStateAs("admin");
    try {
      await state.db.access_control!.update(
        { id: accessRuleId },
        {
          dbPermissions: {
            type: "Custom",
            customTables: [
              {
                tableName: "records",
                select:
                  restriction === "row identifiers" ?
                    { fields: { name: 1 } }
                  : true,
              },
              {
                tableName: "audit_events",
                select:
                  restriction === "audit table" ? false
                  : restriction === "audit columns" ?
                    { fields: { operation: 1, new_row: 1 } }
                  : true,
              },
            ],
          },
        },
      );
    } finally {
      state.disconnect();
    }
    // Permission reloads can disconnect clients while they are connecting.
    await expect(async () => {
      const client = await deployment.connectProjectAs("default");
      try {
        const records = client.tableSchema?.find(
          (table) => table.name === "records",
        );
        expect(records).toBeDefined();
        if (restriction === "row identifiers") {
          expect(records).toHaveProperty(
            "audit.error",
            "Insufficient privileges",
          );
        } else {
          const auditTable = client.tableSchema?.find(
            (table) => table.name === "audit_events",
          );
          if (restriction === "audit table") {
            expect(auditTable).toBeUndefined();
          } else {
            expect(
              auditTable?.columns
                .filter((column) => column.select)
                .map((column) => column.name)
                .sort(),
            ).toEqual(["new_row", "operation"]);
          }
        }
      } finally {
        client.disconnect();
      }
    }).toPass({ timeout: 10_000 });
    await page.context().clearCookies();
    await page.context().addCookies([
      {
        name: sidKeyName,
        value: restrictedSessionId,
        url: deployment.endpoint,
      },
    ]);
    await page.goto(deployment.endpoint);
    await expect(page).toHaveURL(deployment.dashboardUrl);
    await openTable(page, "records", true);
    const table = page.locator('[data-table-name="records"]');
    await table.getByTestId("dashboard.window.menu").click();
    await page.getByText("Display options", { exact: true }).click();
    await page
      .getByTestId("table.options.displayMode")
      .locator('[data-key="card"]')
      .click();
    await page.keyboard.press("Escape");
    const button = page.getByTestId("AuditTrail.open").first();
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAttribute("title", "Insufficient privileges");
    await expect(page.getByTestId("ProjectConnection.error")).toHaveCount(0);
  });
}

test("audit diffs render and search changed values while preserving full snapshots", async ({
  page,
}) => {
  const client = await deployment.connectProjectAs("admin");
  try {
    const recordId = { tenant_id: "diff", id: 2 };
    await client.db.other_records!.insert!({
      ...recordId,
      name: "JSON diff values",
      details: { nested: { value: "BeforeMarker" }, items: [false, 0] },
      optional_value: null,
      amount: 0,
      enabled: false,
    });
    await client.db.other_records!.update!(recordId, {
      details: { nested: { value: "AfterMarker" }, items: [] },
      optional_value: "",
      amount: 1,
      enabled: true,
    });
    const audit = await client.db.audit_events!.findOne!(
      { table_name: "other_records", operation: "UPDATE" },
      {
        select: {
          changes: { $jsonb_diff: ["old_row", "new_row"] },
          unchanged: { $jsonb_diff: ["new_row", "new_row"] },
        },
      },
    );
    expect(audit?.unchanged).toEqual({});
    expect(audit?.changes).toMatchObject({
      amount: ["0", "1"],
      enabled: ["false", "true"],
      optional_value: [null, ""],
    });
    const [oldDetails, newDetails] = audit?.changes.details ?? [];
    if (typeof oldDetails !== "string" || typeof newDetails !== "string") {
      throw new Error("Expected JSON text for both changed details snapshots");
    }
    await openTable(page, "other_records", true);
    await page
      .locator('[data-table-name="other_records"]')
      .getByRole("row")
      .filter({ hasText: "JSON diff values" })
      .getByTestId("dashboard.window.viewEditRow")
      .click();
    await page.getByTestId("AuditTrail.open").click();
    const history = page.getByRole("dialog").filter({ hasText: "History ·" });
    const summary = history.getByTitle("View JSON diff").first();
    await expect(history.getByText("Include linked records")).toHaveCount(0);
    await expect(summary.locator("strong")).toHaveText([
      "amount",
      "details",
      "enabled",
      "optional_value",
    ]);
    await expect(summary.locator("del")).toHaveText([
      "0",
      oldDetails,
      "false",
      "null",
    ]);
    await expect(summary.locator("del + span")).toHaveText([
      "1",
      newDetails,
      "true",
      "",
    ]);
    await summary.click();
    const diff = page
      .getByRole("dialog")
      .filter({ hasText: "JSON diff" })
      .last();
    await diff.getByTitle("Side-by-side diff").click();
    for (const side of ["original", "modified"]) {
      await expect(
        diff.locator(`.${side} .view-lines[role=presentation]`),
      ).toContainText("JSON diff values");
    }
    await diff.getByTestId("Popup.close").click();
    const search = history
      .getByTestId("Popup.header")
      .getByTestId("SearchList.Input");
    const rows = history.getByTestId("TableBody").getByRole("row");
    await search.fill("UPDATE");
    await history
      .getByRole("option")
      .getByText("UPDATE", { exact: true })
      .click();
    await expect(rows).toHaveCount(1);
    const collapsedFilter = (label: string) =>
      history.locator(".FilterWrapper_MinimisedRoot").filter({
        has: page.getByText(label, { exact: true }),
      });
    const removeFilter = async (label: string) => {
      await collapsedFilter(label).click();
      const deleteFilter = history.getByTestId("FilterWrapper.deleteFilter");
      await deleteFilter.click();
      await expect(deleteFilter).toHaveCount(0);
    };

    await search.fill("beforemarker");
    await expect(history.getByRole("option")).toHaveCount(1);
    await history.getByTitle("Match case", { exact: true }).click();
    await expect(history.getByTestId("SearchList.List")).toContainText(
      "No results",
    );
    await search.fill("BeforeMarker");
    await expect(history.getByRole("option").locator("strong")).toHaveText(
      "BeforeMarker",
    );
    await history.getByTitle("Match case", { exact: true }).click();

    /* Unchanged values are excluded from suggestions and Enter filters. */
    await search.fill("JSON diff values");
    await expect(history.getByTestId("SearchList.List")).toContainText(
      "No results",
    );
    await search.press("Enter");
    await expect(rows).toHaveCount(0);
    await removeFilter("*");
    await expect(rows).toHaveCount(1);

    /* Computed suggestions preserve casing, highlight keys and both snapshots, and filter by the diff. */
    for (const [term, highlightedText] of [
      ["beforemarker", "BeforeMarker"],
      ["aftermarker", "AfterMarker"],
      ["details", "details"],
    ] as const) {
      await search.fill(term);
      const suggestion = history
        .getByRole("option")
        .filter({ hasText: "Changes:" });
      await expect(suggestion.locator("strong")).toHaveText(highlightedText);
      expect(
        JSON.parse((await suggestion.getAttribute("title")) ?? "null"),
      ).toEqual(audit?.changes);
      await suggestion.click();
      /* Long JSON filters truncate visually while retaining the full tooltip. */
      /* Computed equality filters store JSON text, which the tooltip quotes. */
      const filterValue = collapsedFilter("Changes").getByTitle(
        JSON.stringify(JSON.stringify(audit?.changes)),
        { exact: true },
      );
      await expect(filterValue).toHaveCSS("text-overflow", "ellipsis");
      expect(
        await filterValue.evaluate(
          (element) =>
            element.clientWidth <= 300 &&
            element.scrollWidth > element.clientWidth,
        ),
      ).toBe(true);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("UPDATE");
      await removeFilter("Changes");
      await search.fill(term);
      await expect(suggestion).toBeVisible();
      await search.press("Enter");
      await expect(collapsedFilter("*")).toContainText(term);
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText("UPDATE");
      await removeFilter("*");
    }
    await removeFilter("Action");
    await client.db.other_records!.delete!(recordId);
    await expect(rows).toHaveCount(3);
    await search.fill("aftermarker");
    await expect(
      history.getByRole("option").filter({ hasText: "Changes:" }),
    ).toHaveCount(2);
    await search.press("Enter");
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText("DELETE");
    await expect(rows.last()).toContainText("UPDATE");
  } finally {
    client.disconnect();
  }
});

test("plain text diffs preserve lines and support both layouts", async ({
  page,
}) => {
  await openTable(page, "text_versions", true);
  const table = page.locator('[data-table-name="text_versions"]');
  await expect(
    table.getByTestId("TableBody").getByRole("row").first(),
  ).toContainText("same text");
  const summaries = table.getByTitle("View Text diff");
  await expect(summaries).toHaveCount(6);
  await expect(summaries).toHaveText(Array(6).fill("View diff"));
  await table
    .getByRole("row")
    .filter({ hasText: 'old "value"' })
    .getByTitle("View Text diff")
    .click();
  const diff = page.getByRole("dialog").filter({ hasText: "Text diff" });
  await diff.getByTitle("Side-by-side diff").click();
  const originalLines = diff.locator(
    ".original .view-lines[role=presentation] .view-line",
  );
  const modifiedLines = diff.locator(
    ".modified .view-lines[role=presentation] .view-line",
  );
  await expect(originalLines.first()).toHaveText("first line");
  await expect(originalLines.nth(1)).toHaveText('old "value"');
  await expect(modifiedLines.first()).toHaveText("first line");
  await expect(modifiedLines.nth(1)).toHaveText('new "value"');
  await diff.getByTitle("Inline diff").click();
  await expect(diff.getByText("Before", { exact: true })).toHaveCount(0);
  await diff.getByTestId("Popup.close").click();
});
