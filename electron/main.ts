import { handleErrors } from "./handleErrors";
handleErrors();
import { app, shell, safeStorage, type SafeStorage } from "electron";
import * as path from "path";
import {
  electronSid,
  focusIfOpen,
  openLoadingScreen,
  openProstglesApp,
} from "./mainWindow";
// import { getProtocolHandler } from "./getProtocolHandler";

type StartParams = {
  safeStorage: SafeStorage;
  electronSid: string;
  openPath: (filePath: string) => Promise<string>;
  onReady: (port: number) => void;
  focusWindow: () => void;
  userDataDir: string;
};
process.env.NODE_ENV = "production";
const expressApp = require("../ui/server/dist/server/src/electronConfig") as {
  start: (params: StartParams) => Promise<{ destroy: () => Promise<void> }>;
};

// const protocolHandler = getProtocolHandler({
//   app,
//   expressApp,
// });

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  console.log("Electron multi instance not allowed. Exiting...");
  app.quit();
} else {
  app.on("second-instance", focusIfOpen);

  initApp();
}

function initApp() {
  // This method will be called when Electron has finished
  // initialization and is ready to create browser windows.
  // Some APIs can only be used after this event occurs.
  console.log("Initialising electron app...");

  void app.whenReady().then(async () => {
    await openLoadingScreen();

    console.log("Electron app ready, starting express server...");
    console.log(
      "State db auth file: " +
        path.resolve(
          `${app.getPath("userData")}/.prostgles-desktop-config.json`,
        ),
    );

    const hooks = await expressApp
      .start({
        safeStorage,
        userDataDir: app.getPath("userData"),
        electronSid,
        openPath: (filePath: string) => shell.openPath(filePath),
        onReady: (actualPort: number) => {
          console.log("Express server started on port " + actualPort);
          openProstglesApp(actualPort);
        },
        focusWindow: () => {
          focusIfOpen();
        },
      })
      .catch((err: any) => {
        console.error("Failed to start expressApp.start", err);
      });
    app.on("before-quit", () => {
      void hooks?.destroy();
    });
  });

  // Quit when all windows are closed, except on macOS. There, it's common
  // for applications and their menu bar to stay active until the user quits
  // explicitly with Cmd + Q.
  app.on("window-all-closed", function () {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });

  /* protocolHandler.setOpenUrlListener(); */
}
