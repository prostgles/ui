import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import {
  grantsSQL,
  validateSQLGrant,
} from "@src/connectionPublish/canGrantSQL";
import { sqlGrantFilter } from "@src/publish/getAllowedConnectionsFilter";
import type { TableHooks } from "prostgles-server";

/* A rule can be edited in place or linked to a different connection. */
export const accessControlTableHooks = {
  access_control: {
    afterEach: [
      {
        commands: { update: 1 },
        changedFields: ["dbPermissions"],
        validate: async ({ row, dbx }) => {
          if (!grantsSQL(row.dbPermissions)) {
            return;
          }
          const connections = await dbx.connections.find({
            $existsJoined: {
              access_control_connections: { access_control_id: row.id },
            },
          });
          for (const connection of connections) {
            await validateSQLGrant(connection);
          }
        },
      },
    ],
  },
  access_control_connections: {
    afterEach: [
      {
        commands: { insert: 1, update: 1 },
        validate: async ({ row, dbx }) => {
          const connection = await dbx.connections.findOne({
            id: row.connection_id,
            $existsJoined: {
              path: ["access_control_connections", "access_control"],
              filter: { id: row.access_control_id, ...sqlGrantFilter },
            },
          });
          if (connection) {
            await validateSQLGrant(connection);
          }
        },
      },
    ],
  },
} satisfies TableHooks<DBGeneratedSchema>;
