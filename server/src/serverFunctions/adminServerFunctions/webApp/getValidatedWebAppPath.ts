import { constants, lstatSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export const getValidatedWebAppPath = ({
  web_app_directory,
  relativePath,
}: {
  web_app_directory: string;
  relativePath: string;
}) => {
  const allowedPath = resolve(web_app_directory);
  const filePath = resolve(join(web_app_directory, relativePath));
  const dirPath = dirname(filePath);

  const normalizedPath = relative(allowedPath, filePath);
  if (normalizedPath.startsWith("..") || isAbsolute(normalizedPath)) {
    throw new Error(
      `Invalid file path: ${relativePath}. Must be within web app directory: ${web_app_directory}`,
    );
  }

  /* Check each existing parent, including dangling links, before creating files. */
  let currentPath = allowedPath;
  for (const part of [".", ...normalizedPath.split(sep)]) {
    currentPath = join(currentPath, part);
    const entry = lstatSync(currentPath, { throwIfNoEntry: false });
    if (!entry) {
      break;
    }
    if (entry.isSymbolicLink()) {
      throw new Error(
        `Invalid file path: ${relativePath}. Symbolic links are not allowed.`,
      );
    }
  }

  /* Refuse a link swapped in at the final path when opening the file. */
  return {
    filePath,
    dirPath,
    read: () =>
      readFile(filePath, {
        encoding: "utf-8",
        flag: constants.O_RDONLY | constants.O_NOFOLLOW,
      }),
    write: async (content: string) => {
      await mkdir(dirPath, { recursive: true });
      await writeFile(filePath, content, {
        flag:
          constants.O_WRONLY |
          constants.O_CREAT |
          constants.O_TRUNC |
          constants.O_NOFOLLOW,
      });
    },
  };
};
