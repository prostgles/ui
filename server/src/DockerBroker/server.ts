import { chmodSync, rmSync, statSync } from "node:fs";
import { json } from "node:stream/consumers";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { getJSONBSchemaValidationError } from "prostgles-types";
import { defaultBrokerSocket, type BrokerMessage } from "./client";
import { cleanInterruptedSandboxes, runBrokerSandbox } from "./sandbox";
import { manageService } from "./service";
import { initializeDockerRuntime, NOBODY_UID_AND_GID } from "../dockerRuntime";
import type { ProcessLog } from "../McpHub/DockerSandbox/executeDockerCommand";

initializeDockerRuntime();

const serviceFields = {
  service: "string",
  options: { record: { values: "string" }, optional: true },
} as const;
const send = (res: ServerResponse, message: BrokerMessage<unknown>) => {
  if (!res.destroyed) res.write(JSON.stringify(message) + "\n");
};
const handleRequest = async (req: IncomingMessage, res: ServerResponse) => {
  const aborter = new AbortController();
  res.once("close", () => aborter.abort());
  try {
    if (req.method !== "POST") {
      throw new Error("Expected POST");
    }
    await recovery;
    const body: unknown = await json(req);
    const onLogs = (logs: ProcessLog[]) => {
      const log = logs.at(-1);
      if (log) send(res, { log });
    };
    let result;
    if (req.url === "/sandbox") {
      result = await runBrokerSandbox(body, aborter.signal, onLogs);
    } else {
      const action = req.url?.slice(1);
      if (action !== "build" && action !== "run" && action !== "stop") {
        throw new Error("Unknown broker operation");
      }
      const { data } = getJSONBSchemaValidationError(
        { type: serviceFields },
        body,
      );
      if (!data) throw new Error("Invalid service request");
      const { service, options = {} } = data;
      result = await manageService(
        action,
        service,
        options,
        aborter.signal,
        onLogs,
      );
    }
    send(res, { result: result ?? null });
  } catch (error) {
    send(res, {
      error: error instanceof Error ? error.message : "Invalid broker request",
    });
  } finally {
    res.end();
  }
};
const server = createServer((req, res) => {
  void handleRequest(req, res);
});
let recovery: Promise<void>;
rmSync(defaultBrokerSocket, { force: true });
server.listen(defaultBrokerSocket, () => {
  chmodSync(defaultBrokerSocket, 0o600);
  const { gid } = statSync("/var/run/docker.sock");
  process.setgroups!([gid]);
  process.setgid!(NOBODY_UID_AND_GID);
  process.setuid!(NOBODY_UID_AND_GID);
  recovery = cleanInterruptedSandboxes();
  void recovery.catch((error) => {
    console.error(error);
    process.exit(1);
  });
});

process.once("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
});
