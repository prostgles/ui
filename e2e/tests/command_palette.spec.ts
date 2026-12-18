import { expect, test } from "./utils/fixtures";
import { COMMAND_SEARCH_ATTRIBUTE_NAME } from "./utils/Testing";
import { login, MINUTE } from "./utils/utils";
import { goTo } from "utils/goTo";
import { IS_GITHUB_WORKER, USERS } from "utils/constants";
import { createTestDeployment } from "../../server/dist/server/src/testing";
import { createConfigTestProject } from "./utils/createConfigTestProject";
import type { SchemaConfig } from "../../server/dist/server/src/schemaConfig";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test.use({
  viewport: {
    width: 900,
    height: 600,
  },
  trace: "retain-on-failure",
  launchOptions: {
    args: ["--start-maximized"],
  },
});

test("Unified search switches commands, views and data", async ({ page }) => {
  const sharedTerm = "Hello, PDF!";
  const config = {
    id: "unified-search-test",
    audit: { tableName: "search_history", tables: { jobs: 1 } },
    databaseConfig: {
      sync_users: true,
      file_table_config: {
        fileTable: "files",
        annotationsTable: "file_annotations",
        storageType: { type: "local" },
        extractText: false,
        versioning: {},
      },
    },
    connection: {
      table_options: {
        search_records: {
          label: "Activity log",
          icon: "ClipboardText",
          card: { headerColumn: "title" },
        },
        other_records: { label: "Other records" },
        project_records: { label: "Projects" },
        jobs: { label: "Jobs" },
      },
    },
    tableConfig: {
      search_records: {
        columns: { id: "serial PRIMARY KEY", name: "text", title: "text" },
      },
      other_records: { columns: { id: "serial", name: "text" } },
      project_records: { columns: { id: "serial PRIMARY KEY" } },
      jobs: {
        columns: {
          progress: "integer",
          id: "serial PRIMARY KEY",
          name: "text",
        },
      },
      ...Object.fromEntries(
        Array.from({ length: 20 }, (_, index) => [
          `overflow_records_${index}`,
          { columns: { id: "serial PRIMARY KEY" } },
        ]),
      ),
    },
    accessControl: [
      {
        userTypes: ["default"],
        dbPermissions: {
          type: "All views/tables",
          allowAllTables: ["select"],
        },
      },
    ],
  } satisfies SchemaConfig;
  const deployment = await createTestDeployment({
    configId: config.id,
    configPath: createConfigTestProject(
      config,
      test.info().outputPath("config"),
    ),
    logPath: test.info().outputPath("deployment.log"),
    users: [
      { key: "admin", type: "admin" },
      { key: "reader", type: "default" },
    ],
    seed: async ({ projectDatabase, stateDatabase }) => {
      await projectDatabase.query(
        `INSERT INTO search_records (name, title) VALUES
          ('Acme search result', 'Configured search title'),
          ('Acme untitled result', NULL)`,
      );
      await projectDatabase.query(
        "INSERT INTO other_records (name) VALUES ('Acme fallback result')",
      );
      await projectDatabase.query("INSERT INTO jobs (name) VALUES ($1)", [
        sharedTerm,
      ]);
      await stateDatabase.query(
        `INSERT INTO llm_credentials (provider_id, user_id, api_key)
        SELECT 'OpenRouter', id, 'workflow-search-test' FROM users WHERE username = 'admin'`,
      );
      await stateDatabase.query(
        `WITH workflows AS (
          INSERT INTO agentic_workflows
            (connection_id, user_id, name, saved, definition_summary, definition_data, definition)
          SELECT connections.id, users.id, workflow.name, workflow.saved, workflow.summary,
            '{"containerConfiguration":{"timeout":60000}}'::jsonb, 'export {}'
          FROM connections CROSS JOIN users CROSS JOIN (VALUES
            ('admin', 'Search workflow', true, 'Automate reviews'),
            ('admin', 'Running workflow', false, 'Active automation'),
            ('admin', 'Draft workflow', false, 'Unfinished automation'),
            ('reader', 'Reader workflow', true, 'Read records')
          ) AS workflow(username, name, saved, summary)
          WHERE connections.name = $1 AND users.username = workflow.username
          RETURNING id, user_id, name
        )
        INSERT INTO agentic_workflow_runs (workflow_id, user_id, state, log, user_input_value)
        SELECT id, user_id, '{"status":"running"}'::jsonb, '[]'::jsonb, '{}'::jsonb
        FROM workflows WHERE name = 'Running workflow'`,
        [config.id],
      );
    },
  });
  try {
    const project = await deployment.connectProjectAs("admin");
    const file = await project.db.files!.insert!(
      {
        original_name: "search-document.pdf",
        data: readFileSync(join(__dirname, "testAskLLM/sample.pdf")),
      },
      { returning: { id: 1 } },
    );
    await project.sql!(
      "INSERT INTO file_pages (file_id, page_number, page_text) VALUES ($1, 1, $2)",
      [file.id, `${sharedTerm} This is a sample PDF`],
    );
    await project.db.files!.update!(
      { id: file.id },
      {
        original_name: "replacement.txt",
        data: Buffer.from("replacement"),
        docling_metadata: { name: sharedTerm, pages: {} },
      },
    );
    project.disconnect();
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const trigger = page.getByTestId("dashboard.menu.quickSearch");
    const popup = page.getByTestId("CommandPalette");
    const switchMode = async (current: string, next: string) => {
      await popup.getByRole("button", { name: current, exact: true }).click();
      await page.getByText(next, { exact: true }).click();
    };
    /* Only results scroll; the search input and footer stay fixed and visible. */
    const expectFixedSearchControls = async () => {
      const results = popup.getByTestId("SearchList.List");
      const searchInput = popup.getByTestId("SearchAll");
      const footer = popup.locator("footer");
      await expect
        .poll(() =>
          results.evaluate(
            (element) => element.scrollHeight - element.clientHeight,
          ),
        )
        .toBeGreaterThan(0);
      await expect(searchInput).toBeInViewport({ ratio: 1 });
      await expect(footer).toBeInViewport({ ratio: 1 });
      const searchBounds = await searchInput.boundingBox();
      const footerBounds = await footer.boundingBox();
      const resultsBounds = await results.boundingBox();
      expect(resultsBounds!.y + resultsBounds!.height).toBeLessThanOrEqual(
        footerBounds!.y,
      );
      await results.hover();
      await page.mouse.wheel(0, 10000);
      await expect
        .poll(() => results.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(0);
      await expect(results.getByRole("option").last()).toBeInViewport();
      expect(await searchInput.boundingBox()).toEqual(searchBounds);
      expect(await footer.boundingBox()).toEqual(footerBounds);
      expect(
        await popup
          .getByTestId("Popup.content")
          .evaluate((element) => element.scrollHeight <= element.clientHeight),
      ).toBe(true);
    };
    await expect(trigger).toContainText("Search...");
    await trigger.click();
    await expect(
      popup.getByRole("button", { name: "Commands", exact: true }),
    ).toBeVisible();
    await expect(popup.locator("footer")).toHaveCount(0);
    await expect(popup.getByTestId("Popup.content")).toHaveCSS(
      "padding",
      "8px",
    );

    /* Leading prefixes switch modes, strip the prefix and preserve input focus. */
    const searchInput = popup.locator("input[type='text']");
    const initialPopupBounds = await popup.boundingBox();
    const initialSearchListWidth = await popup
      .getByTestId("SearchList")
      .evaluate((element) => element.clientWidth);
    for (const [query, mode, expectedQuery] of [
      [">Theme Selector", "Commands", "Theme Selector"],
      ["/ Activity log", "Views", "Activity log"],
      ["?Acme search result", "Data", "Acme search result"],
      ["? Acme", "Data", "Acme"],
      ["> Theme Selector", "Commands", "Theme Selector"],
      ["plain / text?", "Commands", "plain / text?"],
    ] as const) {
      await searchInput.fill(query);
      await expect(
        popup.getByRole("button", { name: mode, exact: true }),
      ).toBeVisible();
      await expect(searchInput).toHaveValue(expectedQuery);
      await expect(searchInput).toBeFocused();
      if (expectedQuery === "Acme search result") {
        await expect(
          popup.getByText("Acme search result", { exact: true }),
        ).toBeVisible();
      }
      /* Popup width and position stay fixed as result counts change. */
      await expect
        .poll(() => popup.boundingBox())
        .toMatchObject({
          width: initialPopupBounds!.width,
          x: initialPopupBounds!.x,
          y: initialPopupBounds!.y,
        });
      await expect
        .poll(() =>
          popup
            .getByTestId("SearchList")
            .evaluate((element) => element.clientWidth),
        )
        .toBe(initialSearchListWidth);
      await expect
        .poll(() =>
          popup
            .getByTestId("SearchList.List")
            .evaluate(
              (element) =>
                element.clientHeight -
                element.closest(".SearchList_Suggestions")!.clientHeight,
            ),
        )
        .toBe(0);
    }
    /* A typed prefix works before a query; clearing the query keeps its mode. */
    await searchInput.fill("");
    await searchInput.press("/");
    await expect(
      popup.getByRole("button", { name: "Views", exact: true }),
    ).toBeVisible();
    await expect(searchInput).toHaveValue("");
    await expect(searchInput).toBeFocused();
    await searchInput.pressSequentially("Activity log");
    await expect(searchInput).toHaveValue("Activity log");
    await expect(popup.getByTestId("SearchList.List")).toContainText(
      "Activity log",
    );
    await expect(popup.getByTestId("SearchList.List")).not.toContainText(
      "search_records",
    );
    await searchInput.fill("");
    await expect(
      popup.getByRole("button", { name: "Views", exact: true }),
    ).toBeVisible();
    await switchMode("Views", "Commands");

    /* Manual mode changes retain the query; Enter opens the matching view. */
    await popup.getByTestId("SearchList.Input").fill("Theme Selector");
    await expect(popup.getByTestId("SearchList.List")).toContainText(
      "Theme Selector",
    );
    await switchMode("Commands", "Views");
    await expect(popup.getByTestId("SearchAll")).toHaveValue("Theme Selector");
    const resultTypeFilter = popup
      .locator("footer")
      .getByTitle("Filter result types", { exact: true });
    await expect(resultTypeFilter).toBeVisible();
    await expect(resultTypeFilter).toHaveText("All types");
    /* Table labels and raw names rank ahead of column-only matches. */
    const searchResults = popup
      .getByTestId("SearchList.List")
      .getByRole("option");
    for (const query of ["pro", "PRO", "project_records"]) {
      await popup.getByTestId("SearchAll").fill(query);
      await expect(searchResults.first()).toContainText("Projects");
    }
    await popup.getByTestId("SearchAll").fill("pro");
    await expect(searchResults).toContainText(["Projects", "Jobs", "Users"]);
    await popup.getByTestId("SearchList.MatchCase").click();
    await popup.getByTestId("SearchAll").fill("Pro");
    await expect(searchResults).toContainText([
      "Projects",
      "Progress",
      "Auth Provider",
    ]);
    await popup.getByTestId("SearchAll").fill("Proj");
    await expect(searchResults).toHaveCount(1);
    await expect(searchResults.first()).toContainText("Projects");
    await popup.getByTestId("SearchAll").fill("PRO");
    await expect(searchResults).toHaveCount(0);
    await popup.getByTestId("SearchList.MatchCase").click();
    await popup.getByTestId("SearchAll").fill("progress");
    await expect(searchResults).toHaveCount(1);
    await expect(searchResults.first()).toContainText("Jobs");
    /* Raw names remain searchable while results display their configured labels. */
    await popup.getByTestId("SearchAll").fill("search_records");
    await expect(popup.getByTestId("SearchList.List")).toContainText(
      "Activity log",
    );
    await expect(searchResults.first().locator("svg path")).toHaveAttribute(
      "d",
      /.+/,
    );
    const configuredTableIcon = await searchResults
      .first()
      .locator("svg path")
      .getAttribute("d");
    await popup.getByTestId("SearchAll").press("Enter");
    await expect(popup).toBeHidden();
    await expect(
      page.locator('[data-table-name="search_records"]'),
    ).toBeVisible();

    /* Saved and running workflows match names and summaries; drafts stay hidden. */
    await page.keyboard.press("Control+KeyP");
    await popup.getByTestId("SearchAll").fill("workflow");
    await expect(searchResults).toHaveCount(2);
    await expect(
      popup.getByText("Search workflow", { exact: true }),
    ).toBeVisible();
    await expect(
      popup.getByText("Running workflow", { exact: true }),
    ).toBeVisible();
    await resultTypeFilter.click();
    await page
      .getByTestId("SearchList.List")
      .last()
      .getByText("workflows", { exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect(searchResults).toHaveCount(0);
    await expect(resultTypeFilter).toHaveText("3 types");
    await resultTypeFilter.click();
    await page
      .getByTestId("SearchList.List")
      .last()
      .getByText("workflows", { exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect(searchResults).toHaveCount(2);
    await expect(resultTypeFilter).toHaveText("All types");
    await popup.getByTestId("SearchAll").fill("automate reviews");
    await expect(searchResults).toHaveCount(1);
    await popup.getByTestId("SearchList.MatchCase").click();
    await expect(searchResults).toHaveCount(0);
    await popup.getByTestId("SearchAll").fill("Automate reviews");
    await expect(searchResults).toHaveCount(1);
    await popup.getByTestId("SearchAll").press("Enter");
    await expect(popup).toBeHidden();
    await expect(
      page.getByTestId("AgenticWorkflowDetails.description"),
    ).toHaveText("Search workflowAutomate reviews");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("AgenticWorkflow")).toBeHidden();

    /* Data search retains its table selection and query across mode changes. */
    await page.keyboard.press("Control+Shift+KeyF");
    await expect(
      popup.getByRole("button", { name: "Data", exact: true }),
    ).toBeVisible();
    const tableFilter = popup
      .locator("footer")
      .getByTitle("Filter tables", { exact: true });
    await expect(tableFilter).toHaveText("All tables");
    /* Show progress instead of an empty result while the data search is pending. */
    const searchProgress = popup.getByText(/^Searching/);
    const noResults = popup.getByText("No results", { exact: true });
    await expect(noResults).toBeHidden();
    await popup.getByTestId("SearchAll").fill("Acme");
    await expect(searchProgress).toBeVisible();
    expect(await noResults.isVisible()).toBe(false);
    /* Table groups contain row titles, configured icons and right-aligned match columns. */
    await expect(searchResults).toHaveCount(3);
    await expect(searchProgress).toBeHidden();
    const tableGroups = popup.locator(".SearchList_GroupHeader");
    await expect(tableGroups).toHaveCount(2);
    await expect(searchResults.locator("svg")).toHaveCount(0);
    await expect(
      tableGroups.filter({ hasText: "Activity log" }).locator("svg path"),
    ).toHaveAttribute("d", configuredTableIcon!);
    await expect(
      tableGroups.filter({ hasText: "Other records" }).locator("svg"),
    ).toBeVisible();
    await expect(
      searchResults.filter({ hasText: "Configured search title" }),
    ).toHaveCount(1);
    await expect(
      searchResults.filter({ hasText: "Acme untitled result" }),
    ).toHaveCount(1);
    await expect(
      searchResults.filter({ hasText: "Acme fallback result" }),
    ).toHaveCount(1);
    /* Tables without a primary key still open the matching record. */
    const detailedCard = page.locator(".DetailedCardPopup");
    await searchResults.filter({ hasText: "Acme fallback result" }).click();
    await expect(detailedCard).toContainText("Acme fallback result");
    await expect(detailedCard.locator(".SmartCard")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(detailedCard).toBeHidden();
    await tableFilter.click();
    const tableCount = await page
      .getByTestId("SearchList.List")
      .last()
      .getByRole("option")
      .count();
    await page
      .getByTestId("SearchList.List")
      .last()
      .getByText("Other records", { exact: true })
      .click();
    await page.keyboard.press("Escape");
    await expect(popup).toBeVisible();
    await expect(tableFilter).toHaveText(`${tableCount - 1} tables`);
    await popup.getByTestId("SearchAll").fill("Acme search result");
    await expect(searchResults).toHaveCount(1);
    await expect(searchResults.first()).toHaveAttribute(
      "data-label",
      "Acme search result",
    );
    await expect(searchResults.first().locator(".SubLabel")).toHaveText(
      "Configured search title",
    );
    await expect(
      searchResults.first().getByText("Acme search result", { exact: true }),
    ).toBeVisible();
    const matchedColumn = searchResults
      .first()
      .getByText("name", { exact: true });
    await expect(matchedColumn).toBeVisible();
    const titleBounds = await searchResults
      .first()
      .getByText("Configured search title", { exact: true })
      .boundingBox();
    const columnBounds = await matchedColumn.boundingBox();
    expect(columnBounds!.x).toBeGreaterThan(
      titleBounds!.x + titleBounds!.width,
    );
    await expect(popup.getByTestId("SearchList.List")).toContainText(
      "Activity log",
    );
    /* Both click and Enter open only this record's detailed card. */
    await searchResults.first().click();
    await expect(detailedCard).toContainText("Configured search title");
    await expect(detailedCard).not.toContainText("Acme untitled result");
    await page.keyboard.press("Escape");
    await popup.getByTestId("SearchAll").press("Enter");
    await expect(detailedCard).toContainText("Configured search title");
    await page.keyboard.press("Escape");
    await expect(detailedCard).toBeHidden();
    await switchMode("Data", "Views");
    await expect(popup.getByTestId("SearchAll")).toHaveValue(
      "Acme search result",
    );
    await switchMode("Views", "Data");
    await expect(tableFilter).toHaveText(`${tableCount - 1} tables`);
    await expect(
      popup.getByText("Acme search result", { exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath("unified-search-data.png"),
    });
    /* Hover actions stay separate from opening a record, including keyboard activation. */
    await popup.getByTestId("SearchAll").hover();
    const resultActions = searchResults
      .first()
      .locator(".show-on-trigger-hover");
    await expect(resultActions).toHaveCSS("opacity", "0");
    await searchResults.first().hover();
    await expect(resultActions).toHaveCSS("opacity", "1");
    await searchResults
      .first()
      .getByRole("button", { name: "Open table", exact: true })
      .focus();
    await page.keyboard.press("Enter");
    await expect(popup).toBeHidden();
    await expect(detailedCard).toBeHidden();
    const openedTable = page
      .locator('[data-table-name="search_records"]')
      .last();
    await expect(openedTable).toContainText("Acme search result");
    await expect(openedTable).not.toContainText("Acme untitled result");

    /* Data results precede file metadata and pages, with audit history last. */
    await page.keyboard.press("Control+Shift+KeyF");
    await popup.getByTestId("SearchAll").fill(sharedTerm);
    await expect(tableGroups).toHaveCount(5);
    await expect(tableGroups.first()).toHaveText("Jobs");
    await expect(tableGroups.last()).toHaveText("Audit trail");
    await expect(searchResults.getByText("docling_metadata")).toHaveCount(2);
    await expect(searchResults.getByText("page_text")).toHaveCount(1);

    /* File content matches open the existing PDF viewer with the query and highlights. */
    await popup.getByTestId("SearchAll").fill("search-document.pdf");
    await expect(searchResults).toHaveCount(1);
    await expect(
      searchResults.getByRole("button", { name: "Open file", exact: true }),
    ).toHaveCount(0);
    await popup.getByTestId("SearchAll").fill("sample PDF");
    await expect(searchResults).toHaveCount(1);
    await expect(searchResults.first().locator(".SubLabel")).toHaveText(
      "search-document.pdf · Revision 1 · Page 1",
    );
    await searchResults.first().hover();
    await searchResults
      .first()
      .getByRole("button", { name: "Open file", exact: true })
      .click();
    await expect(page.locator(".pdf-viewer-search__input")).toHaveValue(
      "sample PDF",
    );
    await expect(page.locator(".pdf-viewer-search__count")).toHaveText("1/1");
    await expect
      .poll(() =>
        page.evaluate(
          () => (CSS as any).highlights.get("pdf-viewer-search")?.size,
        ),
      )
      .toBeGreaterThan(0);
    await expect(detailedCard).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("PdfViewer.toolbar")).toBeHidden();
    await popup.getByTestId("SearchAll").fill("Acme search result");
    /* Commands hide the data footer and execute the selected command. */
    await switchMode("Data", "Commands");
    await expect(popup.getByTestId("SearchList.Input")).toHaveValue(
      "Acme search result",
    );
    await expect(popup.locator("footer")).toHaveCount(0);
    await popup.getByTestId("SearchList.Input").fill("Theme Selector");
    await popup.getByTestId("SearchList.Input").press("Enter");
    await expect(page.locator("body")).toHaveAttribute(
      COMMAND_SEARCH_ATTRIBUTE_NAME,
      "Theme Selector",
    );
    await page.keyboard.press("Escape");
    await page.goto(deployment.dashboardUrl);
    await expect(trigger).toBeVisible();

    /* Keyboard shortcuts reuse one popup and activate the requested mode. */
    for (const [shortcut, mode] of [
      ["Control+KeyP", "Views"],
      ["Control+KeyK", "Commands"],
      ["Control+Shift+KeyF", "Data"],
    ] as const) {
      await page.keyboard.press(shortcut);
      await expect(popup).toHaveCount(1);
      await expect(
        popup.getByRole("button", { name: mode, exact: true }),
      ).toBeVisible();
    }
    /* Desktop and short mobile viewports keep search controls outside scrolling. */
    await page.keyboard.press("Control+KeyP");
    await popup.getByTestId("SearchAll").fill("Overflow Records");
    await expectFixedSearchControls();
    await page.setViewportSize({ width: 390, height: 300 });
    await expectFixedSearchControls();
    await page.setViewportSize({ width: 900, height: 600 });
    await page.keyboard.press("Escape");
    await expect(popup).toBeHidden();
    await trigger.click();
    await expect(
      popup.getByRole("button", { name: "Commands", exact: true }),
    ).toBeVisible();
    /* Every mode fits the mobile viewport without horizontal overflow. */
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(popup).toBeVisible();
    for (const [current, next] of [
      ["Commands", "Views"],
      ["Views", "Data"],
      ["Data", "Commands"],
    ] as const) {
      await switchMode(current, next);
      await expect
        .poll(async () => {
          const bounds = await popup.boundingBox();
          return bounds!.x >= 0 && bounds!.x + bounds!.width <= 390;
        })
        .toBe(true);
      await expect
        .poll(() =>
          popup.evaluate(
            (element) => element.scrollWidth <= element.clientWidth,
          ),
        )
        .toBe(true);
    }
    await page.screenshot({
      path: test.info().outputPath("unified-search-mobile.png"),
    });

    /* Read-only viewers can search but cannot add views to a published workspace. */
    const admin = await deployment.connectStateAs("admin");
    try {
      const workspace = await admin.db.workspaces!.findOne({
        user_id: admin.auth.user!.id,
      });
      await admin.db.workspaces!.update(
        { id: workspace!.id },
        { published: true },
      );
      await admin.db.access_control!.update(
        {},
        {
          dbsPermissions: {
            viewPublishedWorkspaces: { workspaceIds: [workspace!.id] },
          },
        },
      );
      const windowCount = await admin.db.windows!.count();
      await page.context().clearCookies();
      await page
        .context()
        .addCookies(deployment.storageStateAs("reader").cookies);
      await page.setViewportSize({ width: 900, height: 600 });
      await page.goto(deployment.dashboardUrl);
      await expect(trigger).toBeVisible();
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      for (const [shortcut, query, expectedResult] of [
        ["Control+KeyP", "search_records", "Activity log"],
        ["Control+Shift+KeyF", "Acme search result", "Acme search result"],
      ] as const) {
        await page.keyboard.press(shortcut);
        await popup.getByTestId("SearchAll").fill(query);
        await expect(popup.getByTestId("SearchList.List")).toContainText(
          expectedResult,
        );
        await popup.getByTestId("SearchAll").press("Enter");
        if (shortcut === "Control+Shift+KeyF") {
          await expect(detailedCard).toContainText("Configured search title");
          await expect(detailedCard).not.toContainText("Acme untitled result");
          await page.keyboard.press("Escape");
          await searchResults.first().hover();
          await searchResults
            .first()
            .getByRole("button", { name: "Open table", exact: true })
            .click();
        }
        const alert = page.getByTestId("Alert");
        await expect(alert).toHaveText(
          "You do not have permission to add views to this workspace.OK",
        );
        await alert.getByRole("button", { name: "OK", exact: true }).click();
      }
      expect(await admin.db.windows!.count()).toBe(windowCount);
      await page.keyboard.press("Control+KeyP");
      await popup.getByTestId("SearchAll").fill("workflow");
      await expect(searchResults).toHaveCount(1);
      await expect(searchResults.first()).toContainText("Reader workflow");
      expect(pageErrors).toEqual([]);
    } finally {
      admin.disconnect();
    }
  } finally {
    await deployment.dispose();
  }
});

test.describe("Test command palette", () => {
  test.skip(IS_GITHUB_WORKER, "Takes too long. Run locally only");
  test.describe.configure({
    retries: 0,
    mode: "parallel",
    timeout: 15 * MINUTE,
  });

  let flatUIDocs: any[] | undefined;
  test.beforeEach(async ({ page: p }) => {
    const page = p;
    page.on("console", console.log);
    page.on("pageerror", console.error);

    if (!flatUIDocs) {
      await goTo(page, "/");
      await page.waitForTimeout(500);
      flatUIDocs = await page.evaluate(() => {
        //@ts-ignore
        return window.flatUIDocs;
      });
      if (!flatUIDocs.length) {
        throw new Error("No docs found in the command search");
      }
    }

    await page.waitForTimeout(100);
  });

  const workers = 2;
  for (let i = 0; i < workers; i++) {
    test(`Test command search worker: ${i}`, async ({ page: p }) => {
      const page = p;
      if (IS_GITHUB_WORKER) {
        // Takes too long. Run locally only
        return;
      }
      await login(page, USERS.test_user, "/auth/login");

      if (!flatUIDocs) throw new Error("Command search docs were not loaded");
      const workerFlatDocsBatchSize = Math.ceil(flatUIDocs.length / workers);
      const startIndex = i * workerFlatDocsBatchSize;
      const workerFlatDocs = flatUIDocs.slice(
        startIndex,
        startIndex + workerFlatDocsBatchSize,
      ) as {
        title: string;
        parentTitles: string[];
      }[];
      console.log(
        `Worker ${i} has ${workerFlatDocs.length} docs to test`,
        flatUIDocs.length,
      );
      await page.waitForTimeout(500);

      if (!workerFlatDocs.length) {
        throw new Error("No docs found in the command search");
      }

      const batchSize = 50;
      do {
        const batchItems = workerFlatDocs.splice(0, batchSize);
        await page.reload();
        await page.waitForTimeout(1500);
        console.log(`Remaining docs: ${workerFlatDocs.length}`);
        for (const [indx, doc] of batchItems.entries()) {
          if (doc.title === "Logout") {
            continue; // Skip logout as it will close the session
          }

          console.log(doc.parentTitles.join(" > ") + " -", doc.title);
          await page.keyboard.press("Control+KeyK", { delay: 100 });
          await page
            .getByTestId("CommandPalette")
            .locator("input")
            .fill(doc.title);
          await page.waitForTimeout(200);
          await page.keyboard.press("Enter");
          await page.waitForTimeout(200);

          await expect(page.locator("body")).toHaveAttribute(
            COMMAND_SEARCH_ATTRIBUTE_NAME,
            doc.title,
            { timeout: 15_000 },
          );
          await page.evaluate((COMMAND_SEARCH_ATTRIBUTE_NAME) => {
            document.body.removeAttribute(COMMAND_SEARCH_ATTRIBUTE_NAME);
          }, COMMAND_SEARCH_ATTRIBUTE_NAME);

          /** Close any popups */
          await page.keyboard.press("Escape", { delay: 100 });
          await page.keyboard.press("Escape", { delay: 100 });
          await page.waitForTimeout(100);
        }
      } while (workerFlatDocs.length > 0);
    });
  }
});
