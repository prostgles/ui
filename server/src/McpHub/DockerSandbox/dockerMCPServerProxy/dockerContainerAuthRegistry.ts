import type { DBSSchema } from "@common/publishUtils";
import { randomUUID } from "crypto";
import type e from "express";
import type { RequestHandler } from "express";
import type { MaybePromise } from "prostgles-types";
export const DOCKER_CONTAINER_NAME_PREFIX = "prostgles-docker-mcp-sandbox";

export type DbPermissions = {
  db_data_permissions: DBSSchema["llm_chats"]["db_data_permissions"];
  connection_id: string;
};

export type McpProxyRequestContext = Omit<
  ContainerProxyContext,
  "requestHandlers"
> & {
  httpReq: e.Request;
  res: e.Response;
  timestamp: Date;
};
export type DockerMCPServerProxyHandler = (
  authContext: McpProxyRequestContext,
  ...args: Parameters<RequestHandler>
) => MaybePromise<void>;

export type ContainerProxyContext = {
  /**
   * If present, this will enable the container to access MCP tools allowed for the chat.
   * messageId identifies the originating message, if the container was started from a chat.
   */
  mcpToolsScope:
    | undefined
    | {
        chat: DBSSchema["llm_chats"];
        messageId: DBSSchema["llm_messages"]["id"] | undefined;
      };

  user: DBSSchema["users"];
  jobRunId: string | undefined;
  sid_token: string;
  secret: string;
  requestHandlers?: Record<
    string,
    {
      method: "POST" | "GET";
      handler: DockerMCPServerProxyHandler;
    }
  >;
  timestamp: Date;
};

const containers = new Map<string, ContainerProxyContext>();

const runContainerWithAuth = <T>(
  info: ContainerProxyContext,
  runContainer: (name: string) => Promise<T>,
): Promise<T> => {
  const name = `${DOCKER_CONTAINER_NAME_PREFIX}-${Date.now()}-${randomUUID()}`;
  if (containers.has(name)) {
    throw new Error(`Container with name ${name} already exists`);
  }
  containers.set(name, info);

  return runContainer(name).finally(() => {
    containers.delete(name);
  });
};

const getContainerFromSecret = (
  secret: string,
): ContainerProxyContext | undefined => {
  return Array.from(containers.values()).find((c) => c.secret === secret);
};

export const dockerContainerAuthRegistry = {
  runContainerWithAuth,
  getContainerFromSecret,
};
