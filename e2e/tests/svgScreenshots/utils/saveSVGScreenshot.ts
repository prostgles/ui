import * as fs from "fs";
import * as path from "path";
import { type PageWIds } from "../../utils/utils";
import {
  SVG_SCREENSHOT_DIR,
  SVGIF_SCENES_DIR,
  type SVGifScene,
} from "./constants";

export const saveSVGScreenshot = async (
  page: PageWIds,
  fileName: string,
  svgifScene: SVGifScene | undefined,
) => {
  const start = Date.now();
  const svgStrings = await page.evaluate(
    (animations) => window.toSVG(document.body, undefined, animations),
    svgifScene?.animations,
  );
  if (!svgStrings?.light || !svgStrings.dark) {
    throw new Error("SVG missing");
  }
  const { light, dark } = svgStrings;
  const dir = svgifScene ? SVGIF_SCENES_DIR : SVG_SCREENSHOT_DIR;
  fs.mkdirSync(dir, { recursive: true });
  /**
   * Fallback to png screenshot for ios
   */
  await page.screenshot({
    path: path.join(dir, fileName + ".png"),
    fullPage: true,
  });

  // await page.waitForTimeout(1000);

  // /** Switch theme  */
  // await page.evaluate(() => {
  //   //@ts-ignore
  //   window.setTheme("dark");
  // });
  // await page.waitForTimeout(1000);
  // await page.screenshot({
  //   path: path.join(dir, fileName + ".dark.png"),
  //   fullPage: true,
  // });
  // await page.evaluate(() => {
  //   //@ts-ignore
  //   window.setTheme(undefined);
  // });
  // await page.waitForTimeout(500);

  const filePath = path.join(dir, fileName + ".svg");
  const filePathDark = path.join(dir, fileName + ".dark.svg");

  fs.writeFileSync(filePath, light, {
    encoding: "utf8",
  });
  fs.writeFileSync(filePathDark, dark, {
    encoding: "utf8",
  });
  console.log(
    `Saved SVG screenshot (${(Date.now() - start).toLocaleString()}ms): ${fileName}.svg`,
  );
  await page.waitForTimeout(100);
  return svgStrings;
};
