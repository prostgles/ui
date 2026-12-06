import type { TableConfig } from "prostgles-server";
import { fromEntries } from "prostgles-types";
import type { DatabaseConfigs, DBS } from "..";
import { syncedUserColumns } from "../tableConfig/tableConfigUsers";
import { getGrantedUserTypes, getUserSyncLookups } from "./getUserSyncLookups";

export const applyUserSyncTableConfig = async ({
  dbs,
  tableConfig,
  databaseConfig,
  stateDatabaseId,
}: {
  dbs: DBS;
  tableConfig: TableConfig | undefined;
  databaseConfig: Pick<DatabaseConfigs, "id" | "sync_users">;
  stateDatabaseId: DatabaseConfigs["id"];
}): Promise<TableConfig | undefined> => {
  if (!databaseConfig.sync_users || databaseConfig.id === stateDatabaseId)
    return tableConfig;

  const { users, ...otherTables } = tableConfig ?? {};
  const readOnly = { insert: false, update: false, delete: false } as const;
  const tablesWithUsers = {
    users: {
      ...(users ?? { columns: syncedUserColumns }),
      publishRestrictions: { ...users?.publishRestrictions, ...readOnly },
    },
    ...otherTables,
  } satisfies TableConfig;
  if (users) return tablesWithUsers;

  const grants = await getGrantedUserTypes(dbs, databaseConfig.id);
  const { statuses, types } = await getUserSyncLookups(dbs, grants);
  return {
    user_statuses: {
      isLookupTable: {
        values: fromEntries(statuses.map(({ id }) => [id, {}])),
      },
      publishRestrictions: readOnly,
    },
    user_types: {
      isLookupTable: {
        values: fromEntries(
          types.map(({ id, description }) => [id, { description }]),
        ),
      },
      publishRestrictions: readOnly,
    },
    ...tablesWithUsers,
  };
};
