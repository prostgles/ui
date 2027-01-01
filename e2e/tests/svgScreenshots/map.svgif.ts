import { TIMECHART_COLORS } from "@common/ColumnConfig/COLOR_PALETTE";
import type { OSM_TILE_URLS } from "@common/ColumnConfig/mapConstants";
import { getDataKey, getCommandElemSelector } from "Testing";
import { demoRestaurantName } from "utils/constants";
import {
  closeWorkspaceWindows,
  deleteAllWorkspaces,
  getSearchListItem,
  openConnection,
  TWENTY_SECONDS_OR_MORE,
  type PageWIds,
} from "utils/utils";
import type { MVTLayer } from "../../../client/node_modules/deck.gl";
import type { OnBeforeScreenshot } from "./SVG_SCREENSHOT_DETAILS";

export const mapSvgif: OnBeforeScreenshot = async (
  page,
  { toggleMenuPinned },
  { addScene, addSceneAnimation },
) => {
  await openConnection(page, "food_delivery");
  await deleteAllWorkspaces(page);
  await closeWorkspaceWindows(page);
  await toggleMenuPinned(false);

  /* Filter the restaurant before recording so the join only shows its customers. */
  await page.keyboard.press("Control+Shift+KeyF");
  await page.getByTestId("SearchAll").fill(demoRestaurantName);
  await page
    .locator(
      getCommandElemSelector("SearchAll.OpenTable") + getDataKey("restaurants"),
    )
    .click(TWENTY_SECONDS_OR_MORE);
  const mapMenu = page.getByTestId("AddChartMenu.Map");
  await mapMenu.click();
  await mapMenu.locator(getDataKey("v_restaurants.geog")).click();

  await page.getByTestId("dashboard.window.chartMenu").click();
  await page.locator(getDataKey("Basemap")).click();
  await page
    .getByTestId("MapBasemapOptions")
    .locator(getDataKey("vector" satisfies keyof typeof OSM_TILE_URLS))
    .click();
  await page.locator(getDataKey("Layers")).click();
  const opacity = page.getByTestId("MapOpacityMenu").getByRole("slider");
  await opacity.first().press("End");
  await opacity.last().press("End");
  await page.getByTestId("Popup.close").click();
  await page.getByTestId("dashboard.window.detachChart").click();
  await page
    .locator(`[data-view-type="map"]`)
    .getByTestId("dashboard.window.fullscreen")
    .click();

  const joinedLayer = getCommandElemSelector("DataLayerDataSourceInfo");
  const customers = joinedLayer + " " + getDataKey("orders > customers.geog");
  await prepareLayer(page, "restaurant");
  await addSceneAnimation(joinedLayer, { caption: "Add a joined layer" });
  await page.locator(customers).hover();
  await addSceneAnimation(customers);
  await prepareLayer(page, "customers");
  await addScene({ caption: "Nearby customers" });
};

const prepareLayer = async (
  page: PageWIds,
  layer: "restaurant" | "customers",
) => {
  /* Replace random layer colours and keep the restaurant labelled after the join. */
  const isRestaurant = layer === "restaurant";
  const color =
    isRestaurant ? TIMECHART_COLORS.Purple : TIMECHART_COLORS["Vivid Blue"];
  await page
    .getByTitle("Layer styling")
    .nth(isRestaurant ? 0 : 1)
    .click();
  await page.locator(".ColorPicker").getByRole("button").click();
  await page.locator(getDataKey(color)).click();
  if (isRestaurant) {
    await page.getByRole("button", { name: "Select...", exact: true }).click();
    await getSearchListItem(page, { dataKey: "name" }).click();
  }
  await page.keyboard.press("Escape");
  await page.mouse.move(-100, -100);

  await page.waitForFunction(
    (isRestaurant) => {
      const canvas = document.querySelector<HTMLCanvasElement>(
        ".DeckGLMapDiv canvas",
      );
      const deck = canvas?._deckgl;
      const viewport = deck?.getViewports()[0];
      if (
        !deck ||
        !viewport ||
        viewport.zoom !== deck.props.initialViewState?.zoom
      ) {
        return false;
      }
      const pointCounts = deck.props.layers.flatMap((layer) => {
        const data = layer && "props" in layer && layer.props.data;
        if (
          data &&
          typeof data === "object" &&
          "features" in data &&
          Array.isArray(data.features)
        ) {
          return [data.features.length];
        }
        return [];
      });
      const basemap = deck.props.layers.find(
        (layer): layer is MVTLayer => !!layer && "getRenderedFeatures" in layer,
      );
      /* Detaching the chart replaces the layer before its state is initialized. */
      const basemapState = basemap?.state;
      const tiles = basemapState?.tileset?.selectedTiles;
      return (
        pointCounts.includes(1) &&
        (isRestaurant || pointCounts.some((count) => count > 1)) &&
        tiles?.length &&
        tiles.every(
          (tile) => tile.isLoaded && tile.isVisible && tile.layers?.length,
        )
      );
    },
    isRestaurant,
    TWENTY_SECONDS_OR_MORE,
  );
};
