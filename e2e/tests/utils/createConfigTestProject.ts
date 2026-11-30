import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { SchemaConfig } from "../../../server/dist/server/src/schemaConfig";

export const createConfigTestProject = (
  config: SchemaConfig,
  configPath = mkdtempSync(join(tmpdir(), "prostgles-config-e2e-")),
) => {
  mkdirSync(configPath, { recursive: true });
  symlinkSync(
    resolve(__dirname, "../../../server/node_modules"),
    join(configPath, "node_modules"),
    "dir",
  );
  writeFileSync(
    join(configPath, "package.json"),
    JSON.stringify({ name: config.id, main: "build/index.js" }),
  );
  writeFileSync(
    join(configPath, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        allowJs: true,
        outDir: "build",
        types: [],
        esModuleInterop: true,
      },
      include: ["index.js"],
    }),
  );
  writeFileSync(
    join(configPath, "index.js"),
    `module.exports = ${JSON.stringify(config)};`,
  );
  return configPath;
};

export const redirectConfigTestFetch = (
  configPath: string,
  routes: Record<string, string>,
) => {
  appendFileSync(
    join(configPath, "index.js"),
    `
    const nativeFetch = globalThis.fetch;
    const routes = new Map(Object.entries(${JSON.stringify(routes)}));
    globalThis.fetch = (url, options) => nativeFetch(routes.get(String(url)) ?? url, options);
    `,
  );
};
