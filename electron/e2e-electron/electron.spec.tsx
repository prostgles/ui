import { sidKeyName } from "../../common/authTypesAndConstants";
import { envNames } from "../../common/envNames";
import { API_ENDPOINTS } from "../../common/utils";
import {
  _electron as electron,
  ElectronApplication,
  expect,
  Page,
  test,
} from "@playwright/test";
import { testLocalFileOpening } from "./testLocalFileOpening";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { testStartupErrors } from "./testStartupErrors";
let electronApp: ElectronApplication | undefined;
const userDataDir = mkdtempSync(join(tmpdir(), "prostgles-desktop-e2e-"));

const start = Date.now();
const urlsOpened: string[] = [];
const launchDesktop = async () => {
  process.env.CI = "e2e";
  const electronApp = await electron.launch({
    args: [
      __dirname + "/../build/main.js",
      "--no-sandbox",
      `--user-data-dir=${userDataDir}`,
    ],
    env: {
      ...process.env,
      NODE_ENV: "development",
      //'development'
    },
    // tracesDir: './dist',
    // recordVideo: { dir: './dist' }
  });
  electronApp.on("window", (page) => {
    urlsOpened.push(page.url());
    console.log(`Windows opened: `, urlsOpened);

    page.on("pageerror", (error) => {
      console.error(error);
    });
    page.on("console", (msg) => {
      console.log(msg.text());
    });
  });
  electronApp
    .process()
    .stdout?.on("data", (data) => console.log(`stdout: ${data}`));
  electronApp
    .process()
    .stderr?.on("data", (error) => console.log(`stderr: ${error}`));
  return electronApp;
};

test.beforeAll(async () => {
  electronApp = await launchDesktop();
});

test.afterAll(async () => {
  let waitTimeSeconds = 20;
  console.trace("closing app");
  setInterval(() => {
    console.log(
      (Date.now() - start) / 1e3,
      " seconds since started. trying to close... ",
    );
    waitTimeSeconds--;
    if (waitTimeSeconds <= 0) {
      console.trace("Force closing app");
      // process.exit(0);
    }
  }, 1e3);
  await electronApp?.close();
  rmSync(userDataDir, { recursive: true, force: true });
  waitTimeSeconds = 0;
  console.log("afterAll electronApp", !!electronApp);
});

test.setTimeout(2 * 60e3);

test("five failed setup requests lock Electron setup until restart", async ({
  request,
}) => {
  if (!electronApp) {
    throw new Error("Electron did not start");
  }
  const page = await electronApp.firstWindow();
  await page.getByTestId("ElectronSetup.Next").waitFor();
  const setupUrl = new URL(API_ENDPOINTS.DBS, page.url()).href;
  const invalidCookie = { headers: { Cookie: `${sidKeyName}=invalid` } };
  for (let pair = 0; pair < 2; pair++) {
    expect((await request.get(setupUrl)).status()).toBe(403);
    expect((await request.post(setupUrl, invalidCookie)).status()).toBe(403);
  }
  expect((await page.request.get(setupUrl)).status()).toBe(200);
  expect((await request.post(setupUrl)).status()).toBe(423);
  expect((await page.request.post(setupUrl)).status()).toBe(423);
  await page.reload();
  await expect(page.getByTestId("ErrorComponent")).toContainText(
    "Restart Prostgles Desktop",
  );

  await electronApp.close();
  electronApp = await launchDesktop();
  const restartedPage = await electronApp.firstWindow();
  await restartedPage.getByTestId("ElectronSetup.Next").waitFor();
});

test("renders the first page", async () => {
  if (!electronApp) {
    console.error("No electronApp");
    return;
  }

  const page = await electronApp.firstWindow({ timeout: 120_000 });
  await testStartupErrors(page, electronApp, userDataDir);

  const screenshot = async (name?: string) => {
    await page.screenshot({
      path: `../e2e/electron-report/s-${name ?? new Date().toISOString().replaceAll(":", "")}.png`,
    });
  };

  /** Privacy */
  await page
    .getByTestId("ElectronSetup.Next")
    .waitFor({ state: "visible", timeout: 120e3 });
  await screenshot();
  await page.getByTestId("ElectronSetup.Next").click();

  /** PG Installation info */
  await page
    .getByTestId("PostgresInstallationInstructions")
    .waitFor({ state: "visible", timeout: 120e3 });
  await screenshot();
  await page.getByTestId("PostgresInstallationInstructions").click();
  await page.waitForTimeout(1000);
  await screenshot();
  // await page.getByTestId("PostgresInstallationInstructions.Close").click();
  await page.getByTestId("Popup.close").click();
  // await page.getByTestId("ElectronSetup.Next").click();

  /** State db connection details */
  await page.waitForTimeout(1000);
  await screenshot();
  await page.getByText("Manual setup").click();
  await page.waitForTimeout(200);
  await screenshot();
  await page.getByLabel("user").fill("usr");
  await page.getByLabel("password").fill("psw");
  await page.getByLabel("database").fill("prostgles_desktop_db");

  /** Ensure overflow does not obscure done button */
  await page.getByTestId("NewConnectionForm.MoreOptionsToggle").click();
  const postgresPort = process.env[envNames.postgresPort];
  if (postgresPort) {
    /* Never submit setup to the default database if the selected port was rejected. */
    await page.route(`**${API_ENDPOINTS.DBS}`, async (route) => {
      const request = route.request();
      if (request.method() === "POST") {
        expect(request.postDataJSON()).toMatchObject({
          connection: { db_port: Number(postgresPort) },
        });
      }
      await route.continue();
    });
    const port = page.getByLabel("Port", { exact: true });
    await port.fill(postgresPort);
    await expect(port).toHaveValue(postgresPort);
  }
  const doneBtn = page.getByTestId("ElectronSetup.Done");
  await expect(doneBtn).toBeVisible();
  await screenshot();
  await doneBtn.click();
  await page.waitForTimeout(1000);

  await screenshot();

  await page
    .getByTestId("ConnectionServer.add")
    .waitFor({ state: "visible", timeout: 60e3 });

  /** TODO: Delete creds and re-try with smart setup */
  // const localDataDir =
  //   (await electronApp?.evaluate(({ app }) => app.getPath("userData"))) || "";
  // rmSync(path.resolve(`${localDataDir}/.prostgles-desktop-config.json`));
  // await page.reload();

  await screenshot();
  await page.getByTestId("Connection.openConnection").click();
  await screenshot();
  await page
    .getByTestId("dashboard.goToConnConfig")
    .waitFor({ state: "visible", timeout: 5e3 });
  await screenshot();

  await page.getByTestId("dashboard.goToConnections").click();
  await createDatabase("sample_db", page);
  await screenshot();
  await page.waitForTimeout(1000);
  await page
    .getByTestId("dashboard.goToConnConfig")
    .waitFor({ state: "visible", timeout: 10e3 });
  await screenshot();
  await page.waitForTimeout(1000);
  await page.getByTestId("dashboard.goToConnections").click();
  await createDatabase("crypto", page, true);
  await testLocalFileOpening(page, electronApp);
  await screenshot();
  await page.getByTestId("dashboard.goToConnConfig").click();
  await screenshot();
  await page.getByTestId("config.bkp").click();
  await screenshot();
  await page.getByTestId("config.bkp.create").click();
  await screenshot();
  await page.getByTestId("config.bkp.create.start").click();
  await page.waitForTimeout(3e3);
  await screenshot();
  await page
    .getByTestId("BackupControls.Restore")
    .waitFor({ state: "visible", timeout: 2e3 });
  console.log("electronApp", !!electronApp);
  // await browser.close();
  // await page.close();
  // passed = true;
});

const MINUTE = 60e3;
export const createDatabase = async (
  dbName: string,
  page: Page,
  fromTemplates = false,
  owner?: { name: string; pass: string },
) => {
  await page.locator(`[data-command="ConnectionServer.add"]`).first().click();
  // await page.waitForTimeout(3000);
  if (fromTemplates) {
    await page.getByTestId("ConnectionServer.add.newDatabase").click();
    await page.getByTestId("ConnectionServer.SampleSchemas").click();
    await page
      .getByTestId("ConnectionServer.SampleSchemas")
      .locator(`[data-key=${JSON.stringify(dbName)}]`)
      .click();
  } else {
    await page.getByTestId("ConnectionServer.add.newDatabase").click();
    await page
      .getByTestId("ConnectionServer.NewDbName")
      .locator("input")
      .fill(dbName);
  }
  if (owner) {
    await page.getByTestId("ConnectionServer.withNewOwnerToggle").click();
    await page.waitForTimeout(500);
    await page
      .getByTestId("ConnectionServer.NewUserName")
      .locator("input")
      .fill(owner.name);
    await page
      .getByTestId("ConnectionServer.NewUserPassword")
      .locator("input")
      .fill(owner.pass);
    await page.waitForTimeout(500);
  }
  await page.getByTestId("ConnectionServer.add.confirm").click();
  /* Wait until db is created */
  const databaseCreationTime = (fromTemplates ? 4 : 1) * MINUTE;
  await page
    .getByTestId("ConnectionServer.add.confirm")
    .waitFor({ state: "detached", timeout: databaseCreationTime });
};
