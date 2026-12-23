import { getEntries } from "@common/utils";

const rootFile = require.main?.filename;

const ROOT_FILES = {
  cli: require.resolve("./cliServer"),
  "electron-test": require.resolve("./testElectron"),
  default: require.resolve("./index"),
};

const mode =
  process.versions.electron ?
    "electron"
  : getEntries(ROOT_FILES).find(([, file]) => rootFile === file)?.[0];

if (!mode) {
  throw new Error(`Unknown runtime mode for main file: ${rootFile}`);
}

export const RUNTIME_MODE = mode;
