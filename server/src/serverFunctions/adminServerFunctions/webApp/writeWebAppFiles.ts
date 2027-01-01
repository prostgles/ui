import type { DBS } from "@src/index";
import { relative, resolve } from "path";
import { isEmpty } from "prostgles-types";
import { getTemplatedWebAppConnection } from "./getTemplatedWebAppConnection";
import { getValidatedWebAppPath } from "./getValidatedWebAppPath";

const blockedFileWritePaths = [
  "client/node_modules",
  "client/package-lock.json",
  "e2e/node_modules",
  "e2e/package-lock.json",
];
const allowedFileWritePaths = ["client/public", "client/src", "e2e/tests"];

export const writeWebAppFiles = async (
  {
    files,
    connectionId,
    bypassAllowList,
  }: {
    connectionId: string;
    bypassAllowList?: boolean;
    files: Record<string, string>;
  },
  {
    dbo,
  }: {
    dbo: DBS;
  },
) => {
  const { web_app_directory } = await getTemplatedWebAppConnection(
    dbo,
    connectionId,
  );
  if (isEmpty(files)) {
    throw "No files provided";
  }

  const validatedFiles = Object.entries(files).map(
    ([relativePath, fileData]) => {
      const { filePath, write } = getValidatedWebAppPath({
        web_app_directory,
        relativePath,
      });
      const matchesPath = (path: string) =>
        !relative(resolve(web_app_directory, path), filePath).startsWith("..");
      if (blockedFileWritePaths.some(matchesPath)) {
        throw `Invalid file path: ${relativePath}. Writing to this path is never allowed.`;
      }
      if (!bypassAllowList && !allowedFileWritePaths.some(matchesPath)) {
        throw `Invalid file path: ${relativePath}. Writing to this path is not allowed without bypassAllowList: true. allowedFileWritePaths: ${allowedFileWritePaths.join(", ")}`;
      }
      return { write, fileData };
    },
  );

  for (const { write, fileData } of validatedFiles) {
    await write(fileData);
  }
  return true;
};
