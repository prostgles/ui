import { getCommandElemSelector, getDataKey } from "Testing";
import type { SchemaConfig } from "@prostgles/app";
import type { OnBeforeScreenshot } from "./SVG_SCREENSHOT_DETAILS";
import { closeWorkspaceWindows, runDbsSql } from "utils/utils";
import { removeOtherElements } from "./utils/removeOtherElements";

export const schemaDiagramSvgif: OnBeforeScreenshot = async (
  page,
  { openMenuIfClosed, openConnection },
  { addScene, addSceneAnimation },
) => {
  await openConnection("food_delivery");
  await closeWorkspaceWindows(page);
  await openMenuIfClosed();
  await page.waitForTimeout(500);
  await runDbsSql(
    page,
    `UPDATE schema_diagrams
     SET transform = \${transform}
     FROM database_configs
     WHERE database_id = database_configs.id AND db_name = 'food_delivery'`,
    {
      transform: {
        scale: 0.541,
        translate: { x: 693, y: 665 },
      },
    } satisfies SchemaConfig["schemaDiagram"],
  );

  await page.getByTestId("SchemaGraph").click();
  await page.waitForTimeout(2500);
  await removeOtherElements(page, getCommandElemSelector("SchemaGraph"));
  await addScene({
    animations: [{ type: "wait", duration: 2000 }],
  });

  await page
    .getByTestId("SchemaGraph")
    .locator("canvas")
    .waitFor({ state: "visible" });

  for (const point of [
    [300, 450],
    [150, 450],
  ] satisfies [number, number][]) {
    await page.mouse.move(...point, { steps: 10 });
    await page.waitForTimeout(400);
    await addScene({
      animations: [
        {
          type: "moveCursor",
          xy: point,
          duration: 300,
          delay: -100,
        },
        { type: "wait", duration: 1000 },
      ],
    });
  }

  await addScene({
    animations: [
      { type: "moveCursor", xy: [250, 460], duration: 200, delay: -100 },
    ],
  });

  await page.reload();
  await openMenuIfClosed();
  await page.getByTestId("SchemaGraph").click();
  await page.waitForTimeout(1500);
  await addSceneAnimation(
    getCommandElemSelector("SchemaGraph.TopControls.linkColorMode"),
  );
  await addSceneAnimation(
    getCommandElemSelector("SchemaGraph.TopControls.linkColorMode") +
      " " +
      getDataKey("on-delete"),
  );
  await addScene({
    animations: [{ type: "wait", duration: 4000 }],
  });
};
