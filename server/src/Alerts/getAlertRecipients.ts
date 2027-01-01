import type { DBHandlerServer } from "prostgles-server";
import type { TableHandlerForColumns } from "prostgles-types";
import type { DBS } from "..";
import type { AlertRule } from "./AlertTypes";

export const getAlertRecipients = async (
  dbs: DBS,
  dbo: DBHandlerServer,
  userFilter: AlertRule["userFilter"],
  hasLocalUsersTable: boolean,
) => {
  /* Config projects add user types beyond the state schema's generated enum. */
  const stateUsers = dbs.users as TableHandlerForColumns<{
    id: string;
    username: string;
    type: string;
    status: string;
  }>;
  const users = await stateUsers.find(
    { $and: [{ status: "active" }, userFilter] },
    { select: ["id"], limit: null },
  );
  if (!hasLocalUsersTable || !users.length) return users;
  const localUsers = dbo.users as
    TableHandlerForColumns<{ id: string; status: string }> | undefined;
  if (!localUsers) throw new Error('Expected a local "users" table');
  return localUsers.find(
    { id: { $in: users.map(({ id }) => id) }, status: "active" },
    { select: ["id"], limit: null },
  );
};
