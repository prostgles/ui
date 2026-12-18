import { USER_TYPES } from "@common/authTypesAndConstants";
import {
  USER_SYNC_COLUMNS,
  USER_SYNC_FORBIDDEN_COLUMNS,
  USER_SYNC_REQUIRED_COLUMNS,
} from "@common/userSync";
import type { DBSSchema } from "@common/publishUtils";
import { isEqual } from "prostgles-types";
import type { DBHandlerServer } from "prostgles-server";
import type { DBS } from "..";
import type { ConnectionManager } from "./ConnectionManager";
import { deleteStaleUserSyncRows } from "./deleteStaleUserSyncRows";
import { resolveDatabaseConfig } from "./getSchemaConfig";
import { getGrantedUserTypes, getUserSyncLookups } from "./getUserSyncLookups";

export const syncConnectionUsers = async (
  dbs: DBS,
  connection: ReturnType<ConnectionManager["getActiveConnection"]>,
) => {
  const storedConfig = await dbs.database_configs.findOne({
    id: connection.dbConf.id,
    // Never reconcile the state database, including connections aliasing it.
    $notExistsJoined: { connections: { is_state_db: true } },
  });
  if (!storedConfig) return;
  const { databaseConfig, schemaConfig } = resolveDatabaseConfig(storedConfig);
  if (!databaseConfig.sync_users) return;

  const database = connection.prgl.db as Pick<UserSyncDatabase, "tx"> & {
    users: UserSyncDatabase["users"] | undefined;
  };
  if (!database.users) throw new Error('User sync requires a "users" table');
  const destinationColumns = await database.users.getColumns();
  const forbiddenColumns = USER_SYNC_FORBIDDEN_COLUMNS.filter((name) =>
    destinationColumns.some((column) => column.name === name),
  );
  if (forbiddenColumns.length) {
    throw new Error(
      `User sync forbids these columns in the destination users table: ${forbiddenColumns.join(", ")}`,
    );
  }
  const sourceColumns = await dbs.users.getColumns();
  const syncColumns = USER_SYNC_COLUMNS.filter((name) => {
    const sourceColumn = sourceColumns.find((column) => column.name === name);
    return destinationColumns.some(
      (column) =>
        column.name === name &&
        column.insert &&
        column.update &&
        column.udt_name === sourceColumn?.udt_name,
    );
  });
  if (!USER_SYNC_REQUIRED_COLUMNS.every((name) => syncColumns.includes(name))) {
    throw new Error(
      "User sync requires writable id (uuid), last_updated (bigint) and status (text) columns",
    );
  }

  const grants = await getGrantedUserTypes(dbs, databaseConfig.id);
  const sourceUsers = await dbs.users.find(
    {
      type: { $in: [USER_TYPES.ADMIN, USER_TYPES.CONNECTION_ADMIN, ...grants] },
    },
    { select: [...syncColumns], limit: null, orderBy: { id: 1 } },
  );
  await database.tx(async (transaction, project) => {
    const customTables = schemaConfig?.tableConfig;
    const currentTypes =
      customTables?.users || customTables?.user_types ?
        []
      : await transaction.user_types.find({}, { limit: null });
    const lookups =
      customTables?.users ? undefined : (
        await getUserSyncLookups(
          dbs,
          grants,
          currentTypes.map(({ id }) => id),
        )
      );
    if (lookups && !customTables?.user_statuses) {
      await transaction.user_statuses.insertMany(lookups.statuses, {
        onConflict: "DoNothing",
      });
    }
    if (lookups && !customTables?.user_types) {
      const descriptions = new Map(
        currentTypes.map(({ id, description }) => [id, description]),
      );
      const changed = lookups.types.filter(
        ({ id, description }) => descriptions.get(id) !== description,
      );
      if (changed.length) {
        await transaction.user_types.insertMany(changed, {
          onConflict: { action: "DoUpdate", conflictColumns: ["id"] },
        });
      }
    }
    await deleteStaleUserSyncRows(
      project,
      "users",
      sourceUsers.map(({ id }) => id),
    );
    const destinationUsers = await transaction.users.find(
      {},
      { select: syncColumns, limit: null },
    );
    const destinationById = new Map(
      destinationUsers.map((user) => [user.id, user]),
    );
    const changedUsers = sourceUsers.filter(
      (user) => !isEqual(user, destinationById.get(user.id)),
    );
    for (let offset = 0; offset < changedUsers.length; offset += 1000) {
      await transaction.users.insertMany(
        changedUsers.slice(offset, offset + 1000),
        { onConflict: { action: "DoUpdate", conflictColumns: ["id"] } },
      );
    }
    if (lookups && !customTables?.user_types) {
      await deleteStaleUserSyncRows(
        project,
        "user_types",
        lookups.grantedTypeIds,
      );
    }
    if (lookups && !customTables?.user_statuses) {
      await deleteStaleUserSyncRows(
        project,
        "user_statuses",
        lookups.statuses.map(({ id }) => id),
      );
    }
  });
};

type UserSyncDatabase = DBHandlerServer<{
  user_statuses: { columns: DBSSchema["user_statuses"] };
  user_types: { columns: DBSSchema["user_types"] };
  users: {
    columns: Partial<DBSSchema["users"]> &
      Pick<DBSSchema["users"], (typeof USER_SYNC_REQUIRED_COLUMNS)[number]>;
  };
}>;
