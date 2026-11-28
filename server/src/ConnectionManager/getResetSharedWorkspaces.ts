import { USER_TYPES } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import type { DBS } from "@src/index";
import type { SchemaConfig } from "@src/schemaConfig";
import { statePrgl } from "@src/init/startProstgles";
import { loadGeneratedWorkspaces } from "@src/serverFunctions/loadGeneratedWorkspaces/loadGeneratedWorkspaces";
import type { ExecutionContext } from "prostgles-server";
import type { TableSchema } from "prostgles-types";

export const getResetSharedWorkspaces =
  ({
    dbs,
    connectionId,
    tables,
    workspaces,
    accessControl,
    getExecution,
  }: {
    dbs: DBS;
    connectionId: string;
    tables: TableSchema[];
    workspaces: SchemaConfig["workspaces"];
    accessControl: SchemaConfig["accessControl"];
    getExecution: () => ExecutionContext | undefined;
  }) =>
  async () => {
    const userId = getExecution()?.user?.id;
    const admin =
      userId &&
      (await dbs.users.findOne({
        id: userId,
        type: USER_TYPES.ADMIN,
        status: "active",
      }));
    if (!admin) throw new Error("Only admins can reset shared dashboards");
    if (!statePrgl) throw new Error("State database is not ready");
    const { withClientDbTx } = await statePrgl.getClientDBHandlers(
      { userId: admin.id },
      undefined,
    );
    const restored = await withClientDbTx(async (dbs) => {
      const restoredWorkspaces = await loadGeneratedWorkspaces(
        workspaces ?? [],
        {
          dbs,
          connectionId,
          tables,
          userId: admin.id,
          config: "reset-shared",
        },
      );
      for (const rule of accessControl ?? []) {
        const workspaceNames =
          rule.dbsPermissions?.viewPublishedWorkspaces?.workspaceNames;
        const restoredWorkspaceIds = restoredWorkspaces
          .filter(({ name }) => workspaceNames?.includes(name))
          .map(({ id }) => id);
        if (!restoredWorkspaceIds.length) continue;
        const sharedRules = await dbs.access_control.find({
          $and: [
            {
              $existsJoined: {
                access_control_connections: { connection_id: connectionId },
              },
            },
            {
              $existsJoined: {
                access_control_user_types: {
                  user_type: {
                    $in: rule.userTypes as DBSSchema["user_types"]["id"][],
                  },
                },
              },
            },
          ],
        });
        for (const { id, dbsPermissions } of sharedRules) {
          const retainedWorkspaces = await dbs.workspaces.find(
            {
              id: {
                $in:
                  dbsPermissions?.viewPublishedWorkspaces?.workspaceIds ?? [],
              },
              published: true,
            },
            { select: { id: 1 } },
          );
          await dbs.access_control.update(
            { id },
            {
              dbsPermissions: {
                ...dbsPermissions,
                viewPublishedWorkspaces: {
                  workspaceIds: [
                    ...new Set([
                      ...retainedWorkspaces.map(({ id }) => id),
                      ...restoredWorkspaceIds,
                    ]),
                  ],
                },
              },
            },
          );
        }
      }
      return restoredWorkspaces;
    });
    return restored.map(({ id, name }) => ({ id, name }));
  };
