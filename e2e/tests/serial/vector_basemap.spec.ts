import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { WindowData } from "@common/ColumnConfig/WindowData";
import { MVT_COLORS } from "../../../client/src/dashboard/Map/MVTRendering/MVTLayerProps";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { TWENTY_SECONDS_OR_MORE } from "../utils/utils";
import { expect, test } from "../utils/fixtures";

const isGitHubActions = process.env.GITHUB_ACTIONS === "true";
const maxBuildingDrawMs = isGitHubActions ? 10_000 : 5_000;

test.use({ viewport: { width: 800, height: 800 } });

if (process.platform === "linux" && isGitHubActions) {
  /* Use Ubuntu's Mesa EGL renderer for the timed WebGL draw. */
  test.use({
    launchOptions: { args: ["--use-angle=gl-egl", "--ignore-gpu-blocklist"] },
  });
}

test("OpenStreetMap vector tiles render central Prague after zooming in", async ({
  page,
  browserName,
}) => {
  const configId = "prague-vector-basemap";
  const tileSource = "https://vector.openstreetmap.org/shortbread_v1";
  const deployment = await createTestDeployment({
    configId,
    configPath: createConfigTestProject({ id: configId, tableConfig: {} }),
    logPath: test.info().outputPath("prague-map-server.log"),
    seed: async ({ stateDatabase }) => {
      const mapOptions = {
        longitude: 14.4287,
        latitude: 50.083,
        zoom: 13.35,
        extentBehavior: "freeRoam",
        tileURLs: [`${tileSource}/{z}/{x}/{y}.mvt`],
        basemapOpacity: 1,
      } satisfies WindowData<"map">["options"];
      await stateDatabase.query(
        `
        WITH workspace AS (
          INSERT INTO workspaces (name, user_id, connection_id, last_updated)
          SELECT 'Prague', users.id, connections.id, 1 FROM users, connections
          WHERE users.username = 'admin' AND connections.name = $1
          RETURNING id, user_id
        )
        INSERT INTO windows (workspace_id, user_id, type, name, last_updated, options)
        SELECT id, user_id, 'map', 'Old Town', 1, $2 FROM workspace
      `,
        [configId, mapOptions],
      );
    },
  });
  try {
    /* Recorded Prague tiles © OpenStreetMap contributors, ODbL
     * (https://www.openstreetmap.org/copyright). */
    await page.route(`${tileSource}/**`, (route) => {
      const { pathname } = new URL(route.request().url());
      return route.fulfill({
        body: gunzipSync(
          readFileSync(join(__dirname, "../fixtures", pathname + ".gz")),
        ),
        contentType: "application/vnd.mapbox-vector-tile",
      });
    });
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(deployment.dashboardUrl);
    const canvasSelector = '[data-view-type="map"] canvas';
    const rendered = await page.waitForFunction(
      observePragueMap,
      { canvasSelector, buildingColor: MVT_COLORS.get("buildings")! },
      TWENTY_SECONDS_OR_MORE,
    );
    await expect
      .poll(
        () => rendered.evaluate((state) => state?.overview),
        TWENTY_SECONDS_OR_MORE,
      )
      .toBe(true);
    if (browserName === "chromium") {
      const session = await page.context().newCDPSession(page);
      await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    }
    await page.locator(canvasSelector).hover();
    await test.step("Draw street-level buildings after wheel input", async () => {
      await page.mouse.wheel(0, -800);
      const elapsed = () =>
        rendered.evaluate((state) => state?.buildingsAfterWheelMs);
      await expect.poll(elapsed, TWENTY_SECONDS_OR_MORE).toBeDefined();
      expect(await elapsed()).toBeLessThanOrEqual(maxBuildingDrawMs);
    });
  } finally {
    await deployment.dispose();
  }
});

/* Read the center of a completed frame while the WebGL drawing buffer is valid. */
const observePragueMap = ({
  canvasSelector,
  buildingColor,
}: {
  canvasSelector: string;
  buildingColor: number[];
}) => {
  const canvas = document.querySelector<HTMLCanvasElement>(canvasSelector);
  const deck = canvas?._deckgl;
  if (!canvas || !deck) return;
  const state: {
    overview: boolean;
    buildingsAfterWheelMs: number | undefined;
  } = {
    overview: false,
    buildingsAfterWheelMs: undefined,
  };
  let wheelTime: number | undefined;
  canvas.addEventListener(
    "wheel",
    (event) => {
      wheelTime = event.timeStamp;
    },
    { once: true, passive: true, capture: true },
  );
  const sampleSize = 32;
  const pixels = new Uint8Array(sampleSize * sampleSize * 4);
  const colors = new Uint32Array(pixels.buffer);
  const [buildingPixel] = new Uint32Array(
    new Uint8Array([...buildingColor, 255]).buffer,
  );
  deck.setProps({
    onAfterRender: ({ gl }) => {
      if (state.buildingsAfterWheelMs !== undefined) return;
      const [viewport] = deck.getViewports();
      if (!viewport) return;
      const zoom = Math.round(viewport.zoom);
      if (
        wheelTime === undefined ? state.overview || zoom !== 13 : zoom !== 14
      ) {
        return;
      }
      gl.readPixels(
        Math.floor((canvas.width - sampleSize) / 2),
        Math.floor((canvas.height - sampleSize) / 2),
        sampleSize,
        sampleSize,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        pixels,
      );
      const hasBuildings = colors.includes(buildingPixel!);
      if (wheelTime === undefined) {
        state.overview =
          !hasBuildings && colors.some((color) => color !== colors[0]);
      } else if (hasBuildings) {
        state.buildingsAfterWheelMs = performance.now() - wheelTime;
      }
    },
  });
  deck.redraw("Sample initial Prague frame");
  return state;
};
