import { build } from "esbuild";
import { cpSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { cliAssetFileNames } from "../dist/server/src/cli/cliFileNames.js";

const packageRoot = resolve(import.meta.dirname, "..");
const sourceRoot = resolve(packageRoot, "..");
const cliDirectory = resolve(packageRoot, "dist/server/src/cli");
mkdirSync(cliDirectory, { recursive: true });
for (const filename of cliAssetFileNames) {
  cpSync(resolve(sourceRoot, filename), resolve(cliDirectory, filename));
}

await build({
  entryPoints: [resolve(packageRoot, "src/DockerBroker/server.ts")],
  outfile: resolve(packageRoot, "dist/docker-broker/server.js"),
  bundle: true,
  platform: "node",
  target: "node24",
});
