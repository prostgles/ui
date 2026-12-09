import { brokerSocket, callBroker } from "../DockerBroker/client";
import { runServiceContainer } from "./serviceDockerCommands";
import {
  executeDockerCommand,
  type ExecutionResult,
  type ProcessLog,
} from "@src/McpHub/DockerSandbox/executeDockerCommand";
import { tout } from "@src/utils/tout";
import { spawn } from "child_process";
import type { ServiceManager } from "./ServiceManager";
import {
  type OnServiceLogs,
  type RunningServiceInstance,
  type ServiceInstance,
} from "./ServiceManagerTypes";
import { getSelectedConfigEnvs } from "./getSelectedConfigEnvs";
import { getServiceEndpoints } from "./getServiceEndpoints";
import { resolveBinary } from "./resolveBinary";
import {
  getServiceDockerResources,
  DEFAULT_DOCKER_NETWORK_NAME,
} from "@src/dockerRuntime";

const STOPPED_REASON = "stopped";
const PORT_DISCOVERY_TIMEOUT_MS = 15_000;
export async function startService(
  this: ServiceManager,
  serviceName: string,
  onLogs: OnServiceLogs,
): Promise<Extract<ServiceInstance, { status: "running" }>> {
  const onLogsCombined: OnServiceLogs = (logs) => {
    onLogs(logs);
    this.onServiceLog(serviceName, logs);
  };
  console.log("starting Service " + serviceName);
  const { labelArgs } = this.getActiveService(serviceName, "building-done");

  const serviceConfig = this.services[serviceName];
  if (!serviceConfig) {
    throw new Error(`Service ${serviceName} not found in service registry`);
  }
  const abortController = new AbortController();
  let logs: ProcessLog[] = [];
  const getLogs = () => {
    return logs;
  };
  const stop = () => abortController.abort(STOPPED_REASON);
  const startingService = {
    getLogs,
    stop,
    status: "starting",
  } satisfies ServiceInstance;
  this.activeServices.set(serviceName, startingService);
  const isStarting = () =>
    !abortController.signal.aborted &&
    this.activeServices.get(serviceName) === startingService;
  const {
    containerName,
    networkName = brokerSocket ? DEFAULT_DOCKER_NETWORK_NAME : undefined,
  } = getServiceDockerResources(serviceName);

  const cleanup = () => {
    spawn(resolveBinary("docker"), ["stop", "-t", "0", containerName], {
      stdio: "ignore",
    });
  };
  if (!brokerSocket) {
    process.once("exit", cleanup);
    process.once("SIGINT", cleanup);
    process.once("SIGTERM", cleanup);
    process.once("uncaughtException", cleanup);
  }
  const {
    port,
    hostPort: preferredHostPort = port,
    healthCheck,
    endpoints,
  } = serviceConfig;
  const { env, gpus, options } = await getSelectedConfigEnvs(this, serviceName);

  const onStopped = (
    res: ExecutionResult | { type: "error"; error: unknown },
  ) => {
    const stopReason = "type" in res ? res.type : res.state;
    if ("log" in res) {
      logs = res.log;
    }
    const instance: ServiceInstance =
      abortController.signal.reason === STOPPED_REASON ?
        {
          status: "stopped",
        }
      : {
          status: "error",
          error: new Error(
            `Service ${serviceName} (container ${containerName}) stopped unexpectedly with state: ${stopReason}` +
              ("exitCode" in res ? `, exit code: ${res.exitCode}` : ""),
            { cause: "error" in res ? res.error : undefined },
          ),
        };
    this.activeServices.set(serviceName, instance);
    this.onServiceLog(serviceName, logs);
  };

  const onContainerLogs = (newLogs: ProcessLog[]) => {
    logs = newLogs;
    onLogsCombined(logs);
  };
  const runContainer = (hostPort: number | undefined) =>
    brokerSocket ?
      callBroker(
        "run",
        { service: serviceName, options },
        abortController.signal,
        onContainerLogs,
      )
    : runServiceContainer({
        serviceName,
        service: serviceConfig,
        hostPort,
        env,
        gpus,
        labelArgs,
        signal: abortController.signal,
        onLogs: onContainerLogs,
      });

  let baseUrl = networkName ? `http://${containerName}:${port}` : undefined;
  const containerStopped = runContainer(preferredHostPort)
    .then((result) => {
      if (
        !baseUrl &&
        preferredHostPort &&
        isStarting() &&
        isHostPortInUse(result)
      ) {
        logs = [];
        return runContainer(undefined);
      }
      return result;
    })
    .then(onStopped, (error: unknown) => onStopped({ type: "error", error }));

  if (!baseUrl) {
    try {
      baseUrl = await getPublishedServiceUrl(containerName, port, isStarting);
    } catch (portError) {
      if (isStarting()) {
        let error = portError;
        try {
          await this.stopService(serviceName);
        } catch (stopError) {
          error = new AggregateError(
            [portError, stopError],
            `${String(portError)}. Failed to stop ${containerName}`,
          );
        }
        await containerStopped;
        this.activeServices.set(serviceName, { status: "error", error });
        this.onServiceLog(serviceName, [
          ...logs,
          { type: "error", text: String(error) },
        ]);
        throw error;
      }
    }
  }

  const startingServiceLabel = `Starting service ${JSON.stringify(serviceName)}. `;
  while (baseUrl && isStarting()) {
    const clientIp = "127.0.0.1";
    const healthCheckResponse = await fetch(
      `${baseUrl}${healthCheck.endpoint}`,
      {
        method: healthCheck.method ?? "GET",
        headers: {
          "X-Forwarded-For": clientIp,
          "X-Real-IP": clientIp,
        },
        signal: AbortSignal.timeout(5_000),
      },
    ).catch(() => null);
    console.log(
      startingServiceLabel +
        "Healthcheck" +
        (healthCheckResponse?.ok ? " passed" : "..."),
    );
    if (healthCheckResponse?.ok) break;
    await tout(1000);
  }

  const serviceInstance = this.activeServices.get(serviceName);
  if (!baseUrl || !isStarting()) {
    const recentLogs = logs
      .slice(-100)
      .map(({ text }) => text)
      .join("")
      .slice(-8_000);
    const error = new Error(
      startingServiceLabel +
        "Healthcheck not finished. Service failed to start. Current status: " +
        serviceInstance?.status +
        (recentLogs ? `\nRecent container logs:\n${recentLogs}` : ""),
      {
        cause:
          serviceInstance?.status === "error" ?
            serviceInstance.error
          : undefined,
      },
    );
    throw error;
  }

  const runningService: RunningServiceInstance = {
    status: "running",
    getLogs,
    stop,
    endpoints: getServiceEndpoints({ serviceName, baseUrl, endpoints }),
  };

  this.activeServices.set(serviceName, runningService);
  this.onServiceLog(serviceName, logs);

  console.log("started Service " + serviceName);
  return runningService;
}

export const getContainerName = (serviceName: string) => {
  return getServiceDockerResources(serviceName).containerName;
};

const isHostPortInUse = (result: ExecutionResult) => {
  if (result.exitCode !== 125) return false;
  return getDockerOutput(result, "stderr")
    .split("\n")
    .some(
      (line) =>
        line.startsWith("docker:") &&
        (line.includes("port is already allocated") ||
          line.includes("address already in use") ||
          line.includes("Only one usage of each socket address")),
    );
};

const getPublishedServiceUrl = async (
  containerName: string,
  port: number,
  isStarting: () => boolean,
) => {
  const deadline = Date.now() + PORT_DISCOVERY_TIMEOUT_MS;
  let result: ExecutionResult;
  do {
    result = await executeDockerCommand(
      ["port", containerName, `${port}/tcp`],
      { timeout: Math.max(1, deadline - Date.now()) },
    );
    const address = getDockerOutput(result, "stdout");
    if (result.state === "close" && address) return `http://${address}`;
    const remainingMs = deadline - Date.now();
    if (remainingMs > 0) await tout(Math.min(1000, remainingMs));
    if (!isStarting()) return;
  } while (Date.now() < deadline);
  throw new Error(
    `Timed out resolving published port ${port}/tcp for ${containerName}: ${getDockerOutput(result, "stderr") || result.state}`,
    { cause: result },
  );
};

const getDockerOutput = (
  result: ExecutionResult,
  stream: "stdout" | "stderr",
) =>
  result.log
    .filter(({ type }) => type === stream)
    .map(({ text }) => text)
    .join("")
    .trim();
