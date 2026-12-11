import { mdiSync } from "@mdi/js";
import { includes } from "prostgles-types";
import React from "react";
import type { Prgl } from "../../App";
import Btn from "@components/Btn";
import { FlexCol } from "@components/Flex";
import PopupMenu from "@components/PopupMenu";
import { SwitchToggle } from "@components/SwitchToggle";
import {
  USER_SYNC_COLUMNS,
  USER_SYNC_FORBIDDEN_COLUMNS,
  USER_SYNC_REQUIRED_COLUMNS,
} from "@common/userSync";

export const UserSyncConfig = ({ databaseId, dbs, dbsTables }: Prgl) => {
  const { data: dbConf } = dbs.database_configs.useSubscribeOne({
    id: databaseId,
  });
  const syncColumns = dbsTables
    .find((table) => table.name === "users")
    ?.columns.filter(({ name }) => includes(USER_SYNC_COLUMNS, name));

  return (
    <PopupMenu
      title="Sync users"
      positioning="beneath-center"
      button={
        <Btn
          iconPath={mdiSync}
          color={dbConf?.sync_users ? "action" : undefined}
          variant={"faded"}
        >
          Sync users...
        </Btn>
      }
      clickCatchStyle={{ opacity: 1 }}
      render={() => (
        <FlexCol>
          <p className="ta-start">
            When enabled, all users with access rights to this database will be
            upserted from the state database to the "users" table from this
            database. Without a <code>tableConfig.users</code> definition,
            Prostgles creates or updates the columns below and their{" "}
            <code>user_statuses</code> and <code>user_types</code> lookups.
            Custom types sync when they have a grant for this database.
            <br></br>
            Only columns that match the "users" table columns by name and data
            type will be upserted. User sync requires the destination table to
            omit <code>{USER_SYNC_FORBIDDEN_COLUMNS.join(", ")}</code>. Sync
            deletes local users who lose access or whose accounts were deleted,
            following the database's foreign-key rules. If deletion is blocked,
            their local status becomes "disabled".
          </p>
          <ul aria-label="User sync columns" className="ta-start">
            {syncColumns?.map(({ name, udt_name }) => (
              <li key={name}>
                <code>{`${name} ${udt_name}`}</code>
                {includes(USER_SYNC_REQUIRED_COLUMNS, name) && " (required)"}
              </li>
            ))}
          </ul>
          <SwitchToggle
            checked={dbConf?.sync_users ?? false}
            label="Sync users"
            onChange={async (sync_users) => {
              await dbs.database_configs.update(
                { id: databaseId },
                { sync_users },
              );
            }}
          />
        </FlexCol>
      )}
      footerButtons={[{ label: "Close", onClickClose: true, variant: "faded" }]}
    />
  );
};
