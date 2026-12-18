import type { DBSSchema } from "@common/publishUtils";
import pgPromise from "pg-promise";
import type { DBorTx } from "prostgles-server/dist/Prostgles";

export const deleteStaleUserSyncRows = (
  project: DBorTx,
  table: keyof Pick<DBSSchema, "users" | "user_types" | "user_statuses">,
  keepIds: string[],
) => {
  const disableBlockedUser =
    table === "users" ?
      "UPDATE users SET status = $3 WHERE id = stale_id AND status IS DISTINCT FROM $3;"
    : "";
  /* Each delete gets a savepoint so one blocked row cannot roll back the others. */
  const block = pgPromise.as.format(
    `DECLARE stale_id $1:name.id%TYPE;
     BEGIN
       SET CONSTRAINTS ALL IMMEDIATE;
       FOR stale_id IN SELECT id FROM $1:name WHERE id::text <> ALL($2::text[]) ORDER BY id LOOP
         BEGIN
           DELETE FROM $1:name WHERE id = stale_id;
           IF FOUND THEN CONTINUE; END IF;
         EXCEPTION WHEN integrity_constraint_violation OR raise_exception OR insufficient_privilege THEN NULL;
         END;
         ${disableBlockedUser}
       END LOOP;
     END`,
    [table, keepIds, "disabled" satisfies DBSSchema["users"]["status"]],
  );
  return project.none("DO $1", [block]);
};
