import { callBroker } from "../../DockerBroker/client";
import { getDockerRuntime } from "../../dockerRuntime";
import type { PROSTGLES_MCP_SERVERS_AND_TOOLS } from "@common/prostglesMcp";
import type { JSONBTypeIfDefined } from "@src/McpHub/ProstglesMcpHub/ProstglesMCPServerTypes";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "path";
import type { CreateContainerParams } from "../ProstglesMcpHub/ProstglesMCPServers/Prostgles/schemas/getContainerToolSchemas";
import { createBridgeInternalDockerNetwork } from "./createBridgeInternalDockerNetwork";
import { executeDockerCommand, type ProcessLog } from "./executeDockerCommand";
import {
  brokerSandboxLabel,
  getDockerRunArgs,
  type LocalDockerParams,
} from "./getDockerRunArgs";

type CreateContainerResult = JSONBTypeIfDefined<
  (typeof PROSTGLES_MCP_SERVERS_AND_TOOLS)["prostgles-ui"]["run_code_in_sandbox"]["outputSchema"]
>;

type CreateContainerParamsWithBuildOptions = CreateContainerParams &
  Pick<LocalDockerParams, "volumes"> & {
    signal?: AbortSignal;
    buildNetworkMode?: CreateContainerParams["networkMode"];
    buildEnvironment?: Record<string, string>;
  };

export const createContainer = async (
  name: string,
  params: CreateContainerParamsWithBuildOptions,
  onLogs?: (logs: ProcessLog[]) => void,
): Promise<CreateContainerResult> => {
  const { brokerSocket, cgroupParent, build, run } = getDockerRuntime();
  if (brokerSocket) {
    const { files, environment, networkMode, timeout, cpus, memory, volumes } =
      params;
    try {
      return await callBroker(
        "sandbox",
        { files, environment, networkMode, timeout, cpus, memory, volumes },
        params.signal,
        onLogs,
      );
    } catch (error) {
      if (!params.signal?.aborted) throw error;
      return {
        name,
        state: "aborted",
        command: "sandbox",
        exitCode: -1,
        buildDuration: -1,
        runDuration: -1,
        log: [],
      };
    }
  }
  const { files, signal } = params;
  const dockerFileName = "Dockerfile";
  const dockerFile = files[dockerFileName];
  if (!dockerFile) {
    throw new Error("Dockerfile is required in the files");
  }
  const normalizedDockerfile = dockerFile.trimStart().toUpperCase();
  /*
   * A BuildKit syntax directive can select a frontend that ignores --cgroup-parent,
   * letting RUN steps bypass the shared memory limit. Requiring an instruction
   * first rules out such directives. ARG can precede FROM to set the base image.
   */
  if (cgroupParent && !/^(FROM|ARG)[ \t]/.test(normalizedDockerfile)) {
    throw new Error(
      "Sandbox Dockerfiles with a cgroup must start with FROM or ARG. Remove leading comments and directives.",
    );
  }
  if (normalizedDockerfile.includes("EXPOSE")) {
    throw new Error("Dockerfile should not contain EXPOSE instruction");
  }

  const localDir = mkdtempSync(join(tmpdir(), "prostgles-build-"));
  try {
    for (const [fileName, content] of Object.entries(files)) {
      const tempFile = resolve(localDir, fileName);
      const relativePath = relative(localDir, tempFile);
      if (
        !relativePath ||
        (relativePath === dockerFileName && fileName !== dockerFileName) ||
        isAbsolute(fileName) ||
        isAbsolute(relativePath) ||
        relativePath === ".." ||
        relativePath.startsWith(".." + sep)
      ) {
        throw new Error("Sandbox files must be inside the build directory");
      }
      mkdirSync(dirname(tempFile), { recursive: true });
      writeFileSync(tempFile, content, { flag: "wx" });
    }

    if (
      params.networkMode === "bridge-internal" ||
      params.buildNetworkMode === "bridge-internal"
    ) {
      await createBridgeInternalDockerNetwork();
    }

    const buildArgs = [
      ...build,
      ...(brokerSandboxLabel ? ["--pull", "--label", brokerSandboxLabel] : []),
      "-t",
      name,
      "-f",
      join(localDir, dockerFileName),
      localDir,
    ];
    const startTime = Date.now();
    const buildResult = await executeDockerCommand(
      buildArgs,
      {
        timeout: 300_000,
        signal,
      },
      onLogs,
    );
    const buildDuration = Date.now() - startTime;

    if (buildResult.exitCode !== 0) {
      return {
        name,
        state: signal?.aborted ? "aborted" : "build-error",
        command: ["docker", ...buildArgs].join(" "),
        log: buildResult.log,
        buildDuration,
        runDuration: -1,
        exitCode: buildResult.exitCode,
      };
    }
    const { runArgs: containerArgs } = getDockerRunArgs({
      ...params,
      name,
    });

    const runArgs = [...run, ...containerArgs];
    const runStartTime = Date.now();
    const runResult = await executeDockerCommand(
      runArgs,
      {
        timeout: params.timeout ?? 30_000,
        signal,
      },
      onLogs,
    );

    /** Cleanup */
    if (runResult.state !== "close") {
      await executeDockerCommand(["kill", name], { timeout: 60_000 });
    }
    await executeDockerCommand(["image", "rm", name], { timeout: 60_000 });

    return {
      command: ["docker", ...runArgs].join(" "),
      state: runResult.state === "close" ? "finished" : runResult.state,
      name,
      log: runResult.log,
      exitCode: runResult.exitCode,
      runDuration: Date.now() - runStartTime,
      buildDuration,
    };
  } finally {
    rmSync(localDir, { recursive: true, force: true });
  }
};
