import { runContainerWithProxyAccess } from "@src/McpHub/DockerSandbox/runContainerWithProxyAccess";
import type { McpCallContext } from "../../ProstglesMCPServerTypes";
import type { CreateContainerParams } from "./schemas/getContainerToolSchemas";
import { getSerialisableError } from "prostgles-types";
import { validateUserInput } from "./agenticWorkflow/definitionValidation/validateUserInput";
import { USER_INPUT_VALUE_ENV_VARIABLE_NAME } from "@common/mcp/runCodeInSandboxSchema";
import { connectionManager } from "@src/index";
import { validateUserInputDefinitions } from "./agenticWorkflow/definitionValidation/validateUserInputDefinitions";

const aborters = new Map<number, AbortController>();
export const stopContainer = (containerId: number) => {
  const aborter = aborters.get(containerId);
  if (!aborter) {
    throw new Error(`No running container found with id ${containerId}`);
  }
  aborter.abort();
  aborters.delete(containerId);
};

export const runCodeInSandboxContainer = async (
  args: CreateContainerParams,
  {
    user_id,
    chat,
    dbs,
    toolUseId,
    messageId,
    connection_id,
    jobRunId,
  }: McpCallContext,
) => {
  if (!toolUseId) {
    throw new Error("toolUseId is required");
  }

  const activeConnection = connectionManager.getActiveConnection(connection_id);
  const tables = activeConnection.prgl.getSchema();

  if (args.userInput) {
    validateUserInputDefinitions(tables, args.userInput);
  }

  const userInputValidation =
    args.userInput &&
    (await validateUserInput(args.userInputValue ?? {}, args.userInput, {
      connectionId: connection_id,
      userId: user_id,
    }));
  if (userInputValidation?.isValid === false) {
    throw new Error(userInputValidation.error);
  }

  await dbs.docker_containers.delete({
    chat_id: chat.id,
    tool_use_id: toolUseId,
  });
  const container = await dbs.docker_containers.insert(
    {
      user_id,
      chat_id: chat.id,
      configuration: args,
      state: {
        status: "stopped",
      },
      log: [],
      user_input_value: {},
      tool_use_id: toolUseId,
    },
    { returning: { id: 1 } },
  );
  const aborter = new AbortController();
  aborters.set(container.id, aborter);
  let pendingLogUpdates = Promise.resolve();

  const res = await runContainerWithProxyAccess(
    dbs,
    {
      user_id,
      mcpToolsScope: {
        messageId,
        chat,
      },
      jobRunId,
    },
    {
      ...args,
      environment: {
        ...args.environment,
        [USER_INPUT_VALUE_ENV_VARIABLE_NAME]: JSON.stringify(
          !userInputValidation?.isValid ? {} : userInputValidation.value,
        ),
      },
      networkMode: args.networkMode || "bridge-internal",
      signal: aborter.signal,
    },
    (logs) => {
      const logSnapshot = logs.map((log) => ({
        type: log.type,
        text: log.text,
      }));
      pendingLogUpdates = pendingLogUpdates.then(async () => {
        await dbs.docker_containers.update(
          { id: container.id },
          { log: logSnapshot },
        );
      });
      // Handle write failures when the queue is awaited below.
      void pendingLogUpdates.catch(() => {});
    },
  )
    .then(async (result) => {
      await pendingLogUpdates;
      return result;
    })
    .catch(async (e) => {
      await pendingLogUpdates.catch(() => {});
      await dbs.docker_containers.update(
        {
          id: container.id,
        },
        {
          state: {
            status: "error",
            message:
              e instanceof Error ?
                e.message
              : JSON.stringify(getSerialisableError(e)),
          },
          finished: new Date(),
        },
      );
      throw e;
    })
    .finally(() => {
      aborters.delete(container.id);
    });
  await dbs.docker_containers.update(
    {
      id: container.id,
    },
    {
      state:
        res.state === "finished" ?
          {
            status: "completed",
          }
        : {
            status: "error",
            message: res.state,
          },
      finished: new Date(),
    },
  );
  return res;
};
