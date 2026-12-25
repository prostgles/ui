import { MANAGED_USER_TYPES } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import type { DatabaseConfigs, DBS } from "..";

export const getUserSyncLookups = async (
  dbs: DBS,
  grants: DBSSchema["user_types"]["id"][],
  projectTypeIds: DBSSchema["user_types"]["id"][] = [],
) => {
  const grantedTypeIds = [...MANAGED_USER_TYPES, ...grants];
  const [statuses, types] = await Promise.all([
    dbs.user_statuses.find({}, { select: { id: 1 }, limit: null }),
    dbs.user_types.find(
      { id: { $in: [...grantedTypeIds, ...projectTypeIds] } },
      { select: { id: 1, description: 1 }, limit: null },
    ),
  ]);
  return { types, statuses, grantedTypeIds };
};

export const getGrantedUserTypes = (
  dbs: DBS,
  databaseId: DatabaseConfigs["id"],
) =>
  dbs.access_control_user_types.find(
    {
      $existsJoined: {
        path: [
          "access_control",
          "access_control_connections",
          "connections",
          "database_configs",
        ],
        filter: { id: databaseId },
      },
    },
    { select: { user_type: 1 }, returnType: "values", limit: null },
  );
