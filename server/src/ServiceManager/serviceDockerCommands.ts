import {
  executeDockerCommand,
  type ProcessLog,
} from "../McpHub/DockerSandbox/executeDockerCommand";
import { getDockerRuntime } from "../dockerRuntime";
import type { ProstglesService } from "./ServiceManagerTypes";

type CommandContext = {
  signal: AbortSignal;
  onLogs: (logs: ProcessLog[]) => void;
};

export const buildServiceImage = (
  params: CommandContext & {
    cwd: string;
    pull: boolean;
    buildArgs: string[];
    imageName: string;
    labelArgs: string[];
  },
) =>
  executeDockerCommand(
    [
      ...getDockerRuntime().build,
      ...(params.pull ? ["--pull"] : []),
      ...params.buildArgs,
      "-t",
      params.imageName,
      ...params.labelArgs,
      ".",
    ],
    { cwd: params.cwd, signal: params.signal, timeout: 600_000 },
    params.onLogs,
  );

export const runServiceContainer = async ({
  containerName,
  service,
  image,
  hostPort,
  env,
  gpus = "none",
  labelArgs,
  signal,
  onLogs,
}: CommandContext & {
  containerName: string;
  service: Pick<ProstglesService, "volumes" | "port">;
  image: string;
  hostPort: number | undefined;
  env: Record<string, string>;
  gpus: ProstglesService["gpus"];
  labelArgs: string[];
}) => {
  const { run, getServiceNetworkArgs } = getDockerRuntime();
  const volumeArgs: string[] = [];
  for (const [volumeName, destination] of Object.entries(
    service.volumes ?? {},
  )) {
    const name = `${containerName}-${volumeName}`;
    const created = await executeDockerCommand(["volume", "create", name], {
      signal,
      timeout: 10_000,
    });
    if (created.state !== "close") return created;
    volumeArgs.push("-v", name + ":" + destination);
  }
  return executeDockerCommand(
    [
      ...run,
      "-i",
      "--rm",
      "--init",
      ...labelArgs,
      "--name",
      containerName,
      ...(gpus !== "none" ?
        [
          "--gpus",
          Array.isArray(gpus) ? `"device=${gpus.join(",")}"` : String(gpus),
        ]
      : []),
      ...volumeArgs,
      ...Object.entries(env).flatMap(([key, value]) => [
        "-e",
        key + "=" + value,
      ]),
      ...getServiceNetworkArgs({ containerPort: service.port, hostPort }),
      image,
    ],
    { signal },
    onLogs,
  );
};
