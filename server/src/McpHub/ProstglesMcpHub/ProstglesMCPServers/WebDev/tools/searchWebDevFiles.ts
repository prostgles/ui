import { getValidatedWebAppPath } from "@src/serverFunctions/adminServerFunctions/webApp/getValidatedWebAppPath";
import { glob } from "glob";
import { dirname, join } from "path";

export const searchWebDevFiles = async ({
  contentQuery,
  fileNameQuery,
  extensions = "ts,tsx,js,jsx,html,css,json".split(","),
  web_app_directory,
  folder,
  limit = 50,
  maxDepth = 20,
  maxFilesPerFolder = 50,
  maxLineLength = 500,
}: {
  contentQuery?: string;
  fileNameQuery?: string;
  extensions?: string[];
  web_app_directory: string;
  limit?: number;
  maxDepth?: number;
  maxFilesPerFolder?: number;
  maxLineLength?: number;
  folder: "client" | "e2e" | "";
}) => {
  const { filePath: cwd } = getValidatedWebAppPath({
    web_app_directory,
    relativePath: folder,
  });
  const results = await glob("**/*.*", {
    ignore: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "package-lock.json",
    ],
    maxDepth,
    cwd,
    withFileTypes: true,
  });

  const filteredResults = results
    .filter((entry) => entry.isFile())
    .map((entry) => entry.relativePosix())
    .filter(
      (filePath) =>
        (!fileNameQuery || filePath.includes(fileNameQuery)) &&
        extensions.some((extension) => filePath.endsWith(`.${extension}`)),
    );

  const lastFolderFileCount: Map<string, number> = new Map();
  const result: {
    filePath: string;
    matchedContent: string;
  }[] = [];

  for (const filePath of filteredResults.slice(0, limit)) {
    const { read } = getValidatedWebAppPath({
      web_app_directory,
      relativePath: join(folder, filePath),
    });
    const content = await read();
    if (
      contentQuery &&
      !content.toLowerCase().includes(contentQuery.toLowerCase())
    ) {
      continue;
    }

    /** Enforce max files per folder */
    const folderPath = dirname(filePath);
    const matchingFolderCount = lastFolderFileCount.get(folderPath);
    lastFolderFileCount.set(folderPath, (matchingFolderCount ?? 0) + 1);
    const currentCount = matchingFolderCount || 0;
    if (currentCount >= maxFilesPerFolder) {
      if (currentCount > maxFilesPerFolder) {
        // Already added a truncated message for this folder, skip further files
        continue;
      }
      result.push({
        filePath: "[...truncated]",
        matchedContent: `File limit of ${maxFilesPerFolder} reached for folder ${folderPath}`,
      });
      continue;
    }

    /** Return lines surrounding expression */
    const lines = content.split("\n");
    const matchingLinesIndices =
      !contentQuery ?
        [0]
      : lines
          .map((line, index) =>
            line.toLowerCase().includes(contentQuery.toLowerCase()) ?
              index
            : -1,
          )
          .filter((index) => index !== -1);

    const contextLines: string[] = [];
    matchingLinesIndices.forEach((matchIndex) => {
      const start = Math.max(0, matchIndex - 5);
      const end = Math.min(lines.length - 1, matchIndex + 5);
      for (let i = start; i <= end; i++) {
        // Limit line length
        contextLines.push(lines[i]!.slice(0, maxLineLength));
      }
    });

    result.push({
      filePath,
      matchedContent: contextLines.join("\n"),
    });
  }

  if (filteredResults.length > limit) {
    result.push({
      filePath: "[...truncated]",
      matchedContent: `Results truncated to first ${limit} matches.`,
    });
  }

  return { result, cwd };
};
