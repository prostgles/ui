import type { Browser, Locator } from "@playwright/test";
import type { SchemaConfig } from "@prostgles/app";
import { getCommandElemSelector } from "Testing";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { expect } from "../utils/fixtures";
import { getDashboardUtils } from "../utils/utils";
import { drainage } from "./planning/createDecisionNotice";
import {
  beforeConstruction,
  outstanding,
  planningConfig,
} from "./planning/planningConfig";
import { drainageOwner, getPlanningProjects } from "./planningBlockers.svgif";
import { getSceneUtils, labelTarget } from "./utils/getSceneUtils";
import { saveSVGifs } from "./utils/saveSVGifs";

export const dataAlertsFileName = "data_alerts";

export const dataAlertsSvgif = async (browser: Browser, configPath: string) => {
  const deployment = await createTestDeployment({
    configId: config.id,
    configPath: createConfigTestProject(config, configPath),
    users: [{ key: "admin", type: "admin", username: drainageOwner }],
  });
  try {
    const page = await browser.newPage({
      baseURL: deployment.endpoint,
      storageState: deployment.storageStateAs("admin"),
      viewport: { width: 1040, height: 710 },
    });
    const { db } = await deployment.connectProjectAs("admin");
    const portfolio = getPlanningProjects();
    const conditions = portfolio.map(
      ({ drainageCondition }) => drainageCondition,
    );
    await db.projects!.insertMany!(portfolio.map(({ project }) => project));
    await db.conditions!.insertMany!(conditions);

    const fileName = dataAlertsFileName;
    const { addSceneAnimation, addScene, svgifScenes } = getSceneUtils(
      page,
      fileName,
      [],
    );
    const bell = page.getByRole("button", { name: "Alerts", exact: true });
    const panel = page.getByTestId("Alerts");
    const preview = { name: "Preview", exact: true };
    await page.goto(deployment.dashboardUrl);
    await getDashboardUtils(page).openMenuIfClosed(true);
    await bell.click();
    await panel.getByRole("button", { name: "Rules", exact: true }).click();
    await expect(panel).toContainText(beforeConstruction);
    await addSceneAnimation(
      await labelTarget(panel.getByRole("button", preview), "Preview rule"),
      { duration: { waitBeforeClick: 2500 } },
    );
    const popup = page.getByTestId("ActionPopup");
    await addSceneAnimation(
      await labelTarget(popup.getByRole("button", preview), "Run preview"),
      { duration: "fast" },
    );
    const blockedSites = conditions
      .filter(({ status }) => status === outstanding)
      .map(({ project }) => project)
      .sort();
    const expectAlert = async (container: Locator) => {
      await expect(container).toContainText(alertTitle(blockedSites.length));
      await expect(container).toContainText(blockedSites.join(separator));
    };
    await expectAlert(popup.getByLabel("Action result"));
    await addScene();

    /* Start the scheduled delivery once the recipient is watching the dashboard. */
    await page.reload();
    await getDashboardUtils(page).openMenuIfClosed(true);
    await expect(page.getByTestId("LinkedColumn.OpenRecords")).toHaveCount(
      portfolio.length,
    );
    await db.alerts!.update!(
      { config_key: ruleKey },
      {
        schedule: {
          ...config.alerts.rules[ruleKey].schedule,
          cron: "* * * * * *",
        },
      },
    );
    await expect(bell).toHaveText("1", { timeout: 15000 });
    const banner = page.getByRole("status", { name: "New alert" });
    await expectAlert(banner);
    await expect(banner).toHaveCSS("transform", "none");
    const viewRecords = banner.getByRole("button", { name: "View records" });
    await addScene({
      animations: [
        {
          type: "growIn",
          startScale: 0.96,
          duration: 350,
          elementSelector: await labelTarget(banner, "New alert"),
        },
        { type: "wait", duration: 3000 },
        {
          type: "click",
          duration: 1000,
          elementSelector: await labelTarget(viewRecords, "View records"),
        },
      ],
    });
    await viewRecords.click();
    await expect(banner).toBeHidden();
    const records = page.getByRole("dialog");
    const recordsHeader = records.getByTestId("Popup.header");
    await expect(
      recordsHeader.getByTestId("SmartCardList.toggleFilterBar"),
    ).toBeVisible();
    await expect(records.locator(".SmartCard")).toHaveCount(
      blockedSites.length,
    );
    for (const project of blockedSites) {
      await expect(records).toContainText(project);
    }
    await addSceneAnimation(
      await labelTarget(
        recordsHeader.getByTestId("Popup.close"),
        "Close records",
      ),
      { duration: { waitBeforeClick: 3000 } },
    );
    await addSceneAnimation(await labelTarget(bell, "Open inbox"), {
      duration: "fast",
    });
    await expectAlert(panel);
    await expect(
      panel.getByRole("button", { name: "View records" }),
    ).toBeVisible();
    await expect(panel).toHaveCSS("opacity", "1");
    await addScene({
      animations: [
        {
          type: "fadeIn",
          duration: 350,
          elementSelector: getCommandElemSelector("Alerts"),
        },
        { type: "wait", duration: 4000 },
      ],
    });
    await saveSVGifs(page, [{ fileName, scenes: svgifScenes }], []);
    await page.close();
  } finally {
    await deployment.dispose();
  }
};

const alertTitle = (count: number | string) =>
  `Drainage approval needed at ${count} sites`;
const separator = " • ";
const channel = "In app";
const ruleKey = "construction";
const projectColumn =
  "project" satisfies keyof typeof planningConfig.tableConfig.conditions.columns;
const config = {
  ...planningConfig,
  connection: {
    table_options: {
      ...planningConfig.connection.table_options,
      conditions: {
        ...planningConfig.connection.table_options.conditions,
        card: {
          headerColumn: projectColumn,
          subHeaderColumns: ["status"],
          summaryFields: ["title", "timing"],
        },
      },
    },
  },
  alerts: {
    channels: { [channel]: { type: "inApp" } },
    rules: {
      [ruleKey]: {
        name: "Construction blockers",
        enabled: true,
        schedule: { cron: "0 9 * * 1-5", timezone: "Europe/London" },
        userFilter: { username: drainageOwner },
        channels: [channel],
        query: {
          table: "conditions",
          filter: {
            $and: [
              { fieldName: "timing", type: "=", value: beforeConstruction },
              { fieldName: "status", type: "=", value: outstanding },
              { fieldName: "title", type: "=", value: drainage.title },
            ],
          },
          select: [projectColumn],
          orderBy: { [projectColumn]: 1 },
        },
        deduplicate: { key: [projectColumn], for: "24h" },
        template: {
          title: alertTitle("{{rows.length}}"),
          body: "{{data.sites}}",
          data: { sites: { text: `{{${projectColumn}}}`, separator } },
        },
      },
    },
  },
} satisfies SchemaConfig;
