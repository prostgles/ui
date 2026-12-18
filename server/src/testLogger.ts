import { getOversizedLogPreview } from "@common/testLog";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { appendFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { EventInfo } from "prostgles-server/dist/Logging";
import { serialiseTestLog, shouldLogTestEvent } from "./serialiseTestLog";
import { getTestLogFiles } from "./testLogFiles";

const maxFileBytes = 10_000_000;
const maxFiles = 10;
const saveIntervalMs = 1_000;

export const createTestLogger = (filePath: string) => {
  const { directory, isManagedFileName, getArchivePath } =
    getTestLogFiles(filePath);
  mkdirSync(directory, { recursive: true });
  for (const name of readdirSync(directory).filter(isManagedFileName)) {
    rmSync(join(directory, name), { force: true });
  }

  let fileBytes = 0;
  let pending = "";
  let timer: NodeJS.Timeout | undefined;
  let writing = Promise.resolve();

  const queueWrite = (rotate = false) => {
    clearTimeout(timer);
    timer = undefined;
    if (!pending && !rotate) {
      return writing;
    }

    /* Queue rotation behind all writes to the current file. */
    const chunk = pending;
    pending = "";
    if (rotate) {
      fileBytes = 0;
    }
    writing = writing
      .then(async () => {
        if (chunk) {
          await appendFile(filePath, chunk);
        }
        if (rotate) {
          await rotateTestLogs(filePath, getArchivePath);
        }
      })
      .catch((error: unknown) => {
        console.error("Failed to write test log artifact", error);
      });
    return writing;
  };

  const add = (event: EventInfo, connectionId: string | null) => {
    if (!shouldLogTestEvent(event)) {
      return;
    }
    let line = serialiseTestLog(event, connectionId) + "\n";
    let bytes = Buffer.byteLength(line);
    if (bytes > maxFileBytes) {
      line =
        JSON.stringify({
          created: new Date().toISOString(),
          type: "testLog",
          ...getOversizedLogPreview(line, bytes),
        }) + "\n";
      bytes = Buffer.byteLength(line);
    }
    if (fileBytes + bytes > maxFileBytes) {
      void queueWrite(true);
    }
    pending += line;
    fileBytes += bytes;
    timer ??= setTimeout(() => void queueWrite(), saveIntervalMs);
  };

  return { add, flush: () => queueWrite() };
};

const rotateTestLogs = async (
  filePath: string,
  getArchivePath: (index: number) => string,
) => {
  await rm(getArchivePath(maxFiles - 1), { force: true });
  for (let index = maxFiles - 2; index >= 1; index--) {
    const source = getArchivePath(index);
    if (existsSync(source)) {
      await rename(source, getArchivePath(index + 1));
    }
  }
  await rename(filePath, getArchivePath(1));
};
