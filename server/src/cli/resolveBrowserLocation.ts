import type { StackFrame } from "@sentry/core";
import { readFileSync } from "node:fs";
import { SourceMap, type SourceMapPayload } from "node:module";
import { join } from "node:path";
import { browserSourceMapsFile } from "./cliFileNames";

export const resolveBrowserLocation = ({
  filename,
  lineno,
  colno,
}: StackFrame): StackFrame | undefined => {
  if (!filename || !lineno || !colno || lineno < 1 || colno < 1) {
    return;
  }
  /* Look up the exact hashed bundle. Never use a reported filename as a path. */
  sourceMaps ??= loadSourceMaps();
  const origin = sourceMaps.get(filename)?.findOrigin(lineno, colno);
  if (!origin || !("fileName" in origin)) {
    return;
  }
  return {
    filename: origin.fileName,
    lineno: origin.lineNumber,
    colno: origin.columnNumber,
  };
};

let sourceMaps: Map<string, SourceMap> | undefined;

const loadSourceMaps = () => {
  const maps = new Map<string, SourceMap>();
  try {
    const file = readFileSync(join(__dirname, browserSourceMapsFile), "utf8");
    const bundles = JSON.parse(file) as [string, SourceMapPayload][];
    for (const [filename, payload] of bundles) {
      maps.set(filename, new SourceMap(payload));
    }
  } catch (error) {
    console.warn("Could not load browser source maps", error);
  }
  return maps;
};
