import { callBroker } from "../DockerBroker/client";
import { getDockerRuntime } from "../dockerRuntime";
import { executeDockerCommand } from "@src/McpHub/DockerSandbox/executeDockerCommand";
import type { ServiceManager } from "./ServiceManager";

export async function stopService(
  this: ServiceManager<Record<string, any>>,
  serviceName: string,
) {
  try {
    const service = this.getService(serviceName);
    if (service && "stop" in service) {
      service.stop();
    }
  } catch {}
  const { brokerSocket, getServiceNames } = getDockerRuntime();
  if (brokerSocket) {
    await callBroker("stop", { service: serviceName });
  } else {
    const { containerName } = getServiceNames(serviceName);
    await stopLocalService({ serviceName, containerName });
  }
  this.activeServices.delete(serviceName);
  this.onServiceLog(serviceName, []);
}

const stopLocalService = async ({
  serviceName,
  containerName,
}: {
  serviceName: string;
  containerName: string;
}) => {
  const stopResult = await executeDockerCommand(
    ["stop", "-t", "0", containerName],
    {
      timeout: 10_000,
    },
  );
  if (stopResult.state !== "close") {
    const containerListResult = await executeDockerCommand(
      ["container", "ls", "--all", "--format", "{{.Names}}"],
      { timeout: 10_000 },
    );
    const containerStillExists = containerListResult.log
      .filter(({ type }) => type === "stdout")
      .map(({ text }) => text)
      .join("")
      .split("\n")
      .some((name) => name.trim() === containerName);
    if (containerListResult.state !== "close" || containerStillExists) {
      const stopLogs = stopResult.log
        .map(({ text }) => text)
        .join("")
        .trim();
      throw new Error(
        `Failed to stop service ${serviceName} (${stopResult.state}): ${stopLogs}`,
        { cause: stopResult },
      );
    }
  }
};
