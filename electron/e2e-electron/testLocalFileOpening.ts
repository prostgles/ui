import { expect, type ElectronApplication, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { TableHandler } from "prostgles-types";
import type {
  DBGeneratedSchema,
  GeneratedFunctionSchema,
} from "../../common/DBGeneratedSchema";

export const testLocalFileOpening = async (
  page: Page,
  electronApp: ElectronApplication,
) => {
  await page.getByTestId("dashboard.goToConnConfig").waitFor();
  const connectionId = await page.evaluate(async () => {
    const { dbs, dbsMethods } = window as unknown as {
      dbs: { connections: TableHandler<DBGeneratedSchema, "connections"> };
      dbsMethods: Pick<GeneratedFunctionSchema, "setFileStorage">;
    };
    const connection = await dbs.connections.findOne({
      url_path: location.pathname.split("/")[2],
    });
    if (!connection) {
      throw new Error(`No connection for ${location.pathname}`);
    }
    await dbsMethods.setFileStorage({
      connId: connection.id,
      tableConfig: { fileTable: "files", storageType: { type: "local" } },
    });
    return connection.id;
  });
  const filePath = await electronApp.evaluate(
    async ({ shell }, { connectionId, runtimePath, data }) => {
      const loadModule: (path: string) => ServerRuntime = process
        .getBuiltinModule("module")
        .createRequire(runtimePath);
      const { connectionManager } = loadModule(runtimePath);
      const { prgl } =
        connectionManager.getConnectionStartedInstance(connectionId);
      if (!prgl.db.files.insert) {
        throw new Error("Local file storage did not enable file inserts");
      }
      const file = await prgl.db.files.insert(
        { data: Buffer.from(data, "base64"), original_name: "source.odt" },
        { returning: "*" },
      );
      const openedFilePaths: string[] = [];
      (globalThis as NativeFileTestState).originalOpenPath =
        shell.openPath.bind(shell);
      shell.openPath = (filePath) => {
        openedFilePaths.push(filePath);
        return Promise.resolve("");
      };
      (globalThis as NativeFileTestState).openedFilePaths = openedFilePaths;
      return file.local_file_path as string;
    },
    {
      connectionId,
      runtimePath: resolve(__dirname, "../ui/server/dist/server/src/index.js"),
      data: readFileSync(
        resolve(__dirname, "../../e2e/tests/sample.odt"),
      ).toString("base64"),
    },
  );
  try {
    await page.reload();
    await page.getByTestId("dashboard.menu.tablesSearchList").waitFor();
    await page
      .getByTestId("dashboard.menu.tablesSearchList")
      .locator('[data-key="files"]')
      .click();
    const fileButton = page.getByTitle(
      "application/vnd.oasis.opendocument.text",
      { exact: true },
    );
    const downloads: string[] = [];
    page.on("download", (download) =>
      downloads.push(download.suggestedFilename()),
    );
    await fileButton.click();
    await expect
      .poll(() =>
        electronApp.evaluate(
          () => (globalThis as NativeFileTestState).openedFilePaths,
        ),
      )
      .toEqual([filePath]);
    expect(downloads).toEqual([]);
    await electronApp.evaluate(({ shell }) => {
      shell.openPath = () => Promise.resolve("No default application found");
    });
    await fileButton.click();
    await expect(page.getByTestId("ErrorComponent")).toContainText(
      "No default application found",
    );
    await page.getByRole("dialog").getByRole("button", { name: "OK" }).click();
  } finally {
    await electronApp.evaluate(({ shell }) => {
      shell.openPath = (globalThis as NativeFileTestState).originalOpenPath;
    });
  }
};

type ServerRuntime = typeof import("../ui/server/dist/server/src/index");
type NativeFileTestState = typeof globalThis & {
  openedFilePaths: string[];
  originalOpenPath: (filePath: string) => Promise<string>;
};
