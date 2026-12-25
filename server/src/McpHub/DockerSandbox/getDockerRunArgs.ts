import { envNames } from "@common/envNames";
import { isDocker } from "@src/McpHub/utils";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import type { CreateContainerParams } from "../ProstglesMcpHub/ProstglesMCPServers/Prostgles/schemas/getContainerToolSchemas";
import type { StrictOmit } from "@common/utils";
import {
  DEFAULT_DOCKER_NETWORK_NAME,
  getDockerRuntime,
  NOBODY_UID_AND_GID,
} from "@src/dockerRuntime";

export const INTERNAL_BRIDGE_NETWORK_NAME = "prostgles-bridge-internal-net";

/** Test compose network names */
const repositoryDockerComposeFile = join(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "..",
  "..",
  "docker-compose.yml",
);
if (
  process.env.NODE_ENV === "development" &&
  existsSync(repositoryDockerComposeFile)
) {
  const dockerComposeFile = readFileSync(repositoryDockerComposeFile, "utf8");
  const networksSection = dockerComposeFile.split("\nnetworks:")[1];
  if (!networksSection?.includes(`name: ${DEFAULT_DOCKER_NETWORK_NAME}`)) {
    throw new Error(
      `Docker compose file must include a network named ${DEFAULT_DOCKER_NETWORK_NAME}`,
    );
  }
}

const LABEL = "prostgles-docker-sandbox";
export const brokerSandboxLabel =
  process.env[envNames.brokerProject] ?
    "io.prostgles.broker.sandbox=" + process.env[envNames.brokerProject]
  : undefined;

export type LocalDockerParams = {
  user?: string;
  workingDir?: string;
  volumes?: Array<{
    host: string;
    container: string;
    readOnly?: boolean;
    subpath?: string;
  }>;
  localDir: string;
  name: string;
};

const getNetworkName = (
  networkMode: CreateContainerParams["networkMode"] = "none",
) => {
  return (
    networkMode === "bridge-internal" ?
      (getDockerRuntime().internalNetworkName ?? INTERNAL_BRIDGE_NETWORK_NAME)
    : isDocker && networkMode === "bridge" ?
      (getDockerRuntime().networkName ?? DEFAULT_DOCKER_NETWORK_NAME)
    : networkMode
  );
};

export const getDockerRunArgs = ({
  cpus = "1",
  memory = "512m",
  networkMode = "none",
  user = "nobody",
  workingDir = "/workspace",
  environment = {},
  volumes,
  name,
  readOnly = true,
}: Pick<
  CreateContainerParams,
  "cpus" | "memory" | "networkMode" | "environment" | "readOnly"
> &
  StrictOmit<LocalDockerParams, "localDir">) => {
  const runArgs = ["--rm", "--interactive"];

  // Resource limits
  if (memory) {
    runArgs.push("--memory", memory);
  }

  if (cpus) {
    runArgs.push("--cpus", cpus);
  }

  // Network settings
  const selectedNetwork = getNetworkName(networkMode);
  runArgs.push("--network", selectedNetwork);

  /** Prevent inheriting host search domain */
  if (networkMode === "bridge-internal") {
    runArgs.push("--dns-search=.");
  }

  // User
  const { isBroker } = getDockerRuntime();
  if (user) {
    runArgs.push(
      "--user",
      isBroker ? `${NOBODY_UID_AND_GID}:${NOBODY_UID_AND_GID}` : user,
    );
  }

  if (isBroker) {
    runArgs.push(
      "--pids-limit",
      "128",
      "--memory-swap",
      memory,
      "--tmpfs",
      "/tmp:size=64m,nosuid,nodev,noexec",
    );
  }

  if (readOnly) {
    runArgs.push("--read-only");
  }

  // Environment variables
  Object.entries(environment).forEach(([key, value]) => {
    runArgs.push("--env", `${key}=${value}`);
  });

  if (volumes) {
    volumes.forEach(({ host, container, readOnly, subpath }) => {
      const mount = [
        ...(subpath ?
          [
            "type=volume",
            "volume-nocopy",
            `"volume-subpath=${subpath.replaceAll('"', '""')}"`,
          ]
        : ["type=bind"]),
        `"src=${host.replaceAll('"', '""')}"`,
        `"dst=${container.replaceAll('"', '""')}"`,
        ...(readOnly ? ["readonly"] : []),
      ];
      runArgs.push("--mount", mount.join(","));
    });
  }

  if (brokerSandboxLabel) {
    runArgs.push("--label", brokerSandboxLabel);
  }
  runArgs.push("--label", LABEL, "--name", name);

  // Security options
  runArgs.push("--security-opt", "no-new-privileges");
  runArgs.push("--cap-drop", "ALL");

  runArgs.push(name);

  return {
    runArgs,
    config: { user, workingDir, volumes, name },
  };
};
