import type { Browser, Locator } from "@playwright/test";
import {
  createTestDeployment,
  type TestDeployment,
} from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { expect } from "../utils/fixtures";
import { getDashboardUtils, type PageWIds } from "../utils/utils";
import {
  createDecisionNotice,
  drainage,
  ecology,
  trackedConditions,
  type Project,
} from "./planning/createDecisionNotice";
import {
  beforeConstruction,
  outstanding,
  planningConfig,
} from "./planning/planningConfig";
import { getSceneUtils, labelTarget } from "./utils/getSceneUtils";
import { saveSVGifs } from "./utils/saveSVGifs";

export const planningBlockersFileName = "planning_blockers";

export const planningBlockersSvgif = async (
  browser: Browser,
  configPath: string,
) => {
  const deployment = await createTestDeployment({
    configId: planningConfig.id,
    configPath: createConfigTestProject(planningConfig, configPath),
  });
  try {
    const page = await browser.newPage({
      baseURL: deployment.endpoint,
      storageState: deployment.storageStateAs("admin"),
      viewport: { width: 1040, height: 710 },
    });
    const { annotationId, conditionPage } = await seedPortfolio(
      page,
      deployment,
    );
    await page.goto(deployment.dashboardUrl);
    const fileName = planningBlockersFileName;
    const { addSceneAnimation, addScene, svgifScenes } = getSceneUtils(
      page,
      fileName,
      [],
    );

    const click = async (button: Locator, label: string) => {
      await addSceneAnimation(await labelTarget(button, label), {
        duration: { waitBeforeClick: 1500 },
      });
    };
    const project = page.getByRole("row").filter({ hasText: featuredProject });
    const blockers = project.getByTestId("LinkedColumn.OpenRecords");
    await expect(blockers).toHaveText("1", { timeout: 15000 });
    await getDashboardUtils(page).openMenuIfClosed(true);
    await expect(page.getByTestId("DashboardMenu.togglePinned")).toBeHidden();
    await expect(project.getByText(featuredProject)).toBeInViewport({
      ratio: 1,
    });
    const blockersLabel = "Start blockers";
    await click(blockers, blockersLabel);
    const popup = page.getByTestId("Popup.content").last();
    await expect(popup).toContainText(drainage.title);
    await expect(popup).not.toContainText(ecology.title);
    await click(popup.getByTitle(drainage.text), "Source excerpt");
    const viewer = page.getByTestId("PdfViewer.toolbar");
    await expect(viewer.getByTestId("Pagination.page")).toHaveValue(
      String(conditionPage),
    );
    const highlight = page
      .getByTestId("PdfViewer.highlight")
      .and(page.locator(`[data-annotation-id="${annotationId}"]`));
    await expect(highlight).toHaveCSS("opacity", "1");
    await expect(highlight).toBeInViewport();
    const pdfScene = await addScene({
      animations: [
        {
          type: "fadeIn",
          duration: 600,
          elementSelector: await labelTarget(highlight, "Drainage clause"),
        },
        { type: "wait", duration: 3800 },
      ],
    });
    /* The fullscreen PDF covers both the table and the condition popup. */
    for (const svg of [pdfScene.light, pdfScene.dark]) {
      expect(svg).not.toContain(blockersLabel);
      expect(svg).not.toContain(drainageOwner);
      expect(svg).toContain(drainage.title);
    }
    await saveSVGifs(page, [{ fileName, scenes: svgifScenes }], []);
    await page.close();
  } finally {
    await deployment.dispose();
  }
};

const featuredProject = "Meadow Solar";
export const drainageOwner = "Alex Patel";
export const getPlanningProjects = () => {
  const projects = [
    {
      reference: "RE/27/0011",
      name: featuredProject,
      location: "Westmere",
      capacity: 84,
      target_start: "2027-04-12",
      blocked: true,
    },
    {
      reference: "RE/27/0012",
      name: "Brook Battery",
      location: "Ashford Vale",
      capacity: 52,
      target_start: "2027-04-28",
      blocked: false,
    },
    {
      reference: "RE/27/0013",
      name: "Cedar Ridge Solar",
      location: "Northbeck",
      capacity: 120,
      target_start: "2027-05-08",
      blocked: false,
    },
    {
      reference: "RE/27/0014",
      name: "Fenwick Storage",
      location: "East Fen",
      capacity: 65,
      target_start: "2027-05-21",
      blocked: true,
    },
    {
      reference: "RE/27/0015",
      name: "Orchard Solar",
      location: "Barton Hill",
      capacity: 32,
      target_start: "2027-06-09",
      blocked: false,
    },
    {
      reference: "RE/27/0016",
      name: "Mill Lane Battery",
      location: "Lower Heath",
      capacity: 100,
      target_start: "2027-07-15",
      blocked: true,
    },
    {
      reference: "RE/27/0017",
      name: "Hawthorn Solar",
      location: "Southmere",
      capacity: 75,
      target_start: "2027-08-02",
      blocked: false,
    },
    {
      reference: "RE/27/0018",
      name: "Willow Bank Solar",
      location: "High Vale",
      capacity: 45,
      target_start: "2027-09-18",
      blocked: false,
    },
  ] satisfies (Project & { blocked: boolean })[];
  return projects.map(({ blocked, ...project }) => ({
    project,
    drainageCondition: {
      project: project.name,
      title: drainage.title,
      timing: beforeConstruction,
      status: blocked ? outstanding : "Approved",
      owner: drainageOwner,
    },
  }));
};

const seedPortfolio = async (page: PageWIds, deployment: TestDeployment) => {
  const { db } = await deployment.connectProjectAs("admin");
  let source: { annotationId: number; conditionPage: number } | undefined;
  for (const { project, drainageCondition } of getPlanningProjects()) {
    await db.projects!.insert!(project);
    const { file, conditionPage } = await createDecisionNotice(page, project);
    const savedFile = await db.files!.insert!(file, { returning: { id: 1 } });
    for (const condition of trackedConditions) {
      const annotation = await db.file_annotations!.insert!(
        {
          file_id: savedFile.id,
          color: "#e7a10c",
          page: conditionPage,
          start_text: condition.text,
          end_text: condition.text,
        },
        { returning: { id: 1 } },
      );
      if (project.name === featuredProject && condition === drainage) {
        source = { annotationId: annotation.id, conditionPage };
      }
      await db.conditions!.insert!({
        source_annotation_id: annotation.id,
        ...(condition === drainage ? drainageCondition : (
          {
            project: project.name,
            title: condition.title,
            timing: "During operation",
            status: outstanding,
            owner: "Sam Reed",
          }
        )),
      });
    }
  }
  if (!source) {
    throw new Error("Missing drainage annotation for " + featuredProject);
  }
  return source;
};
