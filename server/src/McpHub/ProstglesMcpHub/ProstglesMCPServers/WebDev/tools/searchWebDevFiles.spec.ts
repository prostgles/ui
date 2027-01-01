import { strict } from "assert";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { join } from "path";
import { searchWebDevFiles } from "./searchWebDevFiles";
const entryDir = process.cwd();
const web_app_directory = join(entryDir, "../");

void test("searchWebDevFiles: ignore symlinks and traversal patterns while returning local matches", async (context) => {
  const root = await mkdtemp(join(tmpdir(), "prostgles-webdev-"));
  context.after(() => rm(root, { recursive: true, force: true }));

  const appDir = join(root, "app");
  const currentApp = join(appDir, "web_apps", "conn1");
  const currentClient = join(currentApp, "client");
  const otherClient = join(appDir, "web_apps", "conn2", "client");
  await mkdir(currentClient, { recursive: true });
  await mkdir(otherClient, { recursive: true });
  await writeFile(join(currentClient, "main.ts"), "local");
  await writeFile(join(otherClient, "other.ts"), "other app");
  await symlink(join(otherClient, "other.ts"), join(currentClient, "link.js"));
  await writeFile(join(appDir, ".env"), "parent");

  const search = async (extensions: string[]) => {
    const { result } = await searchWebDevFiles({
      web_app_directory: currentApp,
      folder: "client",
      extensions,
      limit: 1,
    });
    return result;
  };

  strict.deepEqual(await search(["../../../../../**/*"]), []);
  strict.deepEqual(await search(["js"]), []);
  strict.deepEqual(await search(["js", "ts", "../../../../../.env"]), [
    { filePath: "main.ts", matchedContent: "local" },
  ]);
});

void test("searchWebDevFiles: basic search", async () => {
  const { result } = await searchWebDevFiles({
    contentQuery: "usePrgl",
    web_app_directory,
    folder: "client",
    extensions: ["tsx"],
  });

  const matchingResult = result.find(
    ({ filePath }) =>
      filePath === "src/useAppState/PrglCoreContextProvider.tsx",
  );
  strict.ok(matchingResult, "Should find PrglCoreContextProvider.tsx");
  strict.ok(
    matchingResult.matchedContent.includes("const usePrglCore = () => {"),
    "Matched content should include the usePrglCore declaration",
  );
});

void test("searchWebDevFiles: file name query", async () => {
  const contentQuery = "usePrgl";
  const { result } = await searchWebDevFiles({
    contentQuery,
    fileNameQuery: "PrglCoreContextProvider",
    web_app_directory,
    folder: "client",
    extensions: ["tsx"],
  });

  strict.ok(result.length === 1, "Should find exactly one result");
  const firstResult = result[0]!;
  strict.ok(
    firstResult.filePath === "src/useAppState/PrglCoreContextProvider.tsx",
    "First result should be PrglCoreContextProvider.tsx",
  );
});

void test("searchWebDevFiles: max files per folder", async () => {
  const { result } = await searchWebDevFiles({
    contentQuery: "import",
    web_app_directory,
    folder: "client",
    extensions: ["ts", "tsx", "js", "jsx"],
    maxFilesPerFolder: 2,
  });

  const truncatedResults = result.filter(
    (res) => res.filePath === "[...truncated]",
  );
  strict.ok(
    truncatedResults.length > 0,
    "Should have truncated results due to max files per folder",
  );
});

void test("searchWebDevFiles: max line length", async () => {
  const { result } = await searchWebDevFiles({
    contentQuery: "import",
    web_app_directory,
    folder: "client",
    extensions: ["ts", "tsx", "js", "jsx"],
    maxLineLength: 100,
  });

  strict.ok(result.length > 0, "Should find at least one result");
  const firstResult = result[0]!;
  const lines = firstResult.matchedContent.split("\n");
  for (const line of lines) {
    strict.ok(
      line.length <= 100,
      `Line length should be less than or equal to 100 characters. Found line with length ${line.length}`,
    );
  }
});
