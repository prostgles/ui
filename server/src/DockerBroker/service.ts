import { envNames } from "@common/envNames";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { getServiceDockerResources } from "../dockerRuntime";
import {
  executeDockerCommand,
  type ProcessLog,
} from "../McpHub/DockerSandbox/executeDockerCommand";
import { getDockerBuildHash } from "../ServiceManager/getDockerBuildHash";
import { getServiceConfigOptions } from "../ServiceManager/getSelectedConfigEnvs";
import {
  buildServiceImage,
  runServiceContainer,
} from "../ServiceManager/serviceDockerCommands";
import {
  serviceRegistryFileName,
  type BrokerServiceRegistry,
} from "./serviceRegistry";

const ownerLabel = "io.prostgles.broker.project";
const project = process.env[envNames.brokerProject];
if (!project) {
  throw new Error("Missing broker Compose project");
}
const registry = JSON.parse(
  readFileSync(join(__dirname, serviceRegistryFileName), "utf8"),
) as BrokerServiceRegistry;

export const manageService = async (
  action: "build" | "run" | "stop",
  name: string,
  options: Record<string, string>,
  signal: AbortSignal,
  onLogs: (logs: ProcessLog[]) => void,
) => {
  const service = Object.hasOwn(registry, name) && registry[name];
  if (!service) {
    throw new Error("Service is not registered in this deployment");
  }
  const { imageName, containerName } = getServiceDockerResources(name);
  const { env, buildArgs, gpus } = getServiceConfigOptions(service, options);
  if (action === "stop") return stopOwnedContainer(containerName);
  const cwd = join(__dirname, service.context);
  const buildHash = await getDockerBuildHash(cwd, buildArgs);
  const labelArgs = [
    "--label",
    ownerLabel + "=" + project,
    "--label",
    "app=prostgles",
    "--label",
    "prostgles-build-hash=" + buildHash,
  ];
  const image = await executeDockerCommand(
    [
      "image",
      "inspect",
      "--format",
      `{{index .Config.Labels "${ownerLabel}"}} {{index .Config.Labels "prostgles-build-hash"}} {{.Id}}`,
      imageName,
    ],
    { timeout: 10_000 },
  );
  const [owner, hash, id] = image.log
    .map((l) => l.text)
    .join("")
    .trim()
    .split(" ");
  if (!image.exitCode && owner !== project) {
    throw new Error("Service image belongs to a different deployment");
  }
  const approvedImage =
    !image.exitCode && owner === project && hash === buildHash && id;
  if (action === "build") {
    if (approvedImage && !service.pullBaseImages) return image;
    return buildServiceImage({
      imageName,
      labelArgs,
      buildArgs,
      pull: !!service.pullBaseImages,
      cwd,
      signal,
      onLogs,
    });
  }
  if (!approvedImage) {
    throw new Error(
      "Build the registered service with its selected options before starting it",
    );
  }
  try {
    return await runServiceContainer({
      serviceName: name,
      service,
      image: approvedImage,
      hostPort: undefined,
      env,
      gpus,
      labelArgs,
      signal,
      onLogs,
    });
  } finally {
    if (signal.aborted) await stopOwnedContainer(containerName);
  }
};

const stopOwnedContainer = async (name: string) => {
  const found = await executeDockerCommand(
    [
      "container",
      "ls",
      "-aq",
      "--no-trunc",
      "--filter",
      "name=^/" + name.replaceAll(".", "[.]") + "$",
      "--filter",
      "label=" + ownerLabel + "=" + project,
    ],
    { timeout: 10_000 },
  );
  if (found.exitCode) throw new Error("Could not look up managed service");
  const id = found.log
    .map((l) => l.text)
    .join("")
    .trim();
  if (!id) return;
  const stopped = await executeDockerCommand(["stop", "-t", "0", id], {
    timeout: 10_000,
  });
  if (
    stopped.exitCode &&
    !stopped.log.some((l) => l.text.includes("No such container"))
  ) {
    throw new Error("Could not stop managed service");
  }
};
