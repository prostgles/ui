import { defineConfig } from "@playwright/test";
import config, { serialTestDir } from "./playwright.config";

export default defineConfig({
  ...config,
  testDir: serialTestDir,
  testIgnore: [],
  workers: 1,
});
