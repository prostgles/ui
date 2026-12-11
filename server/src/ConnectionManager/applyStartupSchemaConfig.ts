import { envNames } from "@common/envNames";
import type { DBS } from "..";
import { connectionManager } from "..";
import type { ConnectionInsert } from "../connectionUtils/validateConnection";
import { upsertConnection } from "../upsertConnection";
import { loadSchemaConfig } from "./getSchemaConfig";
import { syncSchemaConfig } from "./syncSchemaConfig";
import type { DB } from "prostgles-server/dist/Prostgles";
import { getCliDatabaseConfig } from "../cli/getCliDatabaseConfig";
import { isEmpty, pickKeys } from "prostgles-types";
import { SHARED_LOGIN_FIELDS } from "../tableConfig/tableConfigDatabaseConfig";
import { getCliServiceManagerConfig } from "../cli/loadCliServices";

export const getStartupSchemaConfig = () => {
  const configPath = process.env[envNames.uiConfig];
  if (!configPath) return;

  const loadedSchemaConfig = loadSchemaConfig({
    configPath,
    type: "cli",
    lastSynced: new Date().toISOString(),
  });
  const schemaConfig = loadedSchemaConfig.config;
  if (!schemaConfig.id) {
    throw new Error(
      "The config must export an `id` when started through the CLI.",
    );
  }
  const databaseUrl = getCliDatabaseConfig(process.env).project.url;

  return {
    configPath: loadedSchemaConfig.configPath,
    databaseUrl,
    schemaConfig,
    services: getCliServiceManagerConfig(
      loadedSchemaConfig.configPath,
      schemaConfig.services,
    ),
  };
};

/** Apply the config selected by the CLI after the state database is ready. */
export const applyStartupSchemaConfig = async ({
  dbs,
  db,
  startupSchemaConfig,
}: {
  dbs: DBS;
  db: DB;
  startupSchemaConfig: ReturnType<typeof getStartupSchemaConfig>;
}) => {
  if (!startupSchemaConfig) return;
  const { configPath, databaseUrl, schemaConfig } = startupSchemaConfig;
  const configuredConnection = {
    ...schemaConfig.connection,
    type: "Connection URI" as const,
    db_conn: databaseUrl,
  };

  const existingConnection = await dbs.connections.findOne({
    name: schemaConfig.id,
  });
  const { connection } = await upsertConnection(
    {
      ...configuredConnection,
      id: existingConnection?.id,
      name: schemaConfig.id,
    } as ConnectionInsert,
    null,
    dbs,
    ["*"],
  );

  await syncSchemaConfig({
    dbs,
    connectionId: connection.id,
    configPath,
    type: "cli",
    skipCompilation: true,
  });
  await connectionManager.startConnection(connection.id, dbs, db);

  const sharedLoginConfig = pickKeys(
    schemaConfig.databaseConfig ?? {},
    SHARED_LOGIN_FIELDS,
  );
  if (isEmpty(sharedLoginConfig)) return;
  await dbs.database_configs.update(
    { $existsJoined: { connections: { is_state_db: true } } },
    sharedLoginConfig,
    { multi: false },
  );
};
