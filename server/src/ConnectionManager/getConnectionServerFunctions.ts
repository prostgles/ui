import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import { getActionExecutionError } from "@common/resolveActionFunction";
import type { FunctionDefinitionWithDisplay } from "@src/cli/overrides/defineFunction";
import type { SUser } from "@src/authConfig/sessionUtils";
import type { ProstglesContext, SchemaConfig } from "@src/schemaConfig";
import {
  getConnectionInviteUserTypeFilter,
  getUserInviteFunctions,
  userInviteFunctions,
} from "@src/serverFunctions/userInviteFunctions";
import {
  defineJoin,
  getJobTableActions,
  type ServerFunctionGroup,
} from "prostgles-server";
import { getKeys } from "prostgles-types";
import type { DBS } from "..";
import { mergeDefinitions } from "../Plugins/mergeDefinitions";
import type { parsePlugins } from "../Plugins/parsePlugins";
import { modifyClientFunctionSchema } from "./modifyClientFunctionSchema";
import { getEvaledExports } from "./connectionManagerUtils";
import type { ConnectionHotReloadProperties } from "./getHotReloadConfigs";

type Args = {
  dbs: DBS;
  schemaConfig: SchemaConfig | undefined;
  syncUsers: DBSSchema["database_configs"]["sync_users"];
  connection: ConnectionHotReloadProperties;
};

type ConnectionFunctions = Record<
  string,
  {
    userFilter: ServerFunctionGroup["userFilter"];
    functions: Record<string, FunctionDefinitionWithDisplay>;
  }
>;

export const getConnectionServerFunctions = async ({
  schemaConfig,
  syncUsers,
  dbs,
  connection,
}: Args): Promise<ConnectionFunctions> => {
  const inviteUserTypes =
    syncUsers && !connection.is_state_db ?
      await dbs.user_types.find(
        {
          id: { $nin: [USER_TYPES.ADMIN, USER_TYPES.PUBLIC] },
          ...getConnectionInviteUserTypeFilter(connection.id),
        },
        {
          select: { id: 1 },
          returnType: "values",
          orderBy: { id: 1 },
          limit: null,
        },
      )
    : [];
  const connectionFunctions = await dbs.published_methods.find(
    {
      connection_id: connection.id,
    },
    {
      select: {
        "*": 1,
        user_types: defineJoin({
          $leftJoin: [
            "access_control_methods",
            "access_control",
            "access_control_user_types",
          ],
          select: { user_type: 1 },
        }),
      },
    },
  );
  const publishMethods: ConnectionFunctions = {};

  /** Combine all userFilter with admin into unique groups */
  connectionFunctions.forEach((m) => {
    const userTypesList = Array.from(
      new Set([USER_TYPES.ADMIN, ...m.user_types.map((r) => r.user_type)]),
    ).toSorted();
    const userFilter = {
      type: { $in: userTypesList },
    };
    const groupName = userTypesList.join(",");
    publishMethods[groupName] ??= {
      userFilter,
      functions: {},
    };
    const method = getEvaledExports<{
      run: (
        args: Record<string, unknown> | undefined,
        params: unknown,
      ) => Promise<unknown>;
    }>(m.run)!.run;
    publishMethods[groupName].functions[m.name] = {
      inputSchema: m.arguments.reduce((a, v) => ({ ...a, [v.name]: v }), {}),
      description: m.description,
      display: {
        defaultArgs: Object.fromEntries(
          m.arguments
            .filter((argument) => argument.defaultValue !== undefined)
            .map((argument) => [argument.name, argument.defaultValue]),
        ),
        ...(m.outputTable && { outputTable: m.outputTable }),
      },
      run: method,
    };
  });

  if (inviteUserTypes.length) {
    if (schemaConfig?.functions?.userInvites) {
      throw new Error(
        'Function group "userInvites" conflicts with built-in invitations',
      );
    }
    const { functions } = userInviteFunctions.userInvites;
    for (const functionName of getKeys(functions)) {
      if (
        Object.values(schemaConfig?.functions ?? {}).some(
          (group) => group.functions[functionName],
        ) ||
        connectionFunctions.some((method) => method.name === functionName)
      ) {
        throw new Error(
          `Function "${functionName}" conflicts with built-in invitations`,
        );
      }
    }
  }

  return {
    ...schemaConfig?.functions,
    /** Connection-managed functions retain precedence on name collisions. */
    ...publishMethods,
    ...(inviteUserTypes.length &&
      getUserInviteFunctions({
        dbs,
        id: connection.id,
        userTypes: inviteUserTypes,
      })),
  };
};

export const getConnectionFunctionConfig = ({
  connectionFunctions,
  functions,
  functionOptions,
  jobs,
  jobDisplays,
}: Pick<
  Awaited<ReturnType<typeof parsePlugins>>,
  "functions" | "jobs" | "jobDisplays"
> & {
  connectionFunctions: ConnectionFunctions;
  functionOptions: ConnectionHotReloadProperties["function_options"];
}) => {
  const merged =
    mergeDefinitions(connectionFunctions, functions, "Function group") ?? {};
  for (const group of Object.values(merged)) {
    for (const [name, method] of Object.entries<FunctionDefinitionWithDisplay>(
      group.functions,
    )) {
      const error = getActionExecutionError(method, {
        ...method.display?.action,
        ...functionOptions?.[name]?.action,
      });
      if (error) {
        throw new Error(`Function "${name}": ${error}`);
      }
    }
  }
  return {
    functions: getJobTableActions<void, SUser, ProstglesContext>({
      jobs,
      functions: merged,
    }),
    modifyClientFunctionSchema: modifyClientFunctionSchema(
      functionOptions,
      jobDisplays,
      jobs,
    ),
  };
};
