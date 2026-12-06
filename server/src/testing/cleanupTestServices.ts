import { execFile } from "node:child_process";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import { getServiceDockerPrefix } from "../dockerRuntime";

export const cleanupTestServices = async (instanceId: string) => {
  const servicePrefix = getServiceDockerPrefix(instanceId);
  /* Auto-removal can race with listing and removing containers. */
  await removeResourcesWithRetry({
    resourceType: "container",
    listArgs: ["--all", "--filter", `name=^/${servicePrefix}`],
    removeArgs: ["--force", "--volumes"],
    retryableErrors: ["is already in progress", "No such container"],
  });
  /* Docker can stop listing a container before releasing its named volumes. */
  await removeResourcesWithRetry({
    resourceType: "volume",
    listArgs: ["--filter", `name=^${servicePrefix}`],
    removeArgs: [],
    retryableErrors: ["volume is in use"],
  });
  const images = await listResources([
    "image",
    "ls",
    "--format",
    "{{.Repository}}:{{.Tag}}",
    "--filter",
    `reference=${servicePrefix}*`,
  ]);
  // Delete only this deployment's tags: image layers may be shared with other apps.
  if (images.length) await docker(["image", "rm", ...images]);
};

const removeResourcesWithRetry = async ({
  resourceType,
  listArgs,
  removeArgs,
  retryableErrors,
}: {
  resourceType: "container" | "volume";
  listArgs: string[];
  removeArgs: string[];
  retryableErrors: string[];
}) => {
  const deadline = Date.now() + 30_000;
  while (true) {
    const resources = await listResources([
      resourceType,
      "ls",
      "--quiet",
      ...listArgs,
    ]);
    if (!resources.length) return;
    try {
      await docker([resourceType, "rm", ...removeArgs, ...resources]);
      return;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        Date.now() >= deadline ||
        !retryableErrors.some((message) => error.message.includes(message))
      ) {
        throw error;
      }
      await setTimeout(100);
    }
  }
};

const execFileAsync = promisify(execFile);
const docker = async (args: string[]) =>
  execFileAsync("docker", args, { timeout: 30_000, encoding: "utf8" });

const listResources = async (args: string[]) => {
  const { stdout } = await docker(args);
  return stdout.trim().split("\n").filter(Boolean);
};
