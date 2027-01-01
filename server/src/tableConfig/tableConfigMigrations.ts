import { CONNECTION_UUID_PATTERN } from "@common/constants";
import {
  migrateColumnConfig,
  type MigratableColumn,
} from "./migrateColumnConfig";
import type { TableConfigMigrations } from "prostgles-server/dist/ProstglesTypes";
import type { DBSConnectionInfo } from "../electronConfig";

export const getTableConfigMigrations = (stateConnection: DBSConnectionInfo) =>
  ({
    silentFail: false,
    version: 14,
    onMigrate: async ({ db, oldVersion }) => {
      console.warn("Migrating from version: ", oldVersion);

      if (oldVersion !== undefined && oldVersion < 14) {
        const chatsWithoutConnectionQuery =
          "SELECT id, user_id, name FROM llm_chats WHERE connection_id IS NULL";
        if (await db.oneOrNone(`${chatsWithoutConnectionQuery} LIMIT 1`)) {
          throw new Error(
            `Cannot upgrade. Assign a valid connection_id to each chat returned by this state database query, then restart.\n${chatsWithoutConnectionQuery}`,
          );
        }
      }

      if (oldVersion !== undefined && oldVersion < 13) {
        /* Replace tool IDs with names, discard mismatched grants and expire
         * requests that predate configuration checks. */
        const legacyToolId = await db.oneOrNone<{}>(`
          SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'llm_chats_allowed_mcp_tools'
            AND column_name = 'tool_id'
        `);
        if (legacyToolId) {
          await db.none(`
            ALTER TABLE llm_chats_allowed_mcp_tools ADD COLUMN tool_name TEXT;
            UPDATE llm_chats_allowed_mcp_tools AS grant_row
            SET tool_name = tool.name
            FROM mcp_server_tools AS tool
            WHERE tool.id = grant_row.tool_id AND tool.server_name = grant_row.server_name;

            DELETE FROM llm_chats_allowed_mcp_tools AS grant_row
            WHERE tool_name IS NULL OR (server_config_id IS NOT NULL AND NOT EXISTS (
              SELECT FROM mcp_server_configs
              WHERE id = grant_row.server_config_id AND server_name = grant_row.server_name
            ));
            ALTER TABLE llm_chats_allowed_mcp_tools
              ALTER COLUMN tool_name SET NOT NULL, DROP COLUMN tool_id;
            ALTER TABLE mcp_server_tools DROP COLUMN id;
            ALTER TABLE mcp_server_tools
              ADD CONSTRAINT mcp_server_tools_pkey PRIMARY KEY USING INDEX unique_server_name_tool_name;

            UPDATE mcp_tool_approval_requests SET response = 'timed-out', updated = NOW()
            WHERE response IS NULL;
          `);
        }
      }

      if (oldVersion !== undefined && oldVersion < 12) {
        await db.none(`
          DO $$
          DECLARE
            connection_row RECORD;
          BEGIN
            LOCK TABLE connections IN SHARE ROW EXCLUSIVE MODE;
            FOR connection_row IN
              SELECT id, name FROM (
                SELECT id, name, row_number() OVER (PARTITION BY name ORDER BY created, id) AS ordinal
                FROM connections
              ) ranked WHERE ordinal > 1 ORDER BY name, ordinal
            LOOP
              UPDATE connections SET name = available_connection_name(connection_row.name) WHERE id = connection_row.id;
            END LOOP;
            FOR connection_row IN
              SELECT id, name FROM connections
              WHERE NULLIF(url_path, '') IS NULL
                 OR (url_path ~ '${CONNECTION_UUID_PATTERN.source}' AND url_path <> id::text)
              ORDER BY created, id
            LOOP
              UPDATE connections SET url_path = available_connection_slug(connection_row.name, connection_row.id, '${CONNECTION_UUID_PATTERN.source}')
              WHERE id = connection_row.id;
            END LOOP;
          END $$;
        `);
      }

      if (oldVersion !== undefined && oldVersion < 11) {
        const workflowRunColumn = await db.oneOrNone(`
          SELECT column_name FROM information_schema.columns
          WHERE table_schema = current_schema()
            AND table_name = 'llm_chats'
            AND column_name = 'workflow_run_id'
        `);
        if (workflowRunColumn) {
          await db.none(`
            ALTER TABLE llm_chats
              RENAME COLUMN workflow_run_id TO parent_agentic_workflow_run_id;
            ALTER INDEX IF EXISTS llm_chats_workflow_run_id
              RENAME TO llm_chats_parent_agentic_workflow_run_id;
          `);
        }
      }

      if (oldVersion !== undefined && oldVersion < 8) {
        await db.none(`
          UPDATE windows SET filter = '[]'::jsonb
          WHERE filter IS NULL OR filter = 'null'::jsonb
        `);
      }
      if (oldVersion !== undefined && oldVersion < 7) {
        const windows = await db.any<{
          id: string;
          columns: MigratableColumn[];
        }>(
          `SELECT id, columns FROM windows WHERE jsonb_typeof(columns) = 'array'`,
        );
        for (const window of windows) {
          const columns = window.columns.map((column) =>
            migrateColumnConfig(column),
          );
          if (
            columns.some((column, index) => column !== window.columns[index])
          ) {
            await db.none(
              `UPDATE windows SET columns = $1::jsonb WHERE id = $2`,
              [JSON.stringify(columns), window.id],
            );
          }
        }
      }
      if (oldVersion === 3) {
        await db.any(`
          UPDATE login_attempts 
            SET ip_address_remote = COALESCE(ip_address_remote, ''),
              user_agent = COALESCE(user_agent, ''),
              x_real_ip = COALESCE(x_real_ip, '')
          WHERE ip_address_remote IS NULL 
          OR user_agent IS NULL 
          OR x_real_ip IS NULL
        `);
      } else if (oldVersion === 4) {
        await db.any(`
          UPDATE llm_messages
          SET message = jsonb_build_array(jsonb_build_object('type', 'text', 'text', message)) 
          WHERE message IS NOT NULL
        `);
      }

      if (oldVersion !== undefined && oldVersion < 6) {
        await db.any(
          `
          WITH current_state_connection AS (
            SELECT id
            FROM connections
            WHERE is_state_db = TRUE
              AND db_name = COALESCE(\${db_name}, 'postgres')
              AND db_host = COALESCE(\${db_host}, 'localhost')
              AND db_port = COALESCE(\${db_port}, 5432)
              AND db_user = COALESCE(\${db_user}, 'postgres')
            ORDER BY created, id
            LIMIT 1
          )
          UPDATE connections
          SET is_state_db = FALSE, port = NULL
          WHERE is_state_db = TRUE
            AND id IS DISTINCT FROM (SELECT id FROM current_state_connection)
        `,
          stateConnection,
        );
      }
    },
  }) satisfies TableConfigMigrations;
