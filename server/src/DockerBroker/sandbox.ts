import { envNames } from "@common/envNames";
import { brokerSandboxLabel } from "../McpHub/DockerSandbox/getDockerRunArgs";
import { randomUUID } from "node:crypto";
import { basename, isAbsolute, relative, sep } from "node:path";
import { getJSONBSchemaValidationError, type JSONB } from "prostgles-types";
import { createContainer } from "../McpHub/DockerSandbox/createContainer";
import {
  executeDockerCommand,
  type ProcessLog,
} from "../McpHub/DockerSandbox/executeDockerCommand";
import type { SandboxJob } from "./client";

const stringRecord = { record: { values: "string" } } as const;
const fields = {
  files: stringRecord,
  environment: { ...stringRecord, optional: true },
  networkMode: { enum: ["none", "bridge", "bridge-internal"], optional: true },
  timeout: { type: "integer", optional: true },
  cpus: { type: "string", optional: true },
  memory: { type: "string", optional: true },
  volumes: {
    arrayOf: {
      type: {
        host: "string",
        container: "string",
        readOnly: { type: "boolean", optional: true },
      },
    },
    optional: true,
  },
} as const satisfies Record<keyof SandboxJob, JSONB.FieldType>;

export const runBrokerSandbox = async (
  body: unknown,
  signal: AbortSignal,
  onLogs: (logs: ProcessLog[]) => void,
) => {
  const { data, error } = getJSONBSchemaValidationError({ type: fields }, body);
  if (!data) throw new Error("Invalid sandbox job: " + error);
  const {
    files,
    environment,
    networkMode,
    timeout = 30_000,
    cpus = "1",
    memory = "512m",
    volumes,
  } = data satisfies SandboxJob;

  const inputRoot = process.env[envNames.workflowInputRoot];
  const inputVolume = process.env[envNames.workflowInputVolume];
  const mounts = volumes?.map(({ host, container, readOnly }) => {
    if (!inputRoot || !inputVolume)
      throw new Error("Workflow file inputs are disabled");
    const subpath = relative(inputRoot, host);
    if (
      !isAbsolute(host) ||
      subpath === ".." ||
      subpath.startsWith(".." + sep) ||
      isAbsolute(subpath) ||
      !basename(container) ||
      container !== "/inputs/" + basename(container) ||
      [".", ".."].includes(basename(container))
    ) {
      throw new Error("Invalid workflow input path");
    }
    return {
      host: inputVolume,
      subpath: subpath || ".",
      container,
      readOnly: readOnly ?? true,
    };
  });
  return createContainer(
    "prostgles-sandbox-" + randomUUID(),
    {
      files,
      environment,
      networkMode,
      timeout,
      cpus: String(Number(cpus)),
      memory: String(memory),
      volumes: mounts,
      signal,
      readOnly: true,
    },
    onLogs,
  );
};

/* Reap jobs interrupted by a broker crash before accepting new work. */
export const cleanInterruptedSandboxes = async () => {
  if (!brokerSandboxLabel) throw new Error("Missing broker sandbox label");
  const run = async (args: string[]) => {
    const result = await executeDockerCommand(args, { timeout: 30_000 });
    if (result.exitCode !== 0)
      throw new Error(
        "Sandbox recovery failed: " +
          result.log.map((item) => item.text).join(""),
      );
    return result.log
      .filter((item) => item.type === "stdout")
      .map((item) => item.text)
      .join("")
      .trim();
  };
  for (const resource of ["container", "image"] as const) {
    const filter =
      resource === "container" ?
        "name=^/prostgles-sandbox-"
      : "reference=prostgles-sandbox-*";
    const ids = await run([
      resource,
      "ls",
      "-aq",
      "--no-trunc",
      "--filter",
      filter,
      "--filter",
      "label=" + brokerSandboxLabel,
    ]);
    if (ids)
      await run([
        resource,
        "rm",
        ...(resource === "container" ? ["-f", "-v"] : []),
        ...new Set(ids.split("\n")),
      ]);
  }
};
