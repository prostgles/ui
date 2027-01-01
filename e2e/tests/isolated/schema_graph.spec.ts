import { getKeys } from "prostgles-types";
import type { Rectangle } from "../../../client/src/dashboard/Charts/CanvasChart";
import type { ShapeV2 } from "../../../client/src/dashboard/Charts/drawShapes/drawShapes";
import { getLinkLines } from "../../../client/src/dashboard/Charts/drawShapes/getLinkLinePoints";
import { USER_TYPES } from "../../../common/authTypesAndConstants";
import type { SchemaConfig } from "../../../server/dist/server/src/schemaConfig";
import {
  createTestDeployment,
  type TestDeployment,
} from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import type { PageWIds } from "../utils/utils";
import { expect, test } from "./fixtures";

test.describe("Schema graph", () => {
  const users = [
    { key: "admin", type: USER_TYPES.ADMIN },
    { key: "reader", type: USER_TYPES.DEFAULT },
  ] as const;
  const parentLabel = "Submission contents";
  const childLabel = "Submissions";
  const eventsLabel = "Events";
  const longLabel = "customer_subscription_payments_processing_history";
  const schemaDiagram = {
    positions: {
      parent: { x: 100, y: 100 },
      child: { x: 600, y: 100 },
      nodes: { x: 100, y: 400 },
      accounts: { x: 100, y: -40 },
      events: { x: 600, y: -40 },
    },
    transform: { scale: 1, translate: { x: 20, y: 30 } },
  } satisfies SchemaConfig["schemaDiagram"];
  const config = {
    id: "schema-graph-e2e",
    schemaDiagram,
    accessControl: [
      {
        userTypes: [USER_TYPES.DEFAULT],
        dbsPermissions: { createWorkspaces: true },
        dbPermissions: { type: "All views/tables", allowAllTables: ["select"] },
      },
    ],
    connection: {
      table_options: {
        parent: { label: parentLabel },
        child: { label: childLabel },
        nodes: { label: longLabel },
        events: { label: eventsLabel },
      },
    },
    onInitSQL: `
        CREATE TABLE parent (
          a int, b int, c int, d int, PRIMARY KEY (a, d), UNIQUE (b, c)
        );
        CREATE TABLE child (
          notes text, w int, x int, y int, z int,
          FOREIGN KEY (w, z) REFERENCES parent (a, d),
          FOREIGN KEY (x, y) REFERENCES parent (b, c),
          FOREIGN KEY (w, z) REFERENCES parent (d, a)
        );
        CREATE TABLE accounts (
          id int PRIMARY KEY,
          alias int UNIQUE REFERENCES accounts(account_no),
          account_no int UNIQUE REFERENCES accounts(id),
          UNIQUE (id, account_no)
        );
        CREATE TABLE events (
          account_id int, alias int REFERENCES accounts(alias), account_no int,
          FOREIGN KEY (account_id, account_no) REFERENCES accounts(id, account_no)
        );
        CREATE TABLE nodes (
          tenant_id int, id int, parent_id int,
          PRIMARY KEY (tenant_id, id),
          FOREIGN KEY (tenant_id, parent_id) REFERENCES nodes (tenant_id, id)
        );
      `,
  } satisfies SchemaConfig;
  let deployment: TestDeployment;
  let disposeDeployment: TestDeployment["dispose"] | undefined;

  test.beforeAll(async () => {
    deployment = await createTestDeployment({
      configId: config.id,
      users: [...users],
      configPath: createConfigTestProject(
        config,
        test.info().outputPath("app"),
      ),
      logPath: test.info().outputPath("schema-graph.log"),
    });
    disposeDeployment = deployment.dispose;
  });

  test.afterAll(async () => {
    await disposeDeployment?.();
  });

  const openDiagram = async (
    page: PageWIds,
    userKey: (typeof users)[number]["key"] = "admin",
  ) => {
    await page.context().addCookies(deployment.storageStateAs(userKey).cookies);
    await page.goto(deployment.dashboardUrl);
    await page.getByTestId("SchemaGraph").click();
    const canvas = page.getByTestId("SchemaGraph").locator("canvas");
    const getShapes = () =>
      canvas.evaluate((element) =>
        element instanceof HTMLCanvasElement ?
          (element._drawn?.shapes ?? [])
        : [],
      );
    await expect.poll(getShapes).not.toHaveLength(0);
    return { canvas, getShapes };
  };

  test("Dragging saves the first layout and reset keeps the diagram auto-arranged", async ({
    page,
  }) => {
    const admin = await deployment.connectStateAs("admin");
    const diagrams = admin.db.schema_diagrams!;
    const seeded = await diagrams.findOne({});
    if (!seeded) {
      throw new Error("Expected the configured diagram");
    }
    const filter = { database_id: seeded.database_id };
    try {
      await diagrams.delete(filter);
      const { canvas } = await openDiagram(page);
      await canvas.dragTo(canvas, {
        targetPosition: { x: 100, y: 100 },
        steps: 5,
      });
      await expect
        .poll(() => diagrams.findOne(filter))
        .toMatchObject({
          positions: {
            parent: { x: expect.any(Number), y: expect.any(Number) },
          },
          transform: { scale: 1 },
        });

      await page.getByTestId("SchemaGraph.TopControls.resetLayout").click();
      await page.getByTestId("Btn.ClickConfirmation.Confirm").click();
      await expect
        .poll(() => diagrams.findOne(filter))
        .toEqual({
          ...filter,
          positions: null,
          transform: null,
        });
    } finally {
      await diagrams.upsert(filter, schemaDiagram);
      admin.disconnect();
    }
  });

  for (const { key } of users) {
    test(`Filtering columns preserves composite keys, distinct branches and self-links for ${key}`, async ({
      page,
    }) => {
      const { getShapes } = await openDiagram(page, key);
      await expect(
        page.getByTestId("SchemaGraph.TopControls.resetLayout"),
      ).toHaveCount(key === "admin" ? 1 : 0);
      const hasNotes = async () =>
        (await getShapes()).some(
          (s) =>
            s.type === "rectangle" &&
            s.children?.some(
              (child) => child.type === "text" && child.text === "notes",
            ),
        );
      expect(await hasNotes()).toBe(true);
      await page
        .getByTestId("SchemaGraph.TopControls.columnRelationsFilter")
        .click();
      await page.getByRole("option", { name: "references" }).click();
      await expect.poll(hasNotes).toBe(false);
      checkFilteredLinks(await getShapes());
    });
  }

  const checkFilteredLinks = (shapes: ShapeV2[]) => {
    const links = shapes
      .filter((s) => s.type === "linkline")
      .filter((l) => l.yOffsets.length === 2);
    expect(links).toHaveLength(5);
    const self = links.find((l) => l.sourceId === l.targetId);
    const crossed = links.find(
      (l) => l !== self && l.yOffsets.some((p) => p.source !== p.target),
    );
    const [grouped, nested] = links.filter(
      (l) => l !== crossed && l.sourceId === crossed?.sourceId,
    );
    if (!grouped || !nested || !crossed || !self) {
      throw new Error(
        "Expected two grouped keys, a crossed key and a self-link",
      );
    }

    const tables = shapes.filter((s) => s.type === "rectangle");
    const parent = tables.find((t) => t.id === grouped.sourceId);
    const child = tables.find((t) => t.id === grouped.targetId);
    if (!parent || !child) {
      throw new Error("Missing parent or child table");
    }
    /* The two composite keys share midpoints but need distinct curves. */
    parent.coords = [0, 0];
    child.coords = [parent.w * 2, 0];
    const [firstStart, secondStart] = [grouped, nested].map(
      (link) =>
        getLinkLines(shapes, link)?.find(
          ({ startPoint }) =>
            startPoint.x > parent.w && startPoint.x < child.coords[0],
        )?.startPoint.y,
    );
    expect(firstStart).toBeDefined();
    expect(secondStart).toBeDefined();
    expect(firstStart).not.toBe(secondStart);

    /* Align the facing edges without depending on automatic table placement. */
    child.coords = [parent.w, parent.h * 2];
    const branches = getLinkLines(shapes, grouped);
    expect(branches?.some((line) => line.endPoint.x > parent.w)).toBe(true);
    expect(branches?.some((line) => line.endPoint.x < parent.w)).toBe(true);

    /* Check the endpoints against the rendered rows after hiding child.notes. */
    for (const [index, source, target] of [
      [0, "d", "w"],
      [1, "a", "z"],
    ] as const) {
      const pair = crossed.yOffsets[index];
      if (!pair) {
        throw new Error("Missing crossed column pair");
      }
      expect(
        Math.abs(pair.source - getText(parent, source).coords[1]),
      ).toBeLessThan(10);
      expect(
        Math.abs(pair.target - getText(child, target).coords[1]),
      ).toBeLessThan(10);
    }
    const reversed = getLinkLines(shapes, crossed);
    for (const { source, target } of crossed.yOffsets) {
      expect(reversed).toContainEqual(
        expect.objectContaining({
          startPoint: { x: parent.w, y: source },
          endPoint: { x: parent.w, y: child.coords[1] + target },
        }),
      );
    }
    const loops = getLinkLines(shapes, self);
    expect(new Set(loops?.map(({ startPoint }) => startPoint.y)).size).toBe(
      self.yOffsets.length,
    );
    expect(
      loops?.every(({ startPoint, endPoint }) => startPoint.y < endPoint.y),
    ).toBe(true);
  };

  test("The alias link keeps its root color and stays separate from the composite key", async ({
    page,
  }) => {
    const { getShapes } = await openDiagram(page);
    const shapes = await getShapes();
    const links = shapes.filter((s) => s.type === "linkline");
    const aliasLink = links.find(
      (link) => link.sourceId !== link.targetId && link.yOffsets.length === 1,
    );
    const events = shapes.find((s) => s.id === aliasLink?.targetId);
    if (!aliasLink || events?.type !== "rectangle") {
      throw new Error("Missing events.alias link");
    }
    expect(getText(events, "alias").fillStyle).toBe(aliasLink.strokeStyle);

    /* The composite key surrounds the alias row on both tables. */
    const composite = links.find(
      (link) => link !== aliasLink && link.targetId === events.id,
    );
    expect(composite?.junction).toBeDefined();
    expect(composite?.junction).not.toEqual(aliasLink.yOffsets[0]);
  });

  test("Zoom fits table names and hover expands them without changing the saved layout", async ({
    page,
  }) => {
    const { canvas } = await openDiagram(page);
    const readDiagram = () => canvas.evaluate(readTableHeader, parentLabel);

    /* Wait for the opening animation to reach the saved positions. */
    const { positions } = schemaDiagram;
    await expect
      .poll(async () => (await readDiagram()).spacing)
      .toBe(positions.child.x - positions.parent.x);
    const initial = await readDiagram();
    await canvas.hover({ position: { x: 5, y: 5 } });
    for (let step = 0; step < 5; step++) {
      await page.mouse.wheel(0, 100);
    }
    /* The short title fits the table but starts above the canvas. */
    const readEvents = () => canvas.evaluate(readTableHeader, eventsLabel);
    await expect
      .poll(async () => (await readEvents()).zoomScale)
      .toBeLessThan(0.6);
    const events = await readEvents();
    expect(events.insideCanvas).toBe(false);
    await canvas.hover({ position: events.center });
    await expect.poll(async () => (await readEvents()).insideCanvas).toBe(true);

    await canvas.hover({ position: { x: 5, y: 5 } });
    await page.mouse.wheel(0, 100);
    await page.mouse.wheel(0, 100);
    await expect
      .poll(async () => (await readDiagram()).zoomScale)
      .toBeLessThan(0.5);
    const zoomed = await readDiagram();
    expect(zoomed.headerHeight).toBeGreaterThan(initial.headerHeight);
    expect(zoomed.fits).toBe(true);
    expect(zoomed.layout).toEqual(initial.layout);
    expect(zoomed.links).toEqual(initial.links);

    const headerHeight = async () => (await readDiagram()).headerHeight;
    await canvas.hover({ position: zoomed.center });
    await expect.poll(headerHeight).toBeGreaterThan(zoomed.headerHeight);
    await page.mouse.wheel(0, 100);
    await expect
      .poll(async () => (await readDiagram()).zoomScale)
      .toBeLessThan(zoomed.zoomScale);
    expect(await headerHeight()).toBeGreaterThan(zoomed.headerHeight);
    await canvas.click({ position: (await readDiagram()).center });
    const readChild = () => canvas.evaluate(readTableHeader, childLabel);
    await canvas.hover({ position: (await readChild()).center });
    await page.mouse.wheel(0, 100);
    await expect.poll(async () => (await readChild()).expanded).toBe(true);
    expect((await readDiagram()).expanded).toBe(false);
    await page.mouse.move(0, 0);
    await expect.poll(async () => (await readChild()).expanded).toBe(false);

    /* Constrain just the diagram so the dashboard stays open at desktop size. */
    await canvas.evaluate((element) => {
      element.parentElement!.style.maxWidth = "320px";
    });
    const readLongTitle = () => canvas.evaluate(readTableHeader, longLabel);
    await canvas.hover({ position: (await readLongTitle()).center });
    await expect.poll(async () => (await readLongTitle()).expanded).toBe(true);
    await expect(canvas).toHaveCSS("width", "320px");
    expect((await readLongTitle()).insideCanvas).toBe(true);

    const { db } = await deployment.connectStateAs("admin");
    const saved = await db.schema_diagrams!.findOne(
      {
        $existsJoined: {
          database_configs: { db_name: deployment.projectDatabaseName },
        },
      },
      { select: getKeys(schemaDiagram) },
    );
    expect(saved).toEqual(schemaDiagram);
  });
});

const getText = (table: Rectangle, text: string) => {
  const label = table.children?.find(
    (c) => c.type === "text" && c.text === text,
  );
  if (label?.type !== "text") {
    throw new Error(`Missing label: ${text}`);
  }
  return label;
};

const readTableHeader = (element: Element, label: string) => {
  if (!(element instanceof HTMLCanvasElement) || !element._drawn) {
    throw new Error("Schema graph has not rendered");
  }
  const { shapes, zoomScale, translate } = element._drawn;
  const tables = shapes.filter((shape) => shape.type === "rectangle");
  const tableXs = tables.map((table) => table.coords[0]);
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) {
    throw new Error("Canvas context unavailable");
  }
  for (const table of tables) {
    const header = table.children?.find(
      (child) => child.type === "text" && child.text === label,
    );
    if (header?.type !== "text" || !header.font) {
      continue;
    }
    ctx.font = header.font;
    const metrics = ctx.measureText(header.text);
    const [x, y] = table.coords;
    const left = (x + header.coords[0]) * zoomScale + translate.x;
    const baseline = (y + header.coords[1]) * zoomScale + translate.y;
    return {
      zoomScale,
      expanded: !!header.background,
      insideCanvas:
        left >= 0 &&
        left + metrics.width * zoomScale <= element.clientWidth &&
        baseline - metrics.actualBoundingBoxAscent * zoomScale >= 0 &&
        baseline + metrics.actualBoundingBoxDescent * zoomScale <=
          element.clientHeight,
      spacing: Math.max(...tableXs) - Math.min(...tableXs),
      layout: tables.map(({ id, coords, w, h }) => ({
        id,
        coords,
        w,
        h,
      })),
      links: shapes
        .filter((s) => s.type === "linkline")
        .map(({ sourceId, targetId, yOffsets }) => ({
          sourceId,
          targetId,
          yOffsets,
        })),
      headerHeight:
        metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent,
      fits: header.coords[0] + metrics.width <= table.w,
      center: {
        x: (x + table.w / 2) * zoomScale + translate.x,
        y: (y + table.h / 2) * zoomScale + translate.y,
      },
    };
  }
  throw new Error(`Missing table header: ${label}`);
};
