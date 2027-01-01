import { InfoRow } from "@components/InfoRow";
import { LabeledRow } from "@components/LabeledRow";
import { SwitchToggle } from "@components/SwitchToggle";
import { usePromise } from "prostgles-client";
import React from "react";
import type { DBPermissionEditorProps } from "./PCustomTables";

export const PRunSQL = ({
  dbPermissions,
  onChange,
  prgl: { sql },
}: DBPermissionEditorProps<"Run SQL">) => {
  const roleInfo = usePromise(async () => {
    return (await sql?.(
      `
      SELECT r.rolname, r.rolsuper, r.rolinherit, r.rolcreaterole, r.rolcreatedb, r.rolcanlogin, r.rolconnlimit, r.rolvaliduntil, r.rolreplication, r.rolbypassrls
      FROM pg_catalog.pg_roles r
      WHERE r.rolname = current_user
      `,
      {},
      { returnType: "row" },
    )) as {
      rolname: string;
      rolsuper: boolean;
      rolinherit: boolean;
      rolcreaterole: boolean;
      rolcreatedb: boolean;
      rolcanlogin: boolean;
      rolconnlimit: number;
      rolvaliduntil: Date | null;
      rolreplication: boolean;
      rolbypassrls: boolean;
    };
  });

  return (
    <>
      <div className="PRunSQL my-1 ws-pre flex-col">
        <div className="flex-col gap-p5  my-2d">
          <InfoRow color="warning">
            {roleInfo?.rolsuper &&
              "This connection grants PostgreSQL superuser privileges. "}
            Run SQL requires a separate PostgreSQL cluster from the state
            database.
          </InfoRow>
          {!roleInfo?.rolsuper && (
            <LabeledRow label="PG Role Attributes" className="ws-wrap">
              {[
                roleInfo?.rolcreatedb && "CreateDB",
                roleInfo?.rolcreaterole && "CreateRole",
                roleInfo?.rolinherit && "Inherit",
                roleInfo?.rolbypassrls && "BypassRLS",
                roleInfo?.rolcanlogin && "Login",
                roleInfo?.rolvaliduntil &&
                  "Valid Until" + roleInfo.rolvaliduntil.toISOString(),
              ].filter((v) => v)}
            </LabeledRow>
          )}
        </div>
      </div>
      <SwitchToggle
        label="Run SQL"
        checked={!!dbPermissions.allowSQL}
        onChange={(allowSQL) => {
          onChange({
            type: "Run SQL",
            allowSQL,
          });
        }}
      />
    </>
  );
};
