import { tableOptionsJsonbSchema } from "@common/mcp/tableOptionsJsonbSchema";
import { functionOptionsJsonbSchema } from "@common/functionOptions";
import { CONNECTION_UUID_PATTERN } from "@common/constants";
import type { TableConfig } from "prostgles-server";
import { UNIQUE_DB_COLS } from "./tableConfigDatabaseConfig";

const UNIQUE_DB_FIELD_LIST = UNIQUE_DB_COLS.join(", ");

export const DB_SSL_ENUM = [
  "disable",
  "allow",
  "prefer",
  "require",
  "verify-ca",
  "verify-full",
] as const;

export const tableConfigConnections: TableConfig<{ en: 1 }> = {
  connections: {
    columns: {
      id: `UUID PRIMARY KEY DEFAULT gen_random_uuid()`,
      url_path: {
        sqlDefinition: `TEXT NOT NULL DEFAULT '' CHECK(url_path ~ '^[a-z_0-9-]+$')`,
        label: "Dashboard URL path",
        info: {
          hint: "Clear it to generate a path from the connection name. A UUID must match this connection’s ID.",
        },
      },
      port: {
        sqlDefinition: `INTEGER CHECK(port > 0 AND port < 65536)`,
        info: { hint: `Port override for Prostgles connection` },
      },
      web_app_directory: {
        sqlDefinition: `TEXT`,
        info: { hint: "Path to frontend assets directory for connection" },
      },
      web_app_templated: "BOOLEAN DEFAULT FALSE ",
      user_id: `UUID REFERENCES users(id) ON DELETE CASCADE`,
      name: `TEXT NOT NULL CHECK(LENGTH(name) > 0)`,
      db_name: `TEXT NOT NULL CHECK(LENGTH(db_name) > 0)`,
      db_host: `TEXT NOT NULL DEFAULT 'localhost'`,
      db_port: `INTEGER NOT NULL DEFAULT 5432`,
      db_user: `TEXT NOT NULL DEFAULT ''`,
      db_pass: `TEXT DEFAULT ''`,
      db_connection_timeout: `INTEGER CHECK(db_connection_timeout > 0)`,
      db_schema_filter: {
        jsonbSchema: {
          oneOf: [
            { record: { values: { enum: [1] } } },
            { record: { values: { enum: [0] } } },
          ],
        },
        nullable: true,
      },
      db_ssl: { enum: DB_SSL_ENUM, nullable: false, defaultValue: "disable" },
      ssl_certificate: { sqlDefinition: `TEXT` },
      ssl_client_certificate: { sqlDefinition: `TEXT` },
      ssl_client_certificate_key: { sqlDefinition: `TEXT` },
      ssl_reject_unauthorized: {
        sqlDefinition: `BOOLEAN`,
        info: {
          hint: `If true, the server certificate is verified against the list of supplied CAs. \nAn error event is emitted if verification fails`,
        },
      },
      db_conn: { sqlDefinition: `TEXT DEFAULT ''` },
      db_watch_schema: {
        sqlDefinition: `BOOLEAN DEFAULT TRUE`,
        info: {
          hint: `If true then changes to the database schema will be watched and updated in the dashboard`,
        },
      },
      disable_realtime: {
        sqlDefinition: `BOOLEAN DEFAULT FALSE`,
        info: {
          hint: `If true then subscriptions and syncs will not work. Used to ensure prostgles schema is not created and nothing is changed in the database`,
        },
      },
      prgl_url: { sqlDefinition: `TEXT` },
      prgl_params: { sqlDefinition: `JSONB` },
      type: {
        enum: ["Standard", "Connection URI"],
        nullable: false,
      },
      is_state_db: {
        sqlDefinition: `BOOLEAN`,
        info: { hint: `If true then this DB is used to run the dashboard` },
      },
      on_mount_ts_disabled: {
        sqlDefinition: "BOOLEAN",
        info: { hint: `If true then On mount typescript will not be executed` },
      },
      info: {
        jsonbSchemaType: {
          canCreateDb: {
            type: "boolean",
            optional: true,
            description:
              "True if postgres user is allowed to create databases. Never gets updated",
          },
        },
        nullable: true,
      },
      table_options: {
        nullable: true,
        jsonbSchema: tableOptionsJsonbSchema,
      },
      function_options: {
        nullable: true,
        jsonbSchema: functionOptionsJsonbSchema,
      },
      display_options: {
        nullable: true,
        jsonbSchemaType: {
          prettyTableAndColumnNames: {
            type: "boolean",
            title: "Pretty table and column names",
            description:
              "Defaults to true. Whether to show pretty table names by converting underscores to spaces and capitalising words",
          },
        },
      },
      config: {
        jsonbSchemaType: { enabled: "boolean", path: "string" },
        nullable: true,
      },
      created: { sqlDefinition: `TIMESTAMPTZ DEFAULT NOW()` },
      last_updated: { sqlDefinition: `BIGINT NOT NULL DEFAULT 0` },
    },
    triggers: {
      fillConnectionSlug: {
        actions: ["insert", "update"],
        type: "before",
        forEach: "row",
        query: `
          BEGIN
            IF TG_OP = 'UPDATE' AND NEW.url_path = OLD.url_path THEN
              RETURN NEW;
            END IF;
            PERFORM pg_advisory_xact_lock(hashtextextended('connections.url_path', 0));
            IF NULLIF(NEW.url_path, '') IS NULL THEN
              NEW.url_path := available_connection_slug(NEW.name, NEW.id, '${CONNECTION_UUID_PATTERN.source}');
            END IF;
            RETURN NEW;
          END;
        `,
      },
    },
    constraints: {
      unique_connection_url_path: `UNIQUE(url_path)`,
      "UUID path must match the connection ID": `CHECK (url_path !~ '${CONNECTION_UUID_PATTERN.source}' OR url_path = id::text)`,
      uniquePorts: `UNIQUE(port)`,
      uniqueConName: `UNIQUE(name)`,
      "Check connection type": `CHECK (
            type IN ('Standard', 'Connection URI', 'Prostgles') 
            AND (type <> 'Connection URI' OR length(db_conn) > 1) 
            AND (type <> 'Standard' OR length(db_host) > 1) 
            AND (type <> 'Prostgles' OR length(prgl_url) > 0)
          )`,
      database_config_fkey: `FOREIGN KEY (${UNIQUE_DB_FIELD_LIST}) REFERENCES database_configs( ${UNIQUE_DB_FIELD_LIST} )`,
    },
    indexes: {
      "Only one state connection allowed": {
        unique: true,
        columns: "is_state_db",
        where: "is_state_db = true",
      },
    },
  },
};
