import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, resolve } from "node:path";
import { browserSourceMapsFile } from "../dist/server/src/cli/cliFileNames.js";
import "./copyCliDockerfiles.mjs";

const source = resolve(import.meta.dirname, "../../client");
const destination = resolve(import.meta.dirname, "../client");

if (!existsSync(resolve(source, "build"))) {
  throw new Error("Client build is missing");
}

for (const filename of ["LICENSE", "LICENSE-EXCEPTION"]) {
  cpSync(
    resolve(import.meta.dirname, "../..", filename),
    resolve(import.meta.dirname, "..", filename),
  );
}

/* Only package maps for app bundles, outside the public client build. */
const maps = resolve(source, "build/.maps");
const bundles = resolve(maps, "js");
const sourceMaps = readdirSync(bundles)
  .map((file) => JSON.parse(readFileSync(resolve(bundles, file), "utf8")))
  .filter((map) =>
    map.sources.some(
      (file) => file.startsWith("src/") || file.startsWith("common/"),
    ),
  )
  .map((map) => [basename(map.file), map]);
if (!sourceMaps.length) {
  throw new Error("Client source maps are missing");
}
writeFileSync(
  resolve(import.meta.dirname, "../dist/server/src/cli", browserSourceMapsFile),
  JSON.stringify(sourceMaps),
);

rmSync(destination, { recursive: true, force: true });
mkdirSync(destination, { recursive: true });
cpSync(resolve(source, "build"), resolve(destination, "build"), {
  recursive: true,
  filter: (path) => path !== maps,
});
cpSync(resolve(source, "static"), resolve(destination, "static"), {
  recursive: true,
});
