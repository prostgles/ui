import { getConnectionPaths } from "@common/utils";
import { mdiDatabase } from "@mdi/js";
import React, { useState } from "react";
import { Select } from "@components/Select/Select";
import { t } from "../i18n/i18nUtils";
import type { DBS } from "./Dashboard/DBS";
import type { DBSSchema } from "@common/publishUtils";

type P = {
  dbs: DBS;
  connection: Pick<DBSSchema["connections"], "url_path">;
  location: "workspace" | "config";
};

export const ConnectionSelector = ({ connection, dbs, location }: P) => {
  const { data: connections } = dbs.connections.useFind(
    {},
    { orderBy: { created: false } },
  );
  const [isLoading, setIsLoading] = useState(false);
  return (
    <Select
      title={t.ConnectionSelector["Switch database"]}
      data-command="ConnectionSelector"
      fullOptions={(connections ?? []).map((c) => ({
        key: c.url_path,
        label: c.name || c.db_name || c.id,
        subLabel: !c.db_name ? undefined : getServerInfoStr(c, true),
      }))}
      noSearchLimit={3}
      onChange={(url_path) => {
        setIsLoading(true);
        const paths = getConnectionPaths({ url_path });
        window.location.href =
          (location === "workspace" ? paths.dashboard : paths.config) +
          window.location.search;
      }}
      value={connection.url_path}
      btnProps={{
        iconPath: mdiDatabase,
        iconPosition: "left",
        variant: "faded",
        loading: isLoading,
        style: {
          flex: 1,
          minWidth: 0,
          maxWidth: "fit-content",
        },
      }}
    />
  );
};

const getServerInfoStr = (c: DBSSchema["connections"], showuser = false) => {
  const userInfo = showuser && c.db_user ? `${c.db_user}@` : "";
  return `${userInfo}${c.db_host || "localhost"}:${c.db_port || "5432"}/${c.db_name}`;
};
