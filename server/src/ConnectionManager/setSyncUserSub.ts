import { USER_SYNC_COLUMNS } from "@common/userSync";
import type { ConnectionManager } from "./ConnectionManager";
import { syncConnectionUsers } from "./syncConnectionUsers";

export function setSyncUserSub(this: ConnectionManager) {
  /* Config, access-control and connection startup callbacks can overlap. */
  this.userSyncSetup = this.userSyncSetup
    .then(async () => {
      const dbs = this.dbs;
      if (!dbs) return;
      const syncUsers = () => {
        this.userSyncWork = this.userSyncWork.then(async () => {
          for (const connectionId of this.prglConnections.keys()) {
            await this.withActiveConnection(connectionId, (connection) =>
              syncConnectionUsers(dbs, connection),
            ).catch((error: unknown) => {
              console.error(
                `User sync failed for connection ${connectionId}`,
                error,
              );
            });
          }
        });
      };
      if (!this.userSyncSubscriptions.length) {
        const options = { limit: null, throttle: 0 };
        try {
          this.userSyncSubscriptions.push(
            await dbs.users.subscribe(
              {},
              { ...options, select: [...USER_SYNC_COLUMNS] },
              syncUsers,
            ),
          );
          this.userSyncSubscriptions.push(
            await dbs.user_types.subscribe({}, options, syncUsers),
          );
          this.userSyncSubscriptions.push(
            await dbs.user_statuses.subscribe({}, options, syncUsers),
          );
        } catch (error) {
          await this.stopUserSyncSubscriptions();
          throw error;
        }
      } else {
        syncUsers();
      }
    })
    .catch((error: unknown) => {
      console.error("Could not subscribe to user sync tables", error);
    });
  return this.userSyncSetup;
}
