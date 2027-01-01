import { USER_TYPES } from "@common/authTypesAndConstants";
import type { ContextValue, DBSSchema } from "@common/publishUtils";
import { parseTableRules } from "@common/publishUtils";
import type {
  Publish,
  PublishAllTables,
  PublishContextValue,
  PublishObject,
} from "prostgles-server/dist/PublishParser/publishTypesAndUtils";
import { fromEntries, isDefined } from "prostgles-types";
import type { DB } from "prostgles-server";
import type { DBS } from "..";
import { canGrantSQL, grantsSQL } from "./canGrantSQL";
import type { SUser } from "../authConfig/sessionUtils";
import { getAccessRules } from "../ConnectionManager/startConnection";
import { SQL_GRANT } from "../publish/getAllowedConnectionsFilter";
import { publish } from "../publish/publish";

type Args = {
  db: DB;
  dbs: DBS;
  dbConf: DBSSchema["database_configs"];
  connection: Pick<DBSSchema["connections"], "id" | "is_state_db">;
};

export const getConnectionPublish = async ({
  db,
  dbs,
  dbConf,
  connection,
}: Args): Promise<Publish<void, SUser> | undefined> => {
  if (connection.is_state_db) {
    return publish as Publish<void, SUser>;
  }
  const connectionId = connection.id;
  const rules = await getAccessRules(dbs, dbConf.id, connectionId);

  /* Older SQL rules also grant full table access. Exclude unsafe grants on reload. */
  const hasSQLGrant = rules.some((rule) => grantsSQL(rule.dbPermissions));
  const allowSQL = hasSQLGrant && (await canGrantSQL(db));
  if (hasSQLGrant && !allowSQL) {
    console.warn(
      `Ignoring unsafe Run SQL access on connection ${connectionId} to protect the state database.`,
    );
  }
  const configuredRules = rules
    .map(({ dbPermissions, userTypes }) => {
      const userTypesList = userTypes.map(({ user_type }) => user_type);
      const publish = getPublishObjectFromDbPermissions(
        dbPermissions,
        allowSQL,
      );
      if (!userTypesList.length || !publish) {
        return undefined;
      }
      return {
        name:
          userTypesList
            .map((ut) => ut[0]?.toUpperCase() + ut.slice(1))
            .join("") + "Schema",
        userTypes: userTypesList,
        publish,
      };
    })
    .filter(isDefined);

  const adminRule = {
    name: "AdminSchema",
    userTypes: [USER_TYPES.ADMIN],
    publish: "*",
  } as const;

  return [...configuredRules, adminRule];
};

const getPublishObjectFromDbPermissions = (
  dbPermissions: DBSSchema["access_control"]["dbPermissions"],
  allowSQL: boolean,
): PublishObject | "*" | null | PublishAllTables => {
  if (dbPermissions.type === SQL_GRANT.type) {
    return allowSQL && grantsSQL(dbPermissions) ? "*" : null;
  }

  if (dbPermissions.type === "All views/tables") {
    const { allowAllTables } = dbPermissions;
    if (!allowAllTables.length) {
      return null;
    }

    return ["*", fromEntries(allowAllTables.map((action) => [action, true]))];
  }

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (dbPermissions.type === "Custom") {
    const publish = dbPermissions.customTables.reduce(
      (acc, { tableName, ...rule }) => {
        const parsedRule = parseTableRules(
          rule,
          undefined,
          toProstglesContextValue,
        );

        if (!parsedRule) return acc;

        const publishObject: PublishObject = {
          ...acc,
          [tableName]: parsedRule,
        };
        return publishObject;
      },
      {} as PublishObject,
    );

    return publish;
  }

  throw new Error(
    "Unsupported access control rule: " + JSON.stringify(dbPermissions),
  );
};

const toProstglesContextValue = (
  contextValue: ContextValue,
): PublishContextValue => ({ $prostglesContext: contextValue });
