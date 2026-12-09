import { envNames } from "@common/envNames";
import { request } from "node:http";
import { createInterface } from "node:readline";
import type {
  ExecutionResult,
  ProcessLog,
} from "../McpHub/DockerSandbox/executeDockerCommand";
import type { createContainer } from "../McpHub/DockerSandbox/createContainer";

export const brokerSocket = process.env[envNames.brokerSocket];
export const defaultBrokerSocket = "/run/prostgles-broker/control.sock";
export type SandboxJob = Pick<
  Parameters<typeof createContainer>[1],
  | "files"
  | "networkMode"
  | "environment"
  | "timeout"
  | "cpus"
  | "memory"
  | "volumes"
>;
type ServiceRequest = { service: string; options: Record<string, string> };
export type BrokerOperations = {
  sandbox: [SandboxJob, Awaited<ReturnType<typeof createContainer>>];
  build: [ServiceRequest, ExecutionResult];
  run: [ServiceRequest, ExecutionResult];
  stop: [{ service: string }, void];
};

export type BrokerMessage<T> =
  { error: string } | { result: T } | { log: ProcessLog };

export const callBroker = <K extends keyof BrokerOperations>(
  operation: K,
  params: BrokerOperations[K][0],
  signal?: AbortSignal,
  onLogs?: (logs: ProcessLog[]) => void,
): Promise<BrokerOperations[K][1]> =>
  new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath: brokerSocket,
        method: "POST",
        path: "/" + operation,
        signal,
      },
      (res) => {
        const read = async () => {
          const logs: ProcessLog[] = [];
          for await (const line of createInterface({
            input: res,
            crlfDelay: Infinity,
          })) {
            const message = JSON.parse(line) as BrokerMessage<
              BrokerOperations[K][1]
            >;
            if ("error" in message) throw new Error(message.error);
            if ("result" in message) return resolve(message.result);
            logs.push(message.log);
            if (logs.length > 128) logs.shift();
            onLogs?.(logs);
          }
          throw new Error(
            "Docker broker disconnected before completing the operation",
          );
        };
        void read().catch(reject);
      },
    );
    req.on("error", reject);
    req.end(JSON.stringify(params));
  });
