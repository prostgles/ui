import { envNames } from "../../../common/envNames";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import type {
  GeoJsonLayer,
  MVTLayer,
} from "../../../client/node_modules/deck.gl";
import type { SelectParams, SQLHandler } from "prostgles-types";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import type { DBSSchema } from "@common/publishUtils";
import type { DeckGLMapDivDemoControls } from "../../../client/src/dashboard/Map/DeckGLMap";
import { getDataKey } from "../utils/Testing";
import { QUERIES } from "../utils/constants";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { createVectorBasemapFixture } from "../utils/createVectorBasemapFixture";
import {
  closeWorkspaceWindows,
  getSearchListItem,
  getTableWindow,
  openTable,
  setOrAddWorkspace,
  setWspColLayout,
  TWENTY_SECONDS_OR_MORE,
} from "../utils/utils";
import { expect, test } from "./fixtures";
import {
  getPerformanceStorageKey,
  PERFORMANCE_ATTRIBUTES,
  PERFORMANCE_RECOVERY_QUERY,
  PERFORMANCE_WATCHDOG_NAME,
  type PerformanceEvent,
  type PerformanceMonitorState,
  type WatchdogEvent,
} from "@common/performanceMonitor";
import {
  FRAME_SAMPLE_MS,
  STALL_MS,
  SUSTAINED_SLOWDOWN_MS,
} from "../../../client/src/dashboard/Dashboard/PerformanceMonitor/performanceConstants";

test("Performance watchdog detects blocked rendering, pauses all views and recovers", async ({
  page,
}) => {
  const configId = "performance-monitor-e2e";
  const fileVersionsTable = "file_versions";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      databaseConfig: {
        file_table_config: {
          fileTable: "files",
          storageType: { type: "local" },
          extractText: false,
          versioning: { tableName: fileVersionsTable },
        },
      },
      tableConfig: {
        performance_records: {
          columns: { id: "integer PRIMARY KEY", metadata: "jsonb" },
        },
      },
    }),
    logPath: test.info().outputPath("performance-monitor-server.log"),
    seed: async ({ stateDatabase, projectDatabase }) => {
      await projectDatabase.query(`
        INSERT INTO performance_records
        SELECT 1, jsonb_build_object('items', jsonb_agg(jsonb_build_object('nested', repeat('x', 1000))))
        FROM generate_series(1, 2000);
      `);
      await stateDatabase.query(`
        INSERT INTO workspaces (name, user_id, connection_id, last_updated, options)
        SELECT 'Performance monitor', users.id, connections.id, 1, '{}'::jsonb
        FROM users, connections
        WHERE users.username = 'admin' AND connections.name = '${configId}';
        INSERT INTO windows (workspace_id, user_id, type, table_name, name, last_updated, options)
        SELECT id, user_id, 'table', 'performance_records', 'Large JSON', 1,
          '{"maxCellChars":500,"refresh":{"type":"None"}}'::jsonb
        FROM workspaces WHERE name = 'Performance monitor';
        INSERT INTO windows (workspace_id, user_id, type, name, last_updated)
        SELECT id, user_id, 'sql', 'SQL editor', 1
        FROM workspaces WHERE name = 'Performance monitor';
      `);
    },
  });
  try {
    const { db } = await deployment.connectStateAs("admin");
    const workspace = await db.workspaces!.findOne({
      name: "Performance monitor",
    });
    const view = await db.windows!.findOne({
      workspace_id: workspace!.id,
      name: "Large JSON",
    });
    if (!workspace || !view)
      throw new Error("Expected performance workspace and table");
    const storageKey = getPerformanceStorageKey(workspace.id);
    const viewSelector = `[${PERFORMANCE_ATTRIBUTES.view}="${view.id}"]`;
    const table = page.locator(viewSelector);
    const pausedViews = page
      .locator(`[${PERFORMANCE_ATTRIBUTES.view}]`)
      .getByText("View paused", { exact: true });
    const popup = page.getByTestId("Popup.content");
    const dashboardUrl = `${deployment.dashboardUrl}?workspaceId=${workspace.id}`;
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(dashboardUrl);
    const preview = table.locator(
      `[${PERFORMANCE_ATTRIBUTES.column}="metadata"] [data-json-truncated]`,
    );
    await expect(preview).toBeVisible();
    expect(
      await preview.evaluate((element) => element.textContent.length),
    ).toBeLessThanOrEqual(500);
    expect(await preview.locator("span").count()).toBeLessThan(500);
    expect((await preview.getAttribute("title"))?.length).toBeLessThanOrEqual(
      500,
    );
    await test.step("A schema refresh remounts the table and preserves the SQL editor", async () => {
      const editor = await page.locator(".ProstglesSQL").elementHandle();
      const tableBody = await table.getByTestId("TableBody").elementHandle();
      const project = await deployment.connectProjectAs("admin");
      await project.sql!(
        "ALTER TABLE performance_records ADD COLUMN label text",
      );
      await expect
        .poll(
          () => tableBody.evaluate((node) => node.isConnected),
          TWENTY_SECONDS_OR_MORE,
        )
        .toBe(false);
      await expect(preview).toBeVisible();
      expect(await editor.evaluate((node) => node.isConnected)).toBe(true);
    });
    const [watchdog] = await Promise.all([
      page.waitForEvent("worker", {
        predicate: (worker) =>
          worker.evaluate(
            (name) => self.name === name,
            PERFORMANCE_WATCHDOG_NAME,
          ),
      }),
      page.reload(),
    ]);
    await expect(preview).toBeVisible();

    const stall = async (durationMs = STALL_MS + 1_000) => {
      await page.evaluate((durationMs) => {
        const end = performance.now() + durationMs;
        while (performance.now() < end) {
          /* Simulate a synchronous render stall. */
        }
      }, durationMs);
      await page.waitForTimeout(650);
    };

    await test.step("A slow initial render and separate loading stalls keep views open", async () => {
      await stall(5_500);
      await stall(2_500);
      await stall(2_500);
      await expect(pausedViews).toHaveCount(0);
      await expect(preview).toBeVisible();
    });

    /* Hidden tabs do not warn, and becoming visible starts a fresh sample. */
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await stall();
    await expect(pausedViews).toHaveCount(0);
    await expect(popup).toHaveCount(0);
    await page.evaluate(() => {
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });

    /* An uninterrupted freeze pauses every view without closing saved windows. */
    await page
      .locator(`[data-box-id="${view.id}"]`)
      .getByTestId("dashboard.window.toggleFilterBar")
      .dispatchEvent("pointerdown");
    await stall();
    await expect(popup).toHaveCount(0);
    await expect(table).toContainText(
      "This view was paused due to unresponsiveness.",
    );
    await expect(pausedViews).toHaveCount(2);
    await expect(table.getByTestId("TableBody")).toHaveCount(0);
    expect((await db.windows!.findOne({ id: view.id }))?.closed).toBe(false);
    await table
      .getByRole("button", { name: "Resume view", exact: true })
      .click();
    await expect(preview).toBeVisible();
    await test.step("Sustained near-freeze frame rates pause views while moderate rendering stays usable", async () => {
      const slowFrameSettings = {
        viewSelector,
        moderateDurationMs: SUSTAINED_SLOWDOWN_MS + FRAME_SAMPLE_MS,
        nearFreezeTimeoutMs: SUSTAINED_SLOWDOWN_MS + 3 * FRAME_SAMPLE_MS,
      };
      const pausedAfterMs = await page.evaluate(async (renderSettings) => {
        const { viewSelector, moderateDurationMs, nearFreezeTimeoutMs } =
          renderSettings;
        const root = document.querySelector(viewSelector)!;
        const tableBody = root.querySelector('[data-command="TableBody"]')!;
        const preview = tableBody.querySelector("[data-json-truncated]")!;
        const template = document.createDocumentFragment();
        for (let index = 0; index < 100; index++) {
          template.append(preview.cloneNode(true));
        }
        const clonedNodes = document.createElement("div");
        tableBody.append(clonedNodes);
        const started = performance.now();
        return await new Promise<number | null>((resolve) => {
          const renderSlowFrame = () => {
            const elapsed = performance.now() - started;
            if (root.textContent.includes("View paused")) {
              resolve(elapsed);
              return;
            }
            if (elapsed >= moderateDurationMs + nearFreezeTimeoutMs) {
              clonedNodes.remove();
              resolve(null);
              return;
            }
            const end =
              performance.now() + (elapsed < moderateDurationMs ? 120 : 450);
            while (performance.now() < end) {
              /* Mimic unbounded JSON rendering without disabling production limits. */
              clonedNodes.replaceChildren(template.cloneNode(true));
              void clonedNodes.offsetHeight;
            }
            requestAnimationFrame(renderSlowFrame);
          };
          requestAnimationFrame(renderSlowFrame);
        });
      }, slowFrameSettings);
      expect(pausedAfterMs).not.toBeNull();
      expect(pausedAfterMs).toBeGreaterThan(
        slowFrameSettings.moderateDurationMs +
          SUSTAINED_SLOWDOWN_MS -
          FRAME_SAMPLE_MS,
      );
      await expect(pausedViews).toHaveCount(2);
    });
    /* Paused views do not cause duplicate warnings. */
    await stall();
    await expect(popup).toHaveCount(0);

    /* Edit formatting and visibility without remounting the paused table. */
    await table
      .getByRole("button", { name: "Edit columns", exact: true })
      .click();
    const metadataColumn = getSearchListItem(page, { dataKey: "metadata" });
    await metadataColumn.getByTestId("W_TableMenu_ColumnList.options").click();
    await page.getByTestId("W_TableMenu_ColumnList.format").click();
    await page.getByRole("button", { name: "Format", exact: true }).click();
    await page.locator('[data-key="NONE"]').click();
    await expect
      .poll(
        async () =>
          (await db.windows!.findOne({ id: view.id }))?.columns?.find(
            (column) => column.name === "metadata",
          )?.format?.type,
      )
      .toBe("NONE");
    await page.keyboard.press("Escape");
    await expect(pausedViews).toHaveCount(2);
    await expect(table.getByTestId("TableBody")).toHaveCount(0);
    await metadataColumn.click();
    await expect
      .poll(
        async () =>
          (await db.windows!.findOne({ id: view.id }))?.columns?.find(
            (column) => column.name === "metadata",
          )?.show,
      )
      .toBe(false);
    await expect(pausedViews).toHaveCount(2);
    await expect(table.getByTestId("TableBody")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    let watchdogClosed = false;
    watchdog.on("close", () => {
      watchdogClosed = true;
    });
    const [reloadedWatchdog] = await Promise.all([
      page.waitForEvent("worker", {
        predicate: (worker) =>
          worker.evaluate(
            (name) => self.name === name,
            PERFORMANCE_WATCHDOG_NAME,
          ),
      }),
      page.reload(),
    ]);
    await expect.poll(() => watchdogClosed).toBe(true);
    await expect(table.getByText("View paused", { exact: true })).toBeVisible();
    await table
      .getByRole("button", { name: "Resume view", exact: true })
      .click();
    await expect(table.getByTestId("TableBody")).toBeVisible();
    await expect(preview).toHaveCount(0);
    /* Resume persists recovery state and records a single activity event. */
    const savedState = await page.evaluate(
      (key) =>
        JSON.parse(sessionStorage.getItem(key)!) as PerformanceMonitorState,
      storageKey,
    );
    expect(savedState.active).toBe(true);
    expect(savedState).not.toHaveProperty("pendingViewIds");
    expect(savedState.events.slice(-2)).toMatchObject([
      { action: "slowdown" },
      { action: "resume" },
    ] satisfies Pick<PerformanceEvent, "action">[]);

    /* The worker detects the stall before the blocked main thread can yield. */
    type ObservedWatchdog = {
      postMessage: (message: WatchdogEvent) => void;
      detectedAt: number | undefined;
    };
    await reloadedWatchdog.evaluate(() => {
      const workerScope = self as unknown as ObservedWatchdog;
      const postMessage = workerScope.postMessage.bind(self);
      workerScope.detectedAt = undefined;
      workerScope.postMessage = (message) => {
        if (message.type === "stall") workerScope.detectedAt = Date.now();
        postMessage(message);
      };
    });
    const { startedAt, endedAt } = await page.evaluate((stallMs) => {
      const startedAt = Date.now();
      const end = performance.now() + stallMs + 1_600;
      while (performance.now() < end) {
        /* Block rendering while the worker independently queues recovery. */
      }
      return { startedAt, endedAt: Date.now() };
    }, STALL_MS);
    const detectedAt = await reloadedWatchdog.evaluate(
      () => (self as unknown as ObservedWatchdog).detectedAt,
    );
    expect(detectedAt).toBeGreaterThan(startedAt);
    expect(detectedAt).toBeLessThan(endedAt - 750);
    await expect(popup).toHaveCount(0);
    await expect(pausedViews).toHaveCount(2);
    await table
      .getByRole("button", { name: "Resume view", exact: true })
      .click();
    await expect(table.getByTestId("TableBody")).toBeVisible();

    /* Reload during a stall recovers automatically. */
    await Promise.all([
      page.waitForEvent("domcontentloaded", TWENTY_SECONDS_OR_MORE),
      page.evaluate((stallMs) => {
        const end = performance.now() + stallMs + 1_000;
        while (performance.now() < end) {
          /* Reload before the heartbeat can observe this frozen task. */
        }
        location.reload();
      }, STALL_MS),
    ]);
    await expect(pausedViews).toHaveCount(2);
    await expect(popup).toHaveCount(0);
    await expect(table.getByTestId("TableBody")).toHaveCount(0);
    await table
      .getByRole("button", { name: "Resume view", exact: true })
      .click();
    await expect(table.getByTestId("TableBody")).toBeVisible();

    /* Worker loading failures retain automatic recovery through the fallback. */
    await page.route(reloadedWatchdog.url(), (route) => route.abort());
    await page.reload();
    await expect(table.getByTestId("TableBody")).toBeVisible();
    await stall();
    await expect(pausedViews).toHaveCount(2);
    await expect(popup).toHaveCount(0);

    /* Explicit recovery works even without persisted state. */
    await page.evaluate((key) => sessionStorage.removeItem(key), storageKey);
    const recoveryUrl = new URL(dashboardUrl);
    recoveryUrl.searchParams.set(
      PERFORMANCE_RECOVERY_QUERY.parameter,
      PERFORMANCE_RECOVERY_QUERY.value,
    );
    await page.goto(recoveryUrl.href);
    await expect(pausedViews).toHaveCount(2);
    await expect(table.getByTestId("TableBody")).toHaveCount(0);
    await page
      .locator(`[data-box-id="${view.id}"]`)
      .getByTestId("dashboard.window.close")
      .click();
    await expect
      .poll(async () => (await db.windows!.findOne({ id: view.id }))?.closed)
      .toBe(true);
    await expect(table).toHaveCount(0);
    expect(
      await page.evaluate(
        (key) => sessionStorage.getItem(key)?.length,
        storageKey,
      ),
    ).toBeLessThan(32_000);
    await test.step("Opening File versions after a previous pause renders its rows", async () => {
      const project = await deployment.connectProjectAs("admin");
      const fileName = "watchdog-fixture.txt";
      await project.db.files!.insert!({
        data: Buffer.from("File version preview"),
        original_name: fileName,
      });
      await page.goto(dashboardUrl);
      await expect(pausedViews).toHaveCount(1);
      await openTable(page, fileVersionsTable, true);
      const fileVersions = getTableWindow(page, fileVersionsTable);
      await expect(fileVersions).toContainText(fileName);
      await page.reload();
      await expect(fileVersions).toContainText(fileName);
      await expect(pausedViews).toHaveCount(1);
    });
  } finally {
    await deployment.dispose();
  }
});

test("Table counts are inferred and never block rows or run when disabled", async ({
  page,
}) => {
  const configId = "table-counts-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      connection: {
        table_options: { count_records: { card: { headerColumn: "id" } } },
      },
      tableConfig: {
        count_records: {
          columns: {
            id: "integer PRIMARY KEY",
            category: "integer GENERATED ALWAYS AS (id % 2) STORED",
          },
        },
      },
    }),
    logPath: test.info().outputPath("table-counts-server.log"),
    seed: async ({ stateDatabase, projectDatabase }) => {
      await projectDatabase.query(
        "INSERT INTO count_records SELECT generate_series(1, 31)",
      );
      await stateDatabase.query(`
        INSERT INTO workspaces (name, user_id, connection_id, last_updated, options)
        SELECT 'Table counts', users.id, connections.id, 1, '{}'::jsonb
        FROM users, connections
        WHERE users.username = 'admin' AND connections.name = '${configId}';
        INSERT INTO windows (workspace_id, user_id, type, table_name, name, last_updated, filter, options)
        SELECT id, user_id, 'table', 'count_records', 'count_records', 1,
          '[{"fieldName":"id","type":"<=","value":25}]'::jsonb,
          '{"refresh":{"type":"None"},"showFilters":true}'::jsonb
        FROM workspaces WHERE name = 'Table counts';
      `);
    },
  });
  try {
    const { db } = await deployment.connectStateAs("admin");
    const workspacesHandler = db.workspaces;
    const windowsHandler = db.windows;
    if (!workspacesHandler || !windowsHandler) {
      throw new Error("Expected workspace and window handlers");
    }
    const workspace = await workspacesHandler.findOne({ name: "Table counts" });
    if (!workspace) throw new Error("Expected the table counts workspace");
    const tableWindow = await windowsHandler.findOne({
      workspace_id: workspace.id,
    });
    if (!tableWindow) throw new Error("Expected the table counts view");
    const table = page.locator(`[data-box-id="${tableWindow.id}"]`);
    const rows = table.locator(".d-row");
    const pageCountInfo = table.getByTestId("Pagination.pageCountInfo");
    const pendingCounts: (() => void)[] = [];
    const pendingNextPages: (() => void)[] = [];
    const pendingRowFailures: (() => void)[] = [];
    const findRequests: Pick<SelectParams, "limit" | "offset">[] = [];
    let countRequests = 0;
    let subscriptionRequests = 0;
    let blockCounts = true;
    let blockNextPages = false;
    let failNextRows = false;
    let failNextSubscription = false;
    await page.routeWebSocket(
      (url) => url.pathname.startsWith("/ws-api/"),
      (socket) => {
        const server = socket.connectToServer();
        socket.onMessage((message) => {
          if (
            typeof message === "string" &&
            message.startsWith("42") &&
            message.includes('"tableName":"count_records"')
          ) {
            const [, request] = JSON.parse(
              message.slice(message.indexOf("[")),
            ) as [unknown, { command: string; param2?: SelectParams }];
            const failRequest = () => {
              const acknowledgementId = message.slice(2, message.indexOf("["));
              socket.send(
                `43${acknowledgementId}${JSON.stringify([
                  {
                    message: "Simulated table request timeout",
                    code: "57014",
                  },
                  null,
                ])}`,
              );
            };
            if (
              request.command === "subscribe" &&
              request.param2?.limit === 0
            ) {
              subscriptionRequests++;
              if (failNextSubscription) {
                failNextSubscription = false;
                failRequest();
                return;
              }
            }
            if (request.command === "find" && !request.param2?.groupBy) {
              findRequests.push({
                limit: request.param2?.limit,
                offset: request.param2?.offset,
              });
              if (blockNextPages && request.param2?.limit === 1) {
                pendingNextPages.push(failRequest);
                return;
              }
              if (failNextRows && request.param2?.limit === 25) {
                failNextRows = false;
                pendingRowFailures.push(failRequest);
                return;
              }
            }
            if (request.command === "count" && request.param2?.select) {
              countRequests++;
              if (blockCounts) {
                pendingCounts.push(() => server.send(message));
                return;
              }
            }
          }
          server.send(message);
        });
      },
    );
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(`${deployment.dashboardUrl}?workspaceId=${workspace.id}`);

    await test.step("An exact page infers the total without a count", async () => {
      await expect(rows).toHaveCount(25);
      await expect(pageCountInfo).toContainText("25 rows");
      await expect(
        table.getByTitle("Count Records 25", { exact: true }),
      ).toBeVisible();
      expect(countRequests).toBe(0);
      expect(findRequests).toEqual(
        expect.arrayContaining([
          { limit: 25, offset: 0 },
          { limit: 1, offset: 25 },
        ]),
      );
      expect(
        findRequests.every(({ limit }) => limit != null && limit <= 25),
      ).toBe(true);
      await expect(table.getByTestId("Pagination.nextPage")).toBeDisabled();
    });

    await test.step("A slow count leaves the fetched page visible", async () => {
      await windowsHandler.update({ id: tableWindow.id }, { filter: [] });
      await expect.poll(() => pendingCounts.length).toBe(1);
      await expect(rows).toHaveCount(25);
      await expect(pageCountInfo).toBeEmpty();
      await expect(table.getByTestId("Pagination.lastPage")).toHaveCount(0);
      await table.getByTestId("SmartFilterBar.rightOptions.show").click();
      await table.getByTestId("SmartFilterBar.rightOptions.update").click();
      await expect(
        page.getByText("Update matching rows", { exact: true }),
      ).toBeVisible();
      await page.getByTestId("Popup.close").last().click();
      await expect(
        table.getByTitle("Count Records 25", { exact: true }),
      ).toBeVisible();
      blockCounts = false;
      pendingCounts.splice(0).forEach((sendCount) => sendCount());
      await expect(pageCountInfo).toContainText("31 rows");
      await expect(
        table.getByTitle("Count Records 31", { exact: true }),
      ).toBeVisible();
      expect(countRequests).toBe(1);
      await expect(table.getByTestId("Pagination.lastPage")).toBeVisible();
    });

    await test.step("The final page infers the total including its offset", async () => {
      await table.getByTestId("Pagination.nextPage").click();
      await expect(rows).toHaveCount(6);
      await expect(pageCountInfo).toContainText("31 rows");
      expect(countRequests).toBe(1);
    });

    await test.step("Disabling counts preserves navigation without queries", async () => {
      await windowsHandler.update(
        { id: tableWindow.id },
        { options: { ...tableWindow.options, hideCount: true } },
      );
      await expect(
        table.getByTitle("Count Records", { exact: true }),
      ).toBeVisible();
      await table.getByTestId("Pagination.firstPage").click();
      await expect(rows).toHaveCount(25);
      await expect(pageCountInfo).toBeEmpty();
      expect(countRequests).toBe(1);
      await expect(table.getByTestId("Pagination.lastPage")).toHaveCount(0);
      await table.getByTestId("Pagination.nextPage").click();
      await expect(rows).toHaveCount(6);
      await expect(table.getByTestId("Pagination.nextPage")).toBeDisabled();
      expect(countRequests).toBe(1);
    });

    await test.step("Workspace counts and the table override take effect immediately", async () => {
      await windowsHandler.update(
        { id: tableWindow.id },
        { options: tableWindow.options },
      );
      await expect(
        table.getByTitle("Count Records 31", { exact: true }),
      ).toBeVisible();
      await workspacesHandler.update(
        { id: workspace.id },
        { options: { ...workspace.options, hideCounts: true } },
      );
      await expect(
        table.getByTitle("Count Records", { exact: true }),
      ).toBeVisible();
      await table.getByTestId("Pagination.firstPage").click();
      await expect(rows).toHaveCount(25);
      await expect(pageCountInfo).toBeEmpty();
      expect(countRequests).toBe(1);
      await windowsHandler.update(
        { id: tableWindow.id },
        { options: { ...tableWindow.options, hideCount: false } },
      );
      await expect(pageCountInfo).toContainText("31 rows");
      expect(countRequests).toBe(2);
    });

    await test.step("Empty results infer zero without a count", async () => {
      await windowsHandler.update(
        { id: tableWindow.id },
        { filter: [{ fieldName: "id", type: "=", value: 0 }] },
      );
      await expect(rows).toHaveCount(0);
      await expect
        .poll(
          async () =>
            (await windowsHandler.findOne({ id: tableWindow.id }))?.name,
        )
        .toBe("Count Records 0");
      expect(countRequests).toBe(2);
    });

    await test.step("A full final page disables Next without a count", async () => {
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: "<=", value: 25 }],
          options: { ...tableWindow.options, hideCount: true },
        },
      );
      await expect(rows).toHaveCount(25);
      await expect(table.getByTestId("Pagination.nextPage")).toBeDisabled();
      expect(countRequests).toBe(2);
    });

    await test.step("Grouped cards infer the total when every group fits", async () => {
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [],
          options: {
            ...tableWindow.options,
            viewAs: { type: "card", cardGroupBy: "category" },
          },
        },
      );
      await expect(table.getByTestId("CardView.row")).toHaveCount(31);
      await expect(pageCountInfo).toContainText("31 rows");
      await expect(pageCountInfo).not.toContainText("pages");
      await expect(table.getByTestId("Pagination.nextPage")).toBeDisabled();
      await expect(table.getByTestId("Pagination.lastPage")).toHaveCount(0);
      expect(countRequests).toBe(2);
    });

    await test.step("A capped group list does not imply an exact row count", async () => {
      const { db: projectDb } = await deployment.connectProjectAs("admin");
      const recordsHandler = projectDb.count_records;
      if (!recordsHandler?.insert) throw new Error("Expected insert access");
      await recordsHandler.insert(
        Array.from({ length: 970 }, (_, index) => ({ id: index + 32 })),
      );
      blockCounts = true;
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: ">", value: 0 }],
          options: {
            ...tableWindow.options,
            hideCount: false,
            viewAs: { type: "card", cardGroupBy: "id" },
          },
        },
      );
      await expect
        .poll(() => pendingCounts.length, TWENTY_SECONDS_OR_MORE)
        .toBe(1);
      await expect(pageCountInfo).toBeEmpty();
      blockCounts = false;
      pendingCounts.splice(0).forEach((sendCount) => sendCount());
      await expect(pageCountInfo).toContainText("1,001 rows");
      expect(countRequests).toBe(3);
    });

    await test.step("Realtime refreshes preserve pagination while recounting", async () => {
      const { db: projectDb } = await deployment.connectProjectAs("admin");
      const recordsHandler = projectDb.count_records;
      if (!recordsHandler?.insert) throw new Error("Expected insert access");
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [],
          sort: [{ key: "id", asc: false }],
          options: {
            ...tableWindow.options,
            hideCount: false,
            refresh: { type: "Realtime", throttleSeconds: 0 },
          },
        },
      );
      await expect(rows).toHaveCount(25);
      await expect(pageCountInfo).toContainText("1,001 rows");
      const lastPageButton = table.getByTestId("Pagination.lastPage");
      await expect(lastPageButton).toBeVisible();
      blockCounts = true;
      await recordsHandler.insert({ id: 1002 });
      await expect.poll(() => pendingCounts.length).toBeGreaterThan(0);
      await expect(rows.first()).toContainText("1,002");
      await expect(pageCountInfo).toContainText("1,001 rows");
      await expect(lastPageButton).toBeVisible();
      await expect(lastPageButton).toBeEnabled();
      blockCounts = false;
      pendingCounts.splice(0).forEach((sendCount) => sendCount());
      await expect(pageCountInfo).toContainText("1,002 rows");
      await expect(lastPageButton).toBeVisible();
    });

    await test.step("Realtime refresh can be disabled and enabled again for the same query", async () => {
      const { db: projectDb } = await deployment.connectProjectAs("admin");
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          options: {
            ...tableWindow.options,
            hideCount: true,
            refresh: { type: "None" },
          },
        },
      );
      await expect(
        table.getByTitle("Count Records", { exact: true }),
      ).toBeVisible();
      await projectDb.count_records!.insert!({ id: 1003 });
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          options: {
            ...tableWindow.options,
            refresh: { type: "Realtime", throttleSeconds: 0 },
          },
        },
      );
      await expect(rows.first()).toContainText("1,003");
    });

    await test.step("Retry restores a failed realtime subscription without resubscribing on notifications", async () => {
      const { db: projectDb } = await deployment.connectProjectAs("admin");
      failNextSubscription = true;
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: ">=", value: 1 }],
          options: {
            ...tableWindow.options,
            hideCount: true,
            refresh: { type: "Realtime", throttleSeconds: 0 },
          },
        },
      );
      await expect(table.getByTestId("ErrorComponent")).toContainText(
        "Simulated table request timeout",
      );
      const failedSubscriptionRequests = subscriptionRequests;
      await table.getByRole("button", { name: "Retry", exact: true }).click();
      await expect
        .poll(() => subscriptionRequests)
        .toBe(failedSubscriptionRequests + 1);
      await expect(table.getByTestId("ErrorComponent")).not.toBeVisible();
      await projectDb.count_records!.insert!({ id: 1004 });
      await expect(rows.first()).toContainText("1,004");
      expect(subscriptionRequests).toBe(failedSubscriptionRequests + 1);
    });

    await test.step("Realtime card updates preserve open details and scroll position", async () => {
      const { db: projectDb } = await deployment.connectProjectAs("admin");
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          options: {
            ...tableWindow.options,
            hideCount: true,
            viewAs: { type: "card" },
            refresh: { type: "Realtime", throttleSeconds: 0 },
          },
        },
      );
      const cards = table.getByTestId("CardView.row");
      await expect(cards).toHaveCount(25);
      await cards.first().locator(".CardHeader button.ta-left").click();
      const details = page.locator(".DetailedCardPopup");
      await expect(details).toBeVisible();
      const cardColumn = table.locator(".CardView_Column");
      await cardColumn.evaluate((element) => {
        element.scrollTop = 80;
      });
      await expect
        .poll(() => cardColumn.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(0);
      await projectDb.count_records!.insert!({ id: 1005 });
      await expect(cards.first()).toContainText("1,005");
      await expect(details).toBeVisible();
      await expect
        .poll(() => cardColumn.evaluate((element) => element.scrollTop))
        .toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await expect(details).not.toBeVisible();
    });

    await test.step("A pending or failed next-page query preserves rows and can be retried", async () => {
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: "<=", value: 24 }],
          options: { ...tableWindow.options, hideCount: true },
        },
      );
      await expect(rows).toHaveCount(24);
      blockNextPages = true;
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: "<=", value: 25 }],
        },
      );
      await expect.poll(() => pendingNextPages.length).toBeGreaterThan(0);
      await expect(rows).toHaveCount(25);
      blockNextPages = false;
      pendingNextPages.splice(0).forEach((failRequest) => failRequest());
      await expect(table.getByTestId("ErrorComponent")).toContainText(
        "Simulated table request timeout",
      );
      await expect(rows).toHaveCount(25);
      await table.getByRole("button", { name: "Retry", exact: true }).click();
      await expect(table.getByTestId("ErrorComponent")).not.toBeVisible();
      await expect(rows).toHaveCount(25);
      await expect(table.getByTestId("Pagination.nextPage")).toBeDisabled();
    });

    await test.step("A delayed failed request does not leave the next filter empty", async () => {
      failNextRows = true;
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: "<=", value: 1 }],
        },
      );
      await expect.poll(() => pendingRowFailures.length).toBe(1);
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: "<=", value: 2 }],
        },
      );
      await expect(rows).toHaveCount(2);
      pendingRowFailures.splice(0).forEach((failRequest) => failRequest());
      await expect(rows).toHaveCount(2);
      await expect(table.getByTestId("ErrorComponent")).not.toBeVisible();
    });

    await test.step("A failed row query retries the same filter without reloading", async () => {
      failNextRows = true;
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          filter: [{ fieldName: "id", type: "<=", value: 3 }],
        },
      );
      await expect.poll(() => pendingRowFailures.length).toBe(1);
      pendingRowFailures.splice(0).forEach((failRequest) => failRequest());
      await expect(table.getByTestId("ErrorComponent")).toContainText(
        "Simulated table request timeout",
      );
      await table.getByRole("button", { name: "Retry", exact: true }).click();
      await expect(rows).toHaveCount(3);
      await expect(table.getByTestId("ErrorComponent")).not.toBeVisible();
    });

    await test.step("Disabling interval refresh stops further row requests", async () => {
      const initialRequests = findRequests.length;
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          options: {
            ...tableWindow.options,
            hideCount: true,
            refresh: { type: "Interval", intervalSeconds: 0.1 },
          },
        },
      );
      await expect
        .poll(() => findRequests.length)
        .toBeGreaterThan(initialRequests + 1);
      await windowsHandler.update(
        { id: tableWindow.id },
        {
          options: {
            ...tableWindow.options,
            hideCount: true,
            refresh: { type: "None" },
          },
        },
      );
      await page.waitForTimeout(300);
      const stoppedRequests = findRequests.length;
      await page.waitForTimeout(400);
      expect(findRequests.length).toBe(stoppedRequests);
    });
  } finally {
    await deployment.dispose();
  }
});

test("Editing and linked selection use a published unique key when part of the primary key is hidden", async ({
  page,
}) => {
  const configId = "partial-primary-key";
  const workspaceName = "Restricted records";
  const tableNames = ["records", "notes"];
  const deployment = await createTestDeployment({
    configId,
    users: [{ key: "reader", type: "default" }],
    configPath: createConfigTestProject({
      id: configId,
      connection: {
        table_options: {
          records: {
            columns: { external_id: { renderAs: { type: "MarkdownPopup" } } },
            referenceDisplay: {
              columns: [{ name: "title" }, { name: "external_id" }],
            },
          },
        },
      },
      tableConfig: {
        records: {
          columns: {
            tenant_id: "int",
            id: "int",
            external_id: "text NOT NULL UNIQUE",
            title: "text NOT NULL",
          },
          constraints: { records_pk: "PRIMARY KEY (tenant_id, id)" },
        },
        notes: {
          columns: {
            record_key: "text PRIMARY KEY REFERENCES records(external_id)",
            body: "text",
          },
        },
      },
      accessControl: [
        {
          userTypes: ["default"],
          dbsPermissions: {
            viewPublishedWorkspaces: { workspaceNames: [workspaceName] },
          },
          dbPermissions: {
            type: "Custom",
            customTables: [
              {
                tableName: "records",
                select: { fields: ["id", "external_id", "title"] },
                update: { fields: ["title"] },
              },
              { tableName: "notes", select: true },
            ],
          },
        },
      ],
      workspaces: [
        {
          name: workspaceName,
          layout: {
            id: "root",
            size: 1,
            type: "col",
            items: tableNames.map((tableName) => ({
              id: tableName,
              tableName,
              viewType: "table",
              type: "item",
              size: 1,
            })),
          },
          windows: tableNames.map((table_name) => ({
            id: table_name,
            table_name,
            type: "table",
            viewAs: { type: table_name === "notes" ? "card" : "table" },
          })),
        },
      ],
    }),
    logPath: test.info().outputPath("partial-primary-key.log"),
    seed: async ({ projectDatabase, stateDatabase }) => {
      await projectDatabase.query(`
        INSERT INTO records VALUES (1, 7, 'a', 'First'), (2, 7, 'b', 'Second');
        INSERT INTO notes VALUES ('a', 'First note'), ('b', 'Second note');`);
      await stateDatabase.query(
        `INSERT INTO links (workspace_id, user_id, w1_id, w2_id, options, last_updated)
        SELECT records.workspace_id, records.user_id, records.id, notes.id, $1, 1
        FROM windows records JOIN windows notes USING (workspace_id)
        WHERE records.table_name = 'records' AND notes.table_name = 'notes'`,
        [
          {
            type: "table",
            tablePath: [
              { table: "notes", on: [{ external_id: "record_key" }] },
            ],
          } satisfies DBSSchema["links"]["options"],
        ],
      );
    },
  });
  try {
    await page
      .context()
      .addCookies(deployment.storageStateAs("reader").cookies);
    await page.goto(deployment.dashboardUrl);
    const records = getTableWindow(page, "records");
    const notes = getTableWindow(page, "notes").getByTestId("CardView.row");
    await expect(notes).toHaveCount(2);
    const selected = records.getByRole("row").filter({ hasText: "Second" });
    await selected.getByText("Second", { exact: true }).click();
    await expect(notes).toHaveCount(1);
    await expect(notes).toContainText("Second note");

    /* Popups in the table and its linked card must preserve the selected record. */
    await notes.getByTestId("LinkedColumn.OpenRecord").click();
    await page.getByTestId("Popup.close").click();
    for (const row of [selected, notes]) {
      await row.getByRole("button", { name: "Show text" }).click();
      await page
        .getByTestId("Popup.content")
        .getByText("b", { exact: true })
        .click();
      await page.getByTestId("Popup.close").click();
      await expect(notes).toHaveCount(1);
    }

    await selected.getByTestId("dashboard.window.viewEditRow").click();
    const form = page.getByTestId("SmartForm");
    const title = form.locator(
      '[data-key="title"] input, [data-key="title"] textarea',
    );
    await expect(title).toHaveValue("Second");
    await title.fill("Updated");
    await form.getByTestId("SmartForm.update").click();
    await page.getByTestId("SmartForm.update.confirm").click();
    await expect(records.getByText("Updated", { exact: true })).toBeVisible();
    await expect(records.getByText("First", { exact: true })).toBeVisible();
  } finally {
    await deployment.dispose();
  }
});

test("Smart forms confirm discarding unsaved changes with an opaque dialog", async ({
  page,
}) => {
  const configId = "smart-form-close-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      tableConfig: {
        form_owners: {
          columns: { id: "integer PRIMARY KEY", name: "text NOT NULL" },
        },
        form_records: {
          columns: {
            id: "serial PRIMARY KEY",
            name: "text DEFAULT 'Untitled'",
            owner_id: "integer REFERENCES form_owners(id)",
            notes:
              "text DEFAULT 'A saved note that is long enough to open in a multiline input.'",
            tags: "text[] DEFAULT ARRAY['alpha', 'beta']",
          },
        },
      },
    }),
    logPath: test.info().outputPath("smart-form-close-server.log"),
    seed: async ({ projectDatabase }) => {
      await projectDatabase.query(`
        INSERT INTO form_owners VALUES (0, 'Only owner');
        INSERT INTO form_records (name) VALUES ('Saved');
      `);
    },
  });
  try {
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    await setOrAddWorkspace(page, "Smart forms");
    await getSearchListItem(page, { dataKey: "form_records" }).click();
    const table = getTableWindow(page, "form_records");
    const form = page.getByTestId("SmartForm");
    const nameInput = form
      .getByTestId("SmartFormField")
      .and(page.locator(getDataKey("name")))
      .locator("textarea, input");
    const ownerSelect = form.getByTestId("SmartFormFieldForeignKey");
    const confirmation = page.getByRole("dialog").filter({
      has: page.getByTestId("SmartForm.close.confirm"),
    });

    await test.step("Insert defaults close immediately; edited drafts require confirmation from every close control", async () => {
      await table.getByTestId("dashboard.window.rowInsert").click();
      await expect(nameInput).toHaveValue("Untitled");
      await expect(ownerSelect).toContainText("Only owner");
      await form.getByTestId("SmartForm.close").click();
      await expect(form).toHaveCount(0);

      await table.getByTestId("dashboard.window.rowInsert").click();
      await nameInput.fill("Draft");
      const closeActions = [
        () => form.getByTestId("SmartForm.close").click(),
        () => page.getByTestId("Popup.close").click(),
        () => page.keyboard.press("Escape"),
        () =>
          page
            .getByTestId("ClickCatchOverlay")
            .click({ position: { x: 1, y: 1 } }),
      ];
      for (const closeForm of closeActions) {
        await closeForm();
        await expect(confirmation).toBeVisible();
        await expect(confirmation).toHaveCSS("opacity", "1");
        await expect(confirmation).toHaveCSS("background-color", /^rgb\(/);
        await confirmation.getByRole("button", { name: "Cancel" }).click();
        await expect(confirmation).toHaveCount(0);
        await expect(nameInput).toHaveValue("Draft");
      }

      await nameInput.fill("Untitled");
      await form.getByTestId("SmartForm.close").click();
      await expect(form).toHaveCount(0);

      await table.getByTestId("dashboard.window.rowInsert").click();
      await nameInput.fill("Discarded draft");
      await form.getByTestId("SmartForm.close").click();
      await page.getByTestId("SmartForm.close.confirm").click();
      await expect(form).toHaveCount(0);
      await expect(table.locator(".d-row")).toHaveCount(1);
    });

    await test.step("Text inputs and textareas preserve native undo and redo", async () => {
      await table.getByTestId("dashboard.window.viewEditRow").click();
      const notesInput = form
        .getByTestId("SmartFormField")
        .and(page.locator(getDataKey("notes")))
        .locator("textarea");
      for (const input of [nameInput, notesInput]) {
        const savedValue = await input.inputValue();
        await input.focus();
        await input.press("ControlOrMeta+End");
        await input.pressSequentially("draft");
        await expect(input).toHaveValue(`${savedValue}draft`);
        /* Browsers can split a typing sequence into multiple undo steps. */
        let undoCount = 0;
        while ((await input.inputValue()) !== savedValue && undoCount < 5) {
          const currentValue = await input.inputValue();
          await input.press("ControlOrMeta+z");
          await expect(input).not.toHaveValue(currentValue);
          undoCount++;
        }
        await expect(input).toHaveValue(savedValue);
        for (let index = 0; index < undoCount; index++) {
          await input.press("ControlOrMeta+Shift+z");
        }
        await expect(input).toHaveValue(`${savedValue}draft`);
        for (let index = 0; index < undoCount; index++) {
          await input.press("ControlOrMeta+z");
        }
        await expect(input).toHaveValue(savedValue);
      }
      await form.getByTestId("SmartForm.close").click();
      await expect(form).toHaveCount(0);
    });

    await test.step("Array edits preserve the caret and chips match the input size", async () => {
      await table.getByTestId("dashboard.window.viewEditRow").click();
      const arrayEditor = form
        .getByTestId("SmartFormField")
        .and(page.locator(getDataKey("tags")))
        .locator(".ChipArrayEditor");
      const firstChip = arrayEditor.locator(".chip-component").first();
      const firstInput = firstChip.locator("input");
      await expect(firstChip).toHaveCSS("height", "32px");
      await expect(firstInput).toHaveCSS("font-size", "14px");
      await expect(firstChip.locator(":scope > svg")).toHaveCSS(
        "cursor",
        "grab",
      );
      await firstInput.click();
      await firstInput.press("Home");
      await firstInput.press("ArrowRight");
      await firstInput.pressSequentially("XY");
      await expect(firstInput).toHaveValue("aXYlpha");
      await expect(firstInput).toHaveJSProperty("selectionStart", 3);
      await firstInput.press("Shift+ArrowLeft");
      await firstInput.press("Shift+ArrowLeft");
      await firstInput.pressSequentially("Z");
      await expect(firstInput).toHaveValue("aZlpha");
      await expect(firstInput).toHaveJSProperty("selectionStart", 2);
      await firstInput.press("Backspace");
      await expect(firstInput).toHaveValue("alpha");
      await expect(firstInput).toHaveJSProperty("selectionStart", 1);
      await firstInput.press("ControlOrMeta+z");
      await expect(firstInput).toHaveValue("aZlpha");
      await firstInput.press("ControlOrMeta+Shift+z");
      await expect(firstInput).toHaveValue("alpha");
      await form.getByTestId("SmartForm.close").click();
      await expect(form).toHaveCount(0);
    });

    await test.step("Discarding updates preserves the saved row; reverting edits and saving close without a discard prompt", async () => {
      await table.getByTestId("dashboard.window.viewEditRow").click();
      await expect(nameInput).toHaveValue("Saved");
      await expect(ownerSelect).not.toContainText("Only owner");
      await nameInput.fill("Discarded update");
      await form.getByTestId("SmartForm.close").click();
      await expect(confirmation).toBeVisible();
      await page.getByTestId("SmartForm.close.confirm").click();
      await expect(form).toHaveCount(0);

      await table.getByTestId("dashboard.window.viewEditRow").click();
      await expect(nameInput).toHaveValue("Saved");
      await nameInput.fill("Changed");
      await nameInput.fill("Saved");
      await form.getByTestId("SmartForm.close").click();
      await expect(form).toHaveCount(0);

      await table.getByTestId("dashboard.window.viewEditRow").click();
      await nameInput.fill("Updated");
      await form.getByTestId("SmartForm.update").click();
      await page.getByTestId("SmartForm.update.confirm").click();
      await expect(form.getByText("Updated!", { exact: true })).toBeVisible();
      await page.getByTestId("Popup.close").click();
      await expect(confirmation).toHaveCount(0, { timeout: 0 });
      await expect(form).toHaveCount(0);
      await expect(table.getByText("Updated", { exact: true })).toBeVisible();
    });

    await test.step("Saved inserts close during the success message without a discard prompt", async () => {
      await table.getByTestId("dashboard.window.rowInsert").click();
      await nameInput.fill("Inserted");
      await form.getByTestId("SmartForm.insert").click();
      await expect(form.getByText("Inserted!", { exact: true })).toBeVisible();
      await page.getByTestId("Popup.close").click();
      await expect(confirmation).toHaveCount(0, { timeout: 0 });
      await expect(form).toHaveCount(0);
      await expect(table.getByText("Inserted", { exact: true })).toBeVisible();
      const { db } = await deployment.connectProjectAs("admin");
      expect(
        await db.form_records!.findOne!({ name: "Inserted" }),
      ).toMatchObject({ owner_id: 0 });
    });

    await test.step("A single foreign-key search result requires a selection", async () => {
      const { db } = await deployment.connectProjectAs("admin");
      await db.form_owners!.insertMany!(
        Array.from({ length: 20 }, (_, index) => ({
          id: index + 1,
          name: `Owner ${index + 1}`,
        })),
      );
      await table.getByTestId("dashboard.window.rowInsert").click();
      await ownerSelect.click();
      const options = page.getByTestId("SearchList").last();
      await options.getByTestId("SearchList.Input").fill("Owner 17");
      await expect(options.getByRole("option")).toHaveCount(1);
      await expect(options.getByRole("option")).toContainText("Owner 17");
      await page.keyboard.press("Escape");
      await expect(ownerSelect).not.toContainText("Owner 17");
      await form.getByTestId("SmartForm.close").click();
      await expect(form).toHaveCount(0);
    });
  } finally {
    await deployment.dispose();
  }
});

test("Map hovers show inline summary fields and SQL values without popup controls", async ({
  page,
}) => {
  const configId = "map-hover-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      onInitSQL: "CREATE EXTENSION IF NOT EXISTS postgis",
      tableConfig: {
        markers: {
          columns: {
            sector: "text NOT NULL",
            code: "text",
            location: "geography(Point, 4326)",
            label: "text",
            sequence_no: "integer GENERATED BY DEFAULT AS IDENTITY",
          },
          constraints: { markers_key: "UNIQUE (sector, code)" },
        },
        places: {
          columns: {
            name: "text PRIMARY KEY",
            population: "integer",
            location: "geometry(Point, 4326)",
            notes: "text",
          },
        },
        map_sides: {
          view: "SELECT * FROM (VALUES (-0.8, 'West'), (-0.65, 'East')) AS sides(delta, side)",
        },
      },
      connection: {
        table_options: {
          markers: {
            card: { headerColumn: "label", summaryFields: ["sector", "code"] },
          },
          places: {
            card: { headerColumn: "name", summaryFields: ["population"] },
            columns: { population: { label: "Residents" } },
          },
        },
      },
      workspaces: [
        {
          name: "Map hovers",
          layout: {
            id: "root",
            type: "col",
            size: 1,
            items: [
              {
                id: "places",
                type: "item",
                tableName: "places",
                viewType: "map",
                size: 1,
              },
              {
                id: "markers",
                type: "item",
                tableName: "markers",
                viewType: "table",
                size: 1,
              },
            ],
          },
          windows: [
            { id: "markers", type: "table", table_name: "markers" },
            {
              id: "places",
              type: "map",
              hideLayersBtn: true,
              layers: [
                {
                  type: "local-table",
                  table_name: "places",
                  geoColumn: "location",
                },
                {
                  type: "table",
                  windowId: "markers",
                  geoColumn: "location",
                },
                {
                  type: "sql",
                  sql: `SELECT name AS detail, notes AS detail,
                    ST_Translate(places.location, ST_X(markers.location::geometry) - 0.25, 0) AS location
                    FROM places CROSS JOIN markers WHERE markers.code IS NOT NULL`,
                  geoColumn: "location",
                },
                {
                  type: "sql",
                  sql: "SELECT name, side, ST_Translate(location, delta, 0) AS location FROM places CROSS JOIN map_sides",
                  geoColumn: "location",
                },
                {
                  type: "sql",
                  sql: "SELECT 42 AS answer, ST_Buffer(ST_Point(0.5, 0, 4326), 0.02, 2048)::geography AS location",
                  geoColumn: "location",
                },
              ],
            },
          ],
        },
      ],
    }),
    logPath: test.info().outputPath("map-hover-server.log"),
    seed: async ({ projectDatabase, stateDatabase }) => {
      await projectDatabase.query(
        "INSERT INTO places VALUES ('Harbour', 1200, ST_SetSRID(ST_Point(0, 0), 4326), 'Detail only')",
      );
      await projectDatabase.query(`
        INSERT INTO markers (sector, code, location, label) VALUES
          ('North', repeat('A', 80), ST_Point(-0.25, 0, 4326), 'Pier'),
          ('North', NULL, ST_Point(0.25, 0, 4326), 'Quay'),
          ('North', NULL, ST_Point(0.75, 0, 4326), 'East'),
          ('North', NULL, ST_Point(0.75, 0, 4326), 'West')`);
      await stateDatabase.query(
        "UPDATE windows SET options = options || $1 WHERE type = 'map'",
        [
          {
            latitude: 0,
            longitude: 0,
            zoom: 8,
            extent: [-1, -1, 1, 1],
            extentBehavior: "freeRoam",
            tileURLs: [],
            showCardOnClick: true,
          } satisfies WindowData<"map">["options"],
        ],
      );
    },
  });
  try {
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const map = page.locator(".DeckGLMapDiv");
    const hoverPoint = async (longitude: number) => {
      const { x, y } = await map.evaluate(
        (element: DeckGLMapDivDemoControls, longitude) =>
          element.getLatLngXY({ latitude: 0, longitude }),
        longitude,
      );
      await page.mouse.move(x, y);
    };
    const tooltip = page.locator(".positioning_tooltip");
    await expect(async () => {
      await hoverPoint(0);
      await expect(tooltip.locator(".SmartCardHeader")).toHaveText("Harbour", {
        timeout: 1000,
      });
    }).toPass(TWENTY_SECONDS_OR_MORE);
    const field = tooltip.locator(".SmartCardCol");
    await expect(field).toHaveCount(1);
    await expect(field).toBeVisible();
    await expect(field.locator("label")).toHaveText("Residents");
    await expect(field).toContainText("1,200");
    await expect(tooltip.getByRole("button")).toHaveCount(0);
    await hoverPoint(-0.25);
    await expect(tooltip.locator(".SmartCardHeader")).toHaveText("Pier");
    const values = field.locator("label + *");
    await expect(values).toHaveCount(2);
    /* Values should line up after the widest label and fit the popup. */
    const [sectorX, codeX] = await values.evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().x),
    );
    expect(sectorX).toBeGreaterThan(
      await field.first().evaluate((row) => row.getBoundingClientRect().x),
    );
    expect(codeX).toBe(sectorX);
    expect(
      await tooltip
        .getByTestId("Popup.content")
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.getByTestId("SmartForm.delete")).toBeVisible();
    await page.getByTestId("SmartForm.close").click();
    await hoverPoint(0.25);
    await expect(tooltip.locator(".SmartCardHeader")).toHaveText("Quay");
    await hoverPoint(0.75);
    await expect(tooltip).toContainText("Multiple records match this feature");
    await page.mouse.down();
    await page.mouse.up();
    const locationDetails = page
      .getByRole("dialog")
      .filter({ has: page.getByRole("heading", { name: "markers" }) });
    await expect(locationDetails).toContainText(
      "Multiple records match this feature",
    );
    await locationDetails.getByRole("button", { name: "Close" }).click();
    await expect(locationDetails).toHaveCount(0);
    const markerRows = getTableWindow(page, "markers").locator(".d-row");
    await expect(markerRows).toHaveCount(2);
    await hoverPoint(0.75);
    await page.mouse.down();
    await page.mouse.up();
    await expect(markerRows).toHaveCount(4);
    await locationDetails.getByRole("button", { name: "Close" }).click();

    const { db } = await deployment.connectProjectAs("admin");
    /* Another join result now shares the key of the plotted SQL feature. */
    await db.markers!.update!({ label: "Quay" }, { code: "B" });
    await db.places!.update!(
      { name: "Harbour" },
      { notes: "Updated after plotting" },
    );
    await hoverPoint(-0.5);
    await expect(field.locator("label")).toHaveText(["detail", "detail"]);
    await expect(field).toContainText(["Harbour", "Updated after plotting"]);
    await hoverPoint(-0.65);
    await expect(tooltip).toContainText("East");
    await hoverPoint(0.5);
    await expect(field.locator("label")).toHaveText("answer");
    await expect(field).toContainText("42");
    await page.mouse.move(0, 0);
    await expect(tooltip).toHaveCount(0);
  } finally {
    await deployment.dispose();
  }
});

test("Map color rules inherit foreign key styles, match SQL values and keep the layer fallback", async ({
  page,
}) => {
  const configId = "map-color-rules-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      onInitSQL: "CREATE EXTENSION IF NOT EXISTS postgis",
      tableConfig: {
        marker_categories: {
          columns: { id: "text PRIMARY KEY" },
        },
        map_markers: {
          columns: {
            id: "integer PRIMARY KEY",
            category: "text REFERENCES marker_categories(id)",
            score: "bigint",
            location: "geometry(Point, 4326)",
          },
        },
      },
      connection: {
        table_options: {
          marker_categories: {
            columns: {
              id: {
                style: {
                  type: "Conditional",
                  column: "id",
                  conditions: [
                    {
                      operator: "=",
                      condition: "Harbour",
                      textColor: "#123456",
                      chipColor: "#ffffff",
                    },
                    {
                      operator: "null",
                      condition: null,
                      cellColor: "#abcdef",
                    },
                  ],
                },
              },
            },
          },
          map_markers: {
            label: "Sites",
            columns: {
              location: { label: "Position" },
              category: { label: "Site type" },
              score: {
                label: "Site score",
                style: {
                  type: "Conditional",
                  conditions: [
                    {
                      operator: "in",
                      condition: ["9007199254740992", 0],
                      borderColor: "var(--blue-600)",
                      chipColor: "#ffffff",
                    },
                  ],
                },
              },
            },
          },
        },
      },
      workspaces: [
        {
          name: "Map color rules",
          layout: {
            id: "root",
            type: "col",
            size: 1,
            items: [
              {
                id: "markers",
                type: "item",
                tableName: "map_markers",
                viewType: "map",
                size: 1,
              },
            ],
          },
          windows: [
            {
              id: "markers",
              type: "map",
              layers: [
                {
                  type: "local-table",
                  table_name: "map_markers",
                  geoColumn: "location",
                },
                {
                  type: "sql",
                  sql: `SELECT score AS "Style value", ST_Translate(location, 0, 0.25) AS location FROM map_markers`,
                  geoColumn: "location",
                },
              ],
            },
          ],
        },
      ],
    }),
    logPath: test.info().outputPath("map-color-rules-server.log"),
    seed: async ({ stateDatabase, projectDatabase }) => {
      await projectDatabase.query(`
        INSERT INTO marker_categories VALUES ('Harbour'), ('Other');
        INSERT INTO map_markers VALUES
          (1, 'Harbour', 9007199254740993, ST_Point(-0.25, 0, 4326)),
          (2, NULL, 9007199254740992, ST_Point(0, 0, 4326)),
          (3, 'Other', 0, ST_Point(0.25, 0, 4326))`);
      await stateDatabase.query(
        `UPDATE links SET options = options || $1
         WHERE options->'dataSource'->>'type' = 'local-table'`,
        [
          {
            mapColorMode: { type: "fixed", colorArr: [20, 30, 40, 255] },
          } satisfies Pick<
            Extract<DBSSchema["links"]["options"], { type: "map" }>,
            "mapColorMode"
          >,
        ],
      );
      await stateDatabase.query(
        "UPDATE windows SET options = options || $1 WHERE type = 'map'",
        [
          {
            latitude: 0,
            longitude: 0,
            zoom: 8,
            extent: [-1, -1, 1, 1],
            extentBehavior: "freeRoam",
            tileURLs: [],
          } satisfies WindowData<"map">["options"],
        ],
      );
    },
  });
  try {
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const canvas = page.locator(".DeckGLMapDiv canvas");
    const getLayerColors = () =>
      canvas.evaluate((element: HTMLCanvasElement) => {
        const colors: Record<string, number[][]> = {};
        for (const layer of element._deckgl?.props.layers ?? []) {
          if (!layer || !("props" in layer)) continue;
          const { data, getFillColor } = (layer as GeoJsonLayer).props;
          if (
            !data ||
            typeof data !== "object" ||
            !("features" in data) ||
            typeof getFillColor !== "function"
          )
            continue;
          const source = data.features[0]?.properties?.type;
          if (source !== "table" && source !== "sql") continue;
          colors[source] = data.features
            .flatMap((feature, index) =>
              feature.geometry.type === "Point" ?
                [
                  {
                    longitude: feature.geometry.coordinates[0] ?? 0,
                    color: Array.from(
                      getFillColor(feature, {
                        index,
                        data: data.features,
                        target: [],
                      }),
                    ).slice(0, 3),
                  },
                ]
              : [],
            )
            .sort((first, second) => first.longitude - second.longitude)
            .map(({ color }) => color);
        }
        return colors;
      });
    await expect
      .poll(
        async () => Object.keys(await getLayerColors()).sort(),
        TWENTY_SECONDS_OR_MORE,
      )
      .toEqual(["sql", "table"]);
    const originalColors = await getLayerColors();
    const legend = page.locator(".DataLayerManager_Legend .LayerQuery");
    const layerTitle = "Sites (Position)";
    const tableStyle = legend
      .filter({ hasText: layerTitle })
      .getByTitle("Layer styling");
    const sqlStyle = legend
      .filter({ hasNotText: layerTitle })
      .getByTitle("Layer styling");
    const selectColorColumn = async (columnName: string) => {
      await page
        .getByRole("button", { name: "Single color", exact: true })
        .click();
      await getSearchListItem(page, { dataKey: columnName }).click();
    };
    const addRule = () =>
      page.getByRole("button", { name: "Add rule" }).click();
    const applyColors = () =>
      page.getByRole("button", { name: "Apply colors" }).click();

    await page.getByTestId("ChartLayerManager").click();
    await page.getByTestId("ChartLayerManager.AddChartLayer.addLayer").click();
    const layerOption = getSearchListItem(page, {
      dataKey: "map_markers.location",
    });
    await expect(layerOption).toContainText("Sites");
    await expect(layerOption).toContainText("Position");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    /* Unmatched markers keep the layer color when table rules apply. */
    await tableStyle.click();
    await expect(page.getByRole("heading", { name: layerTitle })).toBeVisible();
    await page.getByRole("button", { name: "Select...", exact: true }).click();
    await expect(
      getSearchListItem(page, { dataKey: "category" }),
    ).toContainText("Site type");
    await page.keyboard.press("Escape");
    await selectColorColumn("category");
    await expect(page.getByRole("button", { name: "Site type" })).toBeVisible();
    await applyColors();
    await expect.poll(getLayerColors).toEqual({
      ...originalColors,
      table: [[18, 52, 86], [171, 205, 239], originalColors.table?.[2]],
    });

    await tableStyle.click();
    await page.getByTitle("Remove rule").last().click();
    await page.getByTitle("Remove rule").click();
    await addRule();
    await page.getByLabel("Match value").fill("bour");
    const matches = page.getByTestId("SearchList.List");
    await expect(matches.getByRole("option")).toHaveCount(1);
    await matches.getByTitle("Harbour", { exact: true }).click();
    await page.getByTitle("Rule color", { exact: true }).click();
    await page.getByTitle("#EF4444", { exact: true }).click();
    await addRule();
    await page.getByTitle("Set to null").last().click();
    await applyColors();
    const tableColors = [
      [239, 68, 68],
      [255, 107, 44],
      originalColors.table?.[2],
    ];
    await expect
      .poll(getLayerColors)
      .toEqual({ ...originalColors, table: tableColors });

    /* The alias inherits the IN list. The adjacent bigint needs its own rule. */
    await sqlStyle.click();
    await selectColorColumn("Style value");
    await expect(
      page.getByRole("button", { name: "Site score" }),
    ).toBeVisible();
    await expect(page.getByLabel("Match value")).toHaveCount(2);
    await addRule();
    await page.getByLabel("Match value").last().fill("9007199254740993");
    await applyColors();
    const sqlColors = [
      [34, 197, 94],
      [28, 100, 242],
      [28, 100, 242],
    ];
    const configuredColors = { table: tableColors, sql: sqlColors };
    await expect.poll(getLayerColors).toEqual(configuredColors);
    await page.reload();
    await expect
      .poll(getLayerColors, TWENTY_SECONDS_OR_MORE)
      .toEqual(configuredColors);

    await tableStyle.click();
    await page.getByTitle("Reset selection", { exact: true }).click();
    await selectColorColumn("category");
    await expect(page.getByTitle("Rule color").first()).toHaveCSS(
      "background-color",
      "rgb(239, 68, 68)",
    );
    await page.getByTitle("Reset selection", { exact: true }).click();
    await applyColors();
    await expect
      .poll(getLayerColors)
      .toEqual({ ...originalColors, sql: sqlColors });
  } finally {
    await deployment.dispose();
  }
});

test("Time chart tooltips survive SVG captures in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const configId = "timechart-svg-tooltip-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({
      id: configId,
      tableConfig: {
        measurements: {
          columns: {
            measured_at: "timestamp",
            value: "integer",
            symbol: "text",
          },
        },
      },
    }),
    logPath: test.info().outputPath("timechart-svg-tooltip-server.log"),
    seed: async ({ stateDatabase, projectDatabase }) => {
      await projectDatabase.query(`
        INSERT INTO measurements
        SELECT now() - i * interval '1 hour', i + series, series::text
        FROM generate_series(0, 168) i, generate_series(1, 3) series;
      `);
      await stateDatabase.query(`
        INSERT INTO workspaces (name, user_id, connection_id, last_updated, options)
        SELECT 'Time chart tooltip', users.id, connections.id, 1, '{}'::jsonb
        FROM users, connections
        WHERE users.username = 'admin' AND connections.name = '${configId}';
        INSERT INTO windows (workspace_id, user_id, type, table_name, name, last_updated, options)
        SELECT id, user_id, 'timechart', 'measurements', 'Measurements', 1, '{}'::jsonb
        FROM workspaces WHERE name = 'Time chart tooltip';
        INSERT INTO links (w1_id, w2_id, workspace_id, user_id, last_updated, options)
        SELECT id, id, workspace_id, user_id, 1, '{"type":"timechart","groupByColumn":"symbol","columns":[{"name":"measured_at","statType":{"funcName":"$avg","numericColumn":"value"},"colorArr":[0,129,167,255]}],"dataSource":{"type":"local-table","localTableName":"measurements"}}'::jsonb
        FROM windows WHERE name = 'Measurements';
      `);
    },
  });
  try {
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const canvas = page.locator(".TimeChart canvas");
    await expect(canvas).toBeVisible();
    await expect
      .poll(() =>
        canvas.evaluate((element: HTMLCanvasElement) =>
          element._drawn?.shapes.some((shape) => shape.type === "multiline"),
        ),
      )
      .toBe(true);
    await page.evaluate(() => window.toSVG(document.body));
    await canvas.hover();
    await canvas.click();
    await expect
      .poll(() =>
        canvas.evaluate((element: HTMLCanvasElement) =>
          element._drawn?.shapes.some(
            (shape) => shape.id === "tooltipBottomDateLabel",
          ),
        ),
      )
      .toBe(true);
    const tooltipDate = await canvas.evaluate((element: HTMLCanvasElement) => {
      const tooltip = element._drawn?.shapes.find(
        (shape) => shape.id === "tooltipBottomDateLabel",
      );
      return tooltip?.type === "text" ? tooltip.text : undefined;
    });
    if (!tooltipDate) throw new Error("Expected a tooltip date");
    const screenshots = await page.evaluate(() => window.toSVG(document.body));
    if (!screenshots) throw new Error("Expected SVG screenshots");
    for (const screenshot of [screenshots.light, screenshots.dark]) {
      expect(screenshot).toContain(`>${tooltipDate}</text>`);
    }
  } finally {
    await deployment.dispose();
  }
});

test("Table tests", async ({ page }) => {
  test.skip(!!process.env[envNames.onlyVideo], "Only recording videos");
  const configId = "table-views-e2e";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({ id: configId, tableConfig: {} }),
    logPath: test.info().outputPath("table-views-server.log"),
  });
  try {
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);

    const wspName = "Table tests";
    await setOrAddWorkspace(page, wspName);
    await closeWorkspaceWindows(page);
    await setWspColLayout(page);

    const query = `
      CREATE EXTENSION IF NOT EXISTS postgis;
      DROP TABLE IF EXISTS orders CASCADE;
      DROP TABLE IF EXISTS users CASCADE;
      CREATE TABLE users (id UUID  PRIMARY KEY, first_name text, last_name text, email text, created_at timestamp default now(), type TEXT DEFAULT 'default', position numeric);
      ${QUERIES.orders}
      ALTER TABLE orders 
      ADD COLUMN total_cost NUMERIC NOT NULL DEFAULT random() * 100;
      ALTER TABLE orders ADD COLUMN delivery_address GEOGRAPHY DEFAULT st_point(-0.08 + random()/10, 51.5 + random()/10)::GEOGRAPHY;
      ALTER TABLE orders
      ADD COLUMN created_at timestamp default now() + (random() * 10 * '1day'::interval);
      ALTER TABLE orders ADD FOREIGN KEY (user_id) REFERENCES users;
      INSERT INTO users (id, first_name, last_name, email, type, position)
      SELECT 
        user_id, 
        "left"(user_id::TEXT, 8), 
        "right"(user_id::TEXT, 8), 
        "left"(user_id::TEXT, 8) || "right"(user_id::TEXT, 8) || '@gmail.com',  
        CASE WHEN rownumid = 1 THEN 'default' WHEN rownumid = 2 THEN 'admin' WHEN random() < .5 THEN 'default' ELSE 'admin' END, 
        row_number() over()
      FROM (
        SELECT *, row_number() over( PARTITION BY user_id) as dpid, row_number() over() as rownumid
        FROM (
          SELECT rownum, gen_random_uuid() as user_id
          FROM generate_series(1, 1e2) as rownum
        ) t
      ) t1
      WHERE dpid = 1;
      
      INSERT INTO orders (user_id, status)
      SELECT u.id, 'completed'
      FROM (
        SELECT rownum 
        FROM generate_series(1, 1e2) as rownum
      ) t
      LEFT JOIN users u ON true;
      `;
    await page.evaluate(async (query) => {
      try {
        await (window as any).sql(query);
      } catch (err) {
        document.body.innerText = JSON.stringify(err);
      }
    }, query);

    await getSearchListItem(page, { dataKey: "users" }).click();
    const usersTable = await getTableWindow(page, "users");

    await test.step("Column resize survives a header update and clears its highlight on release over rows", async () => {
      const { db } = await deployment.connectStateAs("admin");
      const usersWindow = await db.windows!.findOne({ table_name: "users" });
      if (!usersWindow) throw new Error("Expected a users table window");
      const columnHeader = usersTable
        .getByTestId("TableHeader")
        .locator(getDataKey("id"));
      const columnBounds = await columnHeader.boundingBox();
      if (!columnBounds) {
        throw new Error("Expected a visible column header");
      }
      const resizeStartX = columnBounds.x + columnBounds.width - 3;
      const resizeStartY = columnBounds.y + columnBounds.height / 2;
      await page.mouse.move(resizeStartX, resizeStartY);
      await page.mouse.down();
      await expect(columnHeader).toHaveClass(/resizing-ew/);
      await db.windows!.update(
        { id: usersWindow.id },
        { options: { ...usersWindow.options, showSubLabel: true } },
      );
      await expect(columnHeader.getByTitle("Primary key")).toBeVisible();
      await page.mouse.move(resizeStartX + 40, resizeStartY + 50, {
        steps: 5,
      });
      await page.mouse.up();
      await expect(columnHeader).not.toHaveClass(/resizing-ew/);
      await expect
        .poll(() =>
          columnHeader.evaluate(
            (header) => header.getBoundingClientRect().width,
          ),
        )
        .toBeGreaterThan(columnBounds.width);
      await db.windows!.update(
        { id: usersWindow.id },
        { options: usersWindow.options },
      );
    });

    await test.step("View resize works after repeatedly locking and unlocking the layout", async () => {
      await getSearchListItem(page, { dataKey: "orders" }).click();
      const ordersTable = await getTableWindow(page, "orders");
      const viewResizer = page.locator(".silver-grid-resizer");
      const layoutToggle = page.getByTestId(
        "WorkspaceMenu.toggleWorkspaceLayoutMode",
      );
      await expect(layoutToggle).toHaveAttribute("aria-pressed", "false");
      await expect(viewResizer).toHaveCount(1);
      const getPreviousViewHeight = () =>
        viewResizer.evaluate(
          (resizer) =>
            resizer.previousElementSibling!.getBoundingClientRect().height,
        );

      for (const isFixedLayout of [true, false, true, false]) {
        await layoutToggle.click();
        await expect(layoutToggle).toHaveAttribute(
          "aria-pressed",
          String(isFixedLayout),
        );
        await expect(viewResizer).toHaveCSS(
          "cursor",
          isFixedLayout ? "default" : "ns-resize",
        );
        const resizerBounds = (await viewResizer.boundingBox())!;
        const previousViewHeight = await getPreviousViewHeight();
        const startX = resizerBounds.x + resizerBounds.width / 2;
        const startY = resizerBounds.y + resizerBounds.height / 2;
        await page.mouse.move(startX, startY);
        await page.mouse.down();
        await page.mouse.move(startX, startY + 60, { steps: 5 });
        await page.mouse.up();

        if (isFixedLayout) {
          expect(await getPreviousViewHeight()).toBe(previousViewHeight);
        } else {
          await expect
            .poll(getPreviousViewHeight)
            .toBeGreaterThan(previousViewHeight + 40);
        }
      }

      await ordersTable.getByTestId("dashboard.window.close").click();
      await expect(ordersTable).toHaveCount(0);
    });

    /** Test pagination */
    let pageInput = await usersTable.getByTestId("Pagination.page");
    await expect(pageInput).toHaveValue("1");
    await expect(pageInput).toHaveAttribute("min", "1");
    await expect(pageInput).toHaveAttribute("max", "4");
    await expect(
      usersTable.getByTestId("Pagination.pageCountInfo"),
    ).toContainText(`4 pages  (100 rows)`);
    await usersTable.getByTestId("Pagination.lastPage").click();
    pageInput = await usersTable.getByTestId("Pagination.page");
    await pageInput.scrollIntoViewIfNeeded();
    await expect(pageInput).toHaveValue("4");
    await usersTable.getByTestId("Pagination.firstPage").click();
    await expect(pageInput).toHaveValue("1");
    await usersTable.getByTestId("Pagination.nextPage").click();
    await expect(pageInput).toHaveValue("2");
    await usersTable.getByTestId("Pagination.lastPage").click();
    await usersTable.getByTestId("Pagination.pageSize").click();
    await page
      .getByTestId("Pagination.pageSize")
      .locator(getDataKey("50"))
      .click();
    await expect(pageInput).toHaveValue("2");
    await expect(usersTable.getByTestId("Pagination.pageCountInfo")).toHaveText(
      `2 pages  (100 rows)`,
    );

    await usersTable.getByTestId("AddColumnMenu").click();
    await getSearchListItem(page.getByTestId("AddColumnMenu"), {
      dataKey: "Referenced",
    }).click();
    await getSearchListItem(page.getByTestId("JoinPathSelectorV2"), {
      dataKey: "orders",
    }).click(TWENTY_SECONDS_OR_MORE);
    await page.getByTestId("LinkedColumn.ColumnList.toggle").click();
    await page.waitForTimeout(1e3);
    await getSearchListItem(page, { dataKey: "total_cost" })
      .getByTestId("SummariseColumn.toggle")
      .click();
    await page.waitForTimeout(1e3);
    await getSearchListItem(page.getByTestId("FunctionSelector"), {
      dataKey: "$sum",
    }).click();
    await page.getByTestId("SummariseColumn.apply").click();
    await page
      .getByTestId("LinkedColumn.ColumnListMenu")
      .getByTestId("Popup.close")
      .click();
    await page.getByTestId("LinkedColumn.Add").click();

    await page.waitForTimeout(1e3);
    await usersTable.getByTestId("AddColumnMenu").click();
    await getSearchListItem(page.getByTestId("AddColumnMenu"), {
      dataKey: "Referenced",
    }).click();
    await getSearchListItem(page.getByTestId("JoinPathSelectorV2"), {
      dataKey: "orders",
    }).click(TWENTY_SECONDS_OR_MORE);
    await page.getByTestId("QuickAddComputedColumn").click();
    await getSearchListItem(page.getByTestId("FunctionSelector"), {
      dataKey: "$countAll",
    }).click();
    await page.getByTestId("QuickAddComputedColumn.Add").click();
    await page.getByTestId("LinkedColumn.Add").click();

    const linkedRecordsCount = usersTable
      .getByTestId("LinkedColumn.OpenRecords")
      .first();
    await expect(linkedRecordsCount).toHaveText("100", TWENTY_SECONDS_OR_MORE);
    await linkedRecordsCount.click();
    const linkedRecordsPopup = page.getByTestId("Popup.content").last();
    await expect(
      linkedRecordsPopup.getByTestId("Pagination.pageCountInfo"),
    ).toContainText("100 rows", TWENTY_SECONDS_OR_MORE);
    await page.getByTestId("Popup.close").last().click();

    await usersTable.getByTestId("AddChartMenu.Map").click();
    await page
      .getByTestId("AddChartMenu.Map")
      .getByRole("option")
      .filter({ hasText: "orders (delivery_address)" })
      .click();
    await test.step("Follow data reports missing locations for the selected row until the map is panned", async () => {
      const map = page.getByTestId("Window.ChildChart");
      await expect(map.getByTestId("MapExtentBehavior")).toContainText(
        "Follow data",
      );
      await page.evaluate(async () => {
        await (window as typeof window & { sql: SQLHandler }).sql(
          "UPDATE orders SET delivery_address = NULL",
        );
      });
      const selectedRow = usersTable.locator(".d-row").first();
      await selectedRow.click();
      const mapInfo = map.locator(".MapInfoSection");
      await expect(mapInfo).toHaveText(
        "No location data found for the selected row.",
        TWENTY_SECONDS_OR_MORE,
      );
      const canvas = map.locator("canvas");
      await canvas.dragTo(canvas, {
        targetPosition: { x: 100, y: 100 },
        steps: 5,
      });
      await expect(mapInfo).toBeHidden();
      await selectedRow.click();
      await page.evaluate(async () => {
        await (window as typeof window & { sql: SQLHandler }).sql(
          "UPDATE orders SET delivery_address = DEFAULT",
        );
      });
    });
    await test.step("Tilted vector basemap keeps river lines below water and ferry routes below bridge decks and station roofs", async () => {
      const { db } = await deployment.connectStateAs("admin");
      const mapWindow = await db.windows!.findOne({ type: "map" });
      if (!mapWindow) throw new Error("Expected a map window");
      const tileURL =
        "https://vector.openstreetmap.org/shortbread_v1/{z}/{x}/{y}.mvt";
      const tileData = createVectorBasemapFixture();
      await page.route(
        "https://vector.openstreetmap.org/shortbread_v1/**",
        (route) =>
          route.fulfill({
            contentType: "application/x-protobuf",
            body: tileData,
          }),
      );
      await db.windows!.update(
        { id: mapWindow.id },
        {
          options: {
            ...mapWindow.options,
            /* Pasted URLs with surrounding whitespace must still load as MVT. */
            tileURLs: [` ${tileURL}\n`],
            basemapOpacity: 1,
            extentBehavior: "freeRoam",
          },
        },
      );
      const canvas = page.getByTestId("Window.ChildChart").locator("canvas");
      await expect
        .poll(() =>
          canvas.evaluate((canvasElement) => {
            const deck = (canvasElement as HTMLCanvasElement)._deckgl;
            return deck?.props.layers.some(
              (layer) =>
                layer &&
                "props" in layer &&
                layer.props.id === "basemap-vector" &&
                layer.props.opacity === 1,
            );
          }),
        )
        .toBe(true);
      await canvas.evaluate((canvasElement) => {
        const deck = (canvasElement as HTMLCanvasElement)._deckgl;
        const [view] = deck?.getViews() ?? [];
        if (!deck || !view) throw new Error("Expected an initialized map");
        const longitude = (8187.5 / 2 ** 14) * 360 - 180;
        const latitude =
          (Math.atan(Math.sinh(Math.PI * (1 - (2 * 5447.5) / 2 ** 14))) * 180) /
          Math.PI;
        deck.setProps({
          /* Keep renderer fixtures independent of dashboard data updates. */
          onViewStateChange: () => {},
          onHover: () => {},
          onInteractionStateChange: ({ isZooming, inTransition }) => {
            canvasElement.setAttribute(
              "data-map-moving",
              String(!!(isZooming || inTransition)),
            );
          },
          initialViewState: {
            [view.id]: { longitude, latitude, zoom: 14, pitch: 45 },
          },
        });
      });
      await expect
        .poll(
          () =>
            canvas.evaluate((canvasElement) => {
              const mapCanvas = canvasElement as HTMLCanvasElement;
              const viewport = mapCanvas._deckgl?.getViewports()[0];
              const image = document.createElement("canvas");
              image.width = mapCanvas.width;
              image.height = mapCanvas.height;
              const context = image.getContext("2d");
              if (!viewport || !context) return [];
              mapCanvas._deckgl?.redraw("Read vector basemap pixels");
              context.drawImage(mapCanvas, 0, 0);
              return [
                [0.3, 0.6],
                [0.5, 0.5],
                [0.52, 0.75],
              ].map(([tileX = 0, tileY = 0]) => {
                const longitude = ((8187 + tileX) / 2 ** 14) * 360 - 180;
                const latitude =
                  (Math.atan(
                    Math.sinh(Math.PI * (1 - (2 * (5447 + tileY)) / 2 ** 14)),
                  ) *
                    180) /
                  Math.PI;
                const [screenX = 0, screenY = 0] = viewport.project([
                  longitude,
                  latitude,
                ]);
                return Array.from(
                  context.getImageData(
                    Math.round((screenX * mapCanvas.width) / viewport.width),
                    Math.round((screenY * mapCanvas.height) / viewport.height),
                    1,
                    1,
                  ).data,
                ).slice(0, 3);
              });
            }),
          TWENTY_SECONDS_OR_MORE,
        )
        .toEqual([
          [139, 211, 224],
          [201, 200, 187],
          [237, 235, 219],
        ]);
      await test.step("Zoom adds motorways and local detail while place labels keep their halos and avoid collisions", async () => {
        for (const zoom of [7, 8, 10.2, 10.5, 10.8, 11, 14, 17]) {
          await canvas.evaluate((canvasElement, zoom) => {
            const deck = (canvasElement as HTMLCanvasElement)._deckgl;
            const [view] = deck?.getViews() ?? [];
            if (!deck || !view) throw new Error("Expected an initialized map");
            const tileZoom = Math.min(Math.round(zoom), 14);
            const tileX = Math.floor(8187 / 2 ** (14 - tileZoom));
            const tileY = Math.floor(5447 / 2 ** (14 - tileZoom));
            const longitude = ((tileX + 0.5) / 2 ** tileZoom) * 360 - 180;
            const latitude =
              (Math.atan(
                Math.sinh(Math.PI * (1 - (2 * (tileY + 0.43)) / 2 ** tileZoom)),
              ) *
                180) /
              Math.PI;
            deck.setProps({
              initialViewState: { [view.id]: { longitude, latitude, zoom } },
            });
          }, zoom);
          await expect
            .poll(
              () =>
                canvas.evaluate((canvasElement) => {
                  const mapCanvas = canvasElement as HTMLCanvasElement;
                  const deck = mapCanvas._deckgl;
                  const viewport = deck?.getViewports()[0];
                  if (!deck || !viewport) return undefined;
                  const basemap = deck.props.layers.find(
                    (layer): layer is MVTLayer =>
                      !!layer && "id" in layer && layer.id === "basemap-vector",
                  );
                  /* A dashboard refresh can replace the basemap between zooms. */
                  if (basemap && !basemap.props.pickable) {
                    deck.setProps({
                      layers: deck.props.layers.map((layer) =>
                        layer === basemap ?
                          basemap.clone({ pickable: true })
                        : layer,
                      ),
                    });
                    return undefined;
                  }
                  const basemapState = basemap?.state;
                  const tile = basemapState?.tileset?.selectedTiles?.find(
                    (tile) =>
                      tile.isLoaded &&
                      tile.index.z === Math.min(Math.round(viewport.zoom), 14),
                  );
                  if (!tile?.layers) return undefined;
                  const roads = tile.layers.find((layer) =>
                    layer.id.endsWith("-streets"),
                  )?.props.data;
                  deck.redraw("Check vector labels");
                  const labels = deck.pickObjects({
                    x: viewport.width / 2 - 180,
                    y: viewport.height / 2 - 80,
                    width: 360,
                    height: 160,
                    layerIds: ["basemap-vector"],
                  });
                  /* Backgrounds and glyphs both return the same feature. */
                  const visiblePlacesByLocation = new Map<string, string>();
                  for (const { object } of labels) {
                    if (object.properties.layerName === "place_labels") {
                      visiblePlacesByLocation.set(
                        JSON.stringify([
                          object.properties.name,
                          object.geometry.coordinates,
                        ]),
                        object.properties.name,
                      );
                    }
                  }
                  const image = document.createElement("canvas");
                  image.width = mapCanvas.width;
                  image.height = mapCanvas.height;
                  const context = image.getContext("2d");
                  if (!context) return undefined;
                  deck.redraw("Read label halo pixels");
                  context.drawImage(mapCanvas, 0, 0);
                  const pixels = context.getImageData(
                    Math.round(mapCanvas.width / 2 - 90),
                    Math.round(mapCanvas.height / 2 - 20),
                    180,
                    40,
                  ).data;
                  let haloPixels = 0;
                  for (let index = 0; index < pixels.length; index += 4) {
                    if (
                      (pixels[index] ?? 0) > 225 &&
                      (pixels[index + 1] ?? 0) > 225 &&
                      (pixels[index + 2] ?? 0) > 225
                    ) {
                      haloPixels++;
                    }
                  }
                  return {
                    labels: Array.from(visiblePlacesByLocation.values()),
                    hasHalo: haloPixels > 10,
                    roadKinds:
                      Array.isArray(roads) ?
                        roads.map((road) => road.properties.kind).sort()
                      : [],
                  };
                }),
              TWENTY_SECONDS_OR_MORE,
            )
            .toEqual({
              labels: ["Milton Keynes"],
              hasHalo: true,
              roadKinds:
                zoom < 8 ? []
                : zoom < 10 ? ["motorway"]
                : ["motorway", "rail"],
            });
        }
      });
      await test.step("Labels collide across tile boundaries and stay visible after scroll zooming without panning", async () => {
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl;
          const [view] = deck?.getViews() ?? [];
          if (!deck || !view) throw new Error("Expected an initialized map");
          const longitude = (8188 / 2 ** 14) * 360 - 180;
          const latitude =
            (Math.atan(Math.sinh(Math.PI * (1 - (2 * 5447.05) / 2 ** 14))) *
              180) /
            Math.PI;
          deck.setProps({
            initialViewState: { [view.id]: { longitude, latitude, zoom: 14 } },
          });
        });
        const expectVisibleTown = async () => {
          await expect
            .poll(
              () =>
                canvas.evaluate((canvasElement) => {
                  const deck = (canvasElement as HTMLCanvasElement)._deckgl;
                  const viewport = deck?.getViewports()[0];
                  if (!deck || !viewport) return [];
                  return deck
                    .pickObjects({
                      x: viewport.width / 2 - 130,
                      y: viewport.height / 2 - 30,
                      width: 260,
                      height: 60,
                      layerIds: ["basemap-vector"],
                    })
                    .flatMap(({ object }) =>
                      object.properties.layerName === "place_labels" ?
                        [object.properties.name]
                      : [],
                    );
                }),
              TWENTY_SECONDS_OR_MORE,
            )
            .toEqual(["Welwyn Garden City"]);
        };
        await expectVisibleTown();
        await canvas.hover();
        for (const delta of [-100, 100, -60]) {
          const previousZoom = await canvas.evaluate(
            (canvasElement) =>
              (canvasElement as HTMLCanvasElement)._deckgl?.getViewports()[0]
                ?.zoom,
          );
          await page.mouse.wheel(0, delta);
          await expect
            .poll(() =>
              canvas.evaluate(
                (canvasElement) =>
                  (
                    canvasElement as HTMLCanvasElement
                  )._deckgl?.getViewports()[0]?.zoom,
              ),
            )
            .not.toBe(previousZoom);
          await expectVisibleTown();
          await expect(canvas).toHaveAttribute("data-map-moving", "false");
        }
      });
      await test.step("Edge labels slide only when their street has no readable label", async () => {
        /* Each buffered Quay fragment spans three quarters of the viewport. */
        for (const [edge, expectedPercentages] of [
          /* Only the edge fragments of both disconnected streets are visible. */
          [-0.51, [12, 12]],
          /* The station covers one fixed label, so only that street needs to slide. */
          [0.24, [12, 61]],
          /* Panning ten percent moves every readable fixed label by ten percent. */
          [0.45, [8, 8, 82]],
          [0.55, [18, 18, 92]],
        ] as const) {
          await canvas.evaluate((canvasElement, edge) => {
            const deck = (canvasElement as HTMLCanvasElement)._deckgl;
            const [viewport] = deck?.getViewports() ?? [];
            if (!deck || !viewport)
              throw new Error("Expected an initialized map");
            const zoom = 14 + Math.log2((4 * viewport.width) / 512);
            const longitude = ((8188 + (0.5 - edge) / 4) / 2 ** 14) * 360 - 180;
            const latitude =
              (Math.atan(Math.sinh(Math.PI * (1 - (2 * 5447.25) / 2 ** 14))) *
                180) /
              Math.PI;
            deck.setProps({
              initialViewState: {
                [viewport.id]: { longitude, latitude, zoom },
              },
            });
          }, edge);
          await expect
            .poll(
              () =>
                canvas.evaluate((canvasElement) => {
                  const deck = (canvasElement as HTMLCanvasElement)._deckgl;
                  const [viewport] = deck?.getViewports() ?? [];
                  if (!deck || !viewport) return [];
                  return deck
                    .pickObjects({
                      x: 0,
                      y: 0,
                      width: viewport.width,
                      height: viewport.height,
                      layerIds: ["basemap-vector"],
                    })
                    .flatMap(({ object }) => {
                      if (object.properties.name !== "Quay") return [];
                      const [x = 0] = viewport.project(
                        object.geometry.coordinates,
                      );
                      return [Math.round((x / viewport.width) * 100)];
                    })
                    .sort((a, b) => a - b);
                }),
              TWENTY_SECONDS_OR_MORE,
            )
            .toEqual(expectedPercentages);
        }
      });
      await test.step("Street names follow road sections and omit names that do not fit", async () => {
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl;
          const [view] = deck?.getViews() ?? [];
          if (!deck || !view) throw new Error("Expected an initialized map");
          const longitude = (8187.5 / 2 ** 14) * 360 - 180;
          const latitude =
            (Math.atan(Math.sinh(Math.PI * (1 - (2 * 5447.6) / 2 ** 14))) *
              180) /
            Math.PI;
          deck.setProps({
            initialViewState: { [view.id]: { longitude, latitude, zoom: 14 } },
          });
        });
        await expect
          .poll(
            () =>
              canvas.evaluate((canvasElement) => {
                const deck = (canvasElement as HTMLCanvasElement)._deckgl;
                const viewport = deck?.getViewports()[0];
                if (!deck || !viewport) return undefined;
                const labels = deck
                  .pickObjects({
                    x: 0,
                    y: 0,
                    width: viewport.width,
                    height: viewport.height,
                    layerIds: ["basemap-vector"],
                  })
                  .flatMap(({ object }) =>
                    object.properties.layerName === "street_labels" ?
                      [object.properties]
                    : [],
                  );
                const station = labels.find(
                  ({ name }) => name === "Station Road",
                );
                return {
                  hasStationRoad: !!station,
                  followsDiagonal:
                    station && Math.abs(station.labelAngle - 45) < 1,
                  hasReversedStreet: labels.some(
                    ({ name }) => name === "Reversed Street",
                  ),
                  upright: labels.every(
                    ({ labelAngle }) => Math.abs(labelAngle) <= 90,
                  ),
                  hasShortName: labels.some(
                    ({ name }) => name === "Too short to fit",
                  ),
                };
              }),
            TWENTY_SECONDS_OR_MORE,
          )
          .toEqual({
            hasStationRoad: true,
            followsDiagonal: true,
            hasReversedStreet: true,
            upright: true,
            hasShortName: false,
          });
      });
      await test.step("Labels avoid collisions across data layers and the basemap, and release space when hidden or removed", async () => {
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl;
          const viewport = deck?.getViewports()[0];
          const dataLayer = deck?.props.layers.find(
            (layer) =>
              layer && "clone" in layer && layer.id !== "basemap-vector",
          );
          if (!deck || !viewport || !dataLayer || !("clone" in dataLayer))
            throw new Error("Expected an initialized map and data layer");
          const coordinates = [
            (8187.5 / 2 ** 14) * 360 - 180,
            (Math.atan(Math.sinh(Math.PI * (1 - (2 * 5447.43) / 2 ** 14))) *
              180) /
              Math.PI,
          ];
          const [x = 0, y = 0] = viewport.project(coordinates);
          const createLabelLayer = (id: string, names: string[]) =>
            (dataLayer as GeoJsonLayer).clone({
              id,
              data: {
                type: "FeatureCollection",
                features: names.map((name, index) => ({
                  type: "Feature",
                  properties: { name },
                  geometry: {
                    type: "Point",
                    coordinates:
                      index ? viewport.unproject([x, y + 70]) : coordinates,
                  },
                })),
              },
              pointType: "circle+text",
              getText: (feature) => feature.properties.name,
              getTextSize: 12,
              getTextPixelOffset: [0, 0],
              getTextAlignmentBaseline: "center",
              getPointRadius: 4,
            });
          deck.setProps({
            layers: [
              ...deck.props.layers,
              createLabelLayer("shared-label-first", ["First data layer"]),
              createLabelLayer("shared-label-second", [
                "Second data layer",
                "Separate label",
              ]),
            ],
          });
        });
        const expectSharedLabels = async (
          first: string[],
          second: string[],
          basemap: boolean,
        ) => {
          await expect
            .poll(
              () =>
                canvas.evaluate((canvasElement) => {
                  const deck = (canvasElement as HTMLCanvasElement)._deckgl;
                  const viewport = deck?.getViewports()[0];
                  if (!deck || !viewport) return undefined;
                  const getNames = (layerId: string) =>
                    deck
                      .pickObjects({
                        x: 0,
                        y: 0,
                        width: viewport.width,
                        height: viewport.height,
                        layerIds: [layerId],
                      })
                      .map(({ object }) => object.properties.name)
                      .sort();
                  const [x = 0, y = 0] = viewport.project([
                    (8187.5 / 2 ** 14) * 360 - 180,
                    (Math.atan(
                      Math.sinh(Math.PI * (1 - (2 * 5447.43) / 2 ** 14)),
                    ) *
                      180) /
                      Math.PI,
                  ]);
                  return {
                    first: getNames("shared-label-first-points-text"),
                    second: getNames("shared-label-second-points-text"),
                    basemap: deck
                      .pickObjects({
                        x: x - 90,
                        y: y - 20,
                        width: 180,
                        height: 40,
                        layerIds: ["basemap-vector"],
                      })
                      .some(
                        ({ object }) =>
                          object.properties?.name === "Milton Keynes",
                      ),
                  };
                }),
              TWENTY_SECONDS_OR_MORE,
            )
            .toEqual({ first, second, basemap });
        };
        await expectSharedLabels(
          ["First data layer"],
          ["Separate label"],
          false,
        );
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl!;
          deck.setProps({
            layers: deck.props.layers.map((layer) =>
              layer && "clone" in layer && layer.id === "shared-label-first" ?
                layer.clone({ visible: false })
              : layer,
            ),
          });
        });
        await expectSharedLabels(
          [],
          ["Second data layer", "Separate label"],
          false,
        );
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl!;
          deck.setProps({
            layers: deck.props.layers.filter(
              (layer) =>
                !layer ||
                !("id" in layer) ||
                !layer.id.startsWith("shared-label-"),
            ),
          });
        });
        await expectSharedLabels([], [], true);
      });
      await test.step("GeoJSON label collisions preserve markers, picking and wrapped text while zooming", async () => {
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl;
          const viewport = deck?.getViewports()[0];
          if (!deck || !viewport)
            throw new Error("Expected an initialized map");
          const dataLayer = deck.props.layers.find(
            (layer) =>
              layer && "clone" in layer && layer.id !== "basemap-vector",
          );
          if (!dataLayer || !("clone" in dataLayer))
            throw new Error("Expected a GeoJSON data layer");
          const centerX = viewport.width / 2;
          const centerY = viewport.height / 2;
          const features = [
            { name: "First label", x: centerX - 20, y: centerY },
            { name: "Overlapping label", x: centerX + 20, y: centerY },
            {
              name: "A long label that wraps onto several lines",
              x: centerX - 20,
              y: centerY + 80,
            },
            { name: "Under wrapped text", x: centerX - 20, y: centerY + 105 },
          ].map(({ name, x, y }) => ({
            type: "Feature" as const,
            geometry: {
              type: "Point" as const,
              coordinates: viewport.unproject([x, y]),
            },
            properties: { name },
          }));
          deck.setProps({
            layers: [
              (dataLayer as GeoJsonLayer).clone({
                id: "geojson-label-fixture",
                data: { type: "FeatureCollection", features },
                pointType: "circle+text",
                getText: (feature) => feature.properties.name,
                getTextSize: 12,
                getPointRadius: 4,
                getFillColor: [200, 50, 50],
                getLineColor: [200, 50, 50],
              }),
            ],
          });
        });
        const expectLabelsAndMarkers = async () => {
          await expect
            .poll(
              () =>
                canvas.evaluate((canvasElement) => {
                  const deck = (canvasElement as HTMLCanvasElement)._deckgl;
                  const viewport = deck?.getViewports()[0];
                  if (!deck || !viewport) return undefined;
                  const getNames = (pointType: "text" | "circle") =>
                    deck
                      .pickObjects({
                        x: 0,
                        y: 0,
                        width: viewport.width,
                        height: viewport.height,
                        layerIds: [`geojson-label-fixture-points-${pointType}`],
                      })
                      .map(({ object }) => object.properties.name)
                      .sort();
                  return {
                    labels: getNames("text"),
                    markers: getNames("circle"),
                  };
                }),
              TWENTY_SECONDS_OR_MORE,
            )
            .toEqual({
              labels: [
                "A long label that wraps onto several lines",
                "First label",
              ],
              markers: [
                "A long label that wraps onto several lines",
                "First label",
                "Overlapping label",
                "Under wrapped text",
              ],
            });
        };
        await expectLabelsAndMarkers();
        await canvas.hover();
        const previousZoom = await canvas.evaluate(
          (canvasElement) =>
            (canvasElement as HTMLCanvasElement)._deckgl?.getViewports()[0]
              ?.zoom,
        );
        await page.mouse.wheel(0, -60);
        await expect
          .poll(() =>
            canvas.evaluate(
              (canvasElement) =>
                (canvasElement as HTMLCanvasElement)._deckgl?.getViewports()[0]
                  ?.zoom,
            ),
          )
          .not.toBe(previousZoom);
        await expectLabelsAndMarkers();
        await expect(canvas).toHaveAttribute("data-map-moving", "false");
        await canvas.evaluate((canvasElement) => {
          const deck = (canvasElement as HTMLCanvasElement)._deckgl;
          const [view] = deck?.getViews() ?? [];
          const viewport = deck?.getViewports()[0];
          if (!deck || !view || !viewport)
            throw new Error("Expected an initialized map");
          const [longitude = 0, latitude = 0] = viewport.unproject([
            viewport.width / 2,
            viewport.height / 2,
          ]);
          deck.setProps({
            initialViewState: { [view.id]: { longitude, latitude, zoom: 16 } },
          });
        });
        await expect
          .poll(
            () =>
              canvas.evaluate((canvasElement) => {
                const deck = (canvasElement as HTMLCanvasElement)._deckgl;
                const viewport = deck?.getViewports()[0];
                if (!deck || !viewport) return [];
                return deck
                  .pickObjects({
                    x: 0,
                    y: 0,
                    width: viewport.width,
                    height: viewport.height,
                    layerIds: ["geojson-label-fixture-points-text"],
                  })
                  .map(({ object }) => object.properties.name)
                  .filter(
                    (name) =>
                      name === "First label" || name === "Overlapping label",
                  )
                  .sort();
              }),
            TWENTY_SECONDS_OR_MORE,
          )
          .toEqual(["First label", "Overlapping label"]);
      });
      await db.windows!.update(
        { id: mapWindow.id },
        { options: mapWindow.options },
      );
      await page.unroute("https://vector.openstreetmap.org/shortbread_v1/**");
    });
    await page.waitForTimeout(3e3);
    await page.getByTestId("dashboard.window.detachChart").click();
    await page.waitForTimeout(1e3);
    await usersTable.getByTestId("AddChartMenu.Timechart").click();
    await page
      .getByTestId("AddChartMenu.Timechart")
      .getByRole("option")
      .getByText("orders (created_at)", { exact: true })
      .click();
    await page.waitForTimeout(3e3);
    await page.getByTestId("dashboard.window.detachChart").click();

    /** Set count all to ensure the W_TimeChart.ActiveRow below works */
    /*
    await page.getByTestId("TimeChartLayerOptions.aggFunc").click();
    await page.getByTestId("TimeChartLayerOptions.aggFunc.select").click();
    await page.getByTestId("TimeChartLayerOptions.aggFunc.select").locator(`[data-key="$countAll"]`).click();
    await page.getByTestId("Popup.close").click();
    */

    await page.waitForTimeout(5e3);
    /** Mouse move is needed to show tooltip and to trigger re-render so that _renderedData.x,y are defined */
    await page.mouse.move(700, 111);
    await page.mouse.move(700, 150);
    await page.mouse.click(700, 150);
    await page
      .getByTestId("W_TimeChart.ActiveRow")
      .waitFor({ state: "visible", timeout: 5e3 });
    /** Test W_TimeChart activeRow crossfilter */
    const {
      data = [],
      x = -99,
      y = -99,
    } = await page.evaluate(() => {
      try {
        const timeChartRef = document.querySelector(".W_TimeChart")!;
        const bbox = timeChartRef.getBoundingClientRect();
        const data = (timeChartRef as any)._renderedData as {
          x: number;
          y: number;
          value: number;
        }[];
        return { data, x: bbox.x, y: bbox.y };
      } catch (err: any) {
        document.body.innerText = err.toString() + JSON.stringify(err);
        return {};
      }
    });
    const [firstPoint, secondPoint] = data;
    if (
      typeof firstPoint?.x !== "number" ||
      typeof secondPoint?.x !== "number"
    ) {
      console.error("firstPoint or secondPoint missing:", {
        firstPoint,
        secondPoint,
      });
    } else {
      await page.mouse.click(firstPoint.x + x, firstPoint.y + y);
      await page.waitForTimeout(1e3);
      await page.mouse.click(
        firstPoint.x + x,
        firstPoint.y + y,
      ); /* to close it */
      await page.waitForTimeout(1e3);
      await page.mouse.click(secondPoint.x + x, secondPoint.y + y);
      await page.waitForTimeout(1e3);
    }

    /* Close active row */
    await page.waitForTimeout(2e3);
    const brush = await page.getByTestId("W_TimeChart.ActiveRow");
    if (await brush.isVisible()) {
      await brush.locator("button").click();
    }

    /**
     * Ensure card view works
     */
    await usersTable.getByTestId("dashboard.window.menu").click();
    await page.waitForTimeout(1e3);
    await page.getByText("Display options").click();
    await page
      .getByTestId("table.options.displayMode")
      .locator(getDataKey("card"))
      .click();
    await page.getByTestId("table.options.cardView.groupBy").click();
    await page
      .getByTestId("SearchList.List")
      .locator(`[data-key="type"]`)
      .click();
    await page.getByTestId("table.options.cardView.orderBy").click();
    await page
      .getByTestId("SearchList.List")
      .locator(`[data-key="position"]`)
      .click();
    await page.waitForTimeout(1e3);
    await page.keyboard.press("Escape");
    await usersTable.getByTestId("dashboard.window.fullscreen").click();
    await page.waitForTimeout(3e3);
    await expect(page.getByText("First Name").first()).toBeVisible();

    /** Test groupBy */
    const swapFirstTwoRows = async () => {
      const groups = page.getByTestId("CardView.group");
      await expect(groups).toHaveCount(2);
      const [firstGroup, secondGroup] = await groups.all();
      if (!firstGroup || !secondGroup) {
        throw new Error("Expected two card groups");
      }
      await page.waitForTimeout(2e3);
      const firstGroupFirstRow = await firstGroup
        .getByTestId("CardView.row")
        .first();
      const secondGroupFirstRow = await secondGroup
        .getByTestId("CardView.row")
        .first();
      const draggedText = await firstGroupFirstRow.getByTitle("id").innerText();
      const firstDragHandle = await firstGroupFirstRow.getByTestId(
        "CardView.DragHeader",
      );
      const secondDragHandle = await secondGroupFirstRow.getByTestId(
        "CardView.DragHeader",
      );

      const box1 = await firstDragHandle.boundingBox();
      const box2 = await secondDragHandle.boundingBox();
      if (!box1 || !box2) {
        throw "box1 or box2 missing";
      }
      await page.mouse.move(box1.x + box1.width / 2, box1.y + box1.height / 2, {
        steps: 22,
      });
      await firstDragHandle.hover();
      await page.waitForTimeout(1e3);
      await page.mouse.down({ button: "left" });
      await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2, {
        steps: 111,
      });
      await page.mouse.up({ button: "left" });
      await page.waitForTimeout(5e3);

      const targetRowId = secondGroup
        .getByTestId("CardView.row")
        .first()
        .getByTitle("id");
      return { draggedText, targetRowId };
    };

    await swapFirstTwoRows();
    await page.waitForTimeout(1e3);
    const { draggedText, targetRowId } = await swapFirstTwoRows();
    await page.waitForTimeout(1e3);
    await expect(targetRowId).toHaveText(draggedText, { useInnerText: true });
    await page.waitForTimeout(2e3);
  } finally {
    await deployment.dispose();
  }
});
