import { USER_TYPES } from "@common/authTypesAndConstants";
import { DOCKER_USER_AGENT } from "@common/OAuthUtils";
import { upsertSession } from "@src/authConfig/upsertSession";
import type { DBS } from "@src/index";
import { randomBytes } from "crypto";
import { createContainer } from "./createContainer";
import {
  dockerContainerAuthRegistry,
  type ContainerProxyContext,
} from "./dockerMCPServerProxy/dockerContainerAuthRegistry";
import { getOrCreateDockerMCPServerProxy } from "./dockerMCPServerProxy/dockerMCPServerProxy";
import type { ProcessLog } from "./executeDockerCommand";

export const DOCKER_MCP_ENDPOINT_ENV_VAR = "DOCKER_MCP_ENDPOINT";
export const runContainerWithProxyAccess = async (
  dbs: DBS,
  {
    user_id,
    requestHandlers,
    mcpToolsScope,
    jobRunId,
  }: {
    user_id: string;
  } & Pick<
    ContainerProxyContext,
    "requestHandlers" | "mcpToolsScope" | "jobRunId"
  >,
  args: Parameters<typeof createContainer>[1],
  onLogs?: (logs: ProcessLog[]) => void,
) => {
  const user = await dbs.users.findOne({ id: user_id });
  if (!user) {
    throw new Error(`User with id ${user_id} not found`);
  }
  if (args.networkMode === "host" && user.type !== USER_TYPES.ADMIN) {
    throw new Error("Only admins can use host network mode");
  }
  const proxy = await getOrCreateDockerMCPServerProxy();
  const database_config = await dbs.database_configs.findOne({
    $existsJoined: { connections: { is_state_db: true } },
  });
  if (!database_config) {
    throw new Error("No database_config found for state db connection");
  }
  const tokenForMCP = await upsertSession({
    db: dbs,
    ip: "127.0.0.1",
    user,
    user_agent: DOCKER_USER_AGENT,
    database_config,
  });
  const sid_token = tokenForMCP.sid;
  if (!sid_token) {
    throw new Error("Failed to create session for Docker MCP");
  }

  const npmVars = {
    /** Speed things up */
    NPM_CONFIG_AUDIT: "false",
    NPM_CONFIG_UPDATE_NOTIFIER: "false",
    NPM_CONFIG_FETCH_RETRIES: "0",
    NPM_CONFIG_FETCH_TIMEOUT: "15000",
    NO_UPDATE_NOTIFIER: "1",
    FORCE_COLOR: "1",
  };

  const secret = randomBytes(32).toString("base64url");
  const containerResult =
    await dockerContainerAuthRegistry.runContainerWithAuth(
      {
        mcpToolsScope,
        sid_token,
        requestHandlers,
        secret,
        user,
        timestamp: new Date(),
        jobRunId,
      },
      (containerName) => {
        const argsWithEnv: typeof args = {
          ...args,
          environment: {
            ...npmVars,
            ...args.environment,
            [DOCKER_MCP_ENDPOINT_ENV_VAR]:
              proxy.getBaseUrl(args.networkMode ?? "bridge") +
              "/mcp-proxy/" +
              secret,
          },
          buildEnvironment: npmVars,
        };
        return createContainer(containerName, argsWithEnv, onLogs);
      },
    );

  /** Cleanup pending tool requests */
  if (mcpToolsScope) {
    await dbs.mcp_tool_approval_requests.update(
      {
        chat_id: mcpToolsScope.chat.id,
        response: null,
      },
      { response: "timed-out", updated: new Date() },
    );
  }

  return containerResult;
};
