import type { DatabaseConfigs, DBS } from "..";
import { connectionManager } from "..";
import { runConnectionQuery } from "../serverFunctions/stateServerFunctions";
import { compileSchemaConfigProject } from "./compileSchemaConfigProject";
import { loadSchemaConfig } from "./getSchemaConfig";
import { getEntries } from "@common/utils";
import { SCHEMA_DIAGRAM_LAYOUT_FIELDS } from "../tableConfig/tableConfigDatabaseConfig";
import { includes, pickKeys } from "prostgles-types";
import { startConnection } from "./startConnection";

/**
 * Attach the config and save the layout read by the schema diagram.
 * The connection loads its runtime options when it starts.
 */
export const syncSchemaConfig = async ({
  dbs,
  connectionId,
  configPath,
  type,
  skipCompilation = false,
}: {
  dbs: DBS;
  connectionId: string;
  configPath: string;
  type: "sample-schema" | "cli";
  skipCompilation?: boolean;
}) => {
  if (!skipCompilation) await compileSchemaConfigProject(configPath);
  const config_sync: NonNullable<DatabaseConfigs["config_sync"]> = {
    type,
    configPath,
    lastSynced: new Date().toISOString(),
    toggleableProperties: {},
  };
  const loadedSchemaConfig = loadSchemaConfig(config_sync);
  const { config: schemaConfig, configPath: resolvedConfigPath } =
    loadedSchemaConfig;
  getEntries(schemaConfig).forEach(([key, value]) => {
    if (
      value !== undefined &&
      includes(["tableConfig", "functions", "onMount"] as const, key)
    ) {
      config_sync.toggleableProperties[key] = 1;
    }
  });
  return connectionManager.runConnectionOperation(connectionId, async () => {
    await dbs.tx(async (stateTx) => {
      const updated = await stateTx.database_configs.update(
        { $existsJoined: { connections: { id: connectionId } } },
        {
          ...pickKeys(
            schemaConfig.databaseConfig ?? {},
            SCHEMA_DIAGRAM_LAYOUT_FIELDS,
          ),
          config_sync: { ...config_sync, configPath: resolvedConfigPath },
        },
        { returning: { id: 1 }, multi: false },
      );
      if (!updated) throw new Error("Database config not found");
      if (schemaConfig.onInitSQL) {
        await runConnectionQuery(
          connectionId,
          schemaConfig.onInitSQL,
          undefined,
          { dbs },
        );
      }
    });

    if (!connectionManager.db) throw "Connection manager database is not ready";
    // Startup applies table config, then syncs resources before publishing access.
    // Already holding the connection lifecycle queue.
    await startConnection.call(
      connectionManager,
      connectionId,
      dbs,
      connectionManager.db,
      undefined,
      true,
    );

    const activeConnection =
      connectionManager.getActiveConnectionSilentFail(connectionId);
    if (activeConnection) {
      // Still holding the queue: publish the synced rules before returning.
      await connectionManager.updateConnectionAccess(activeConnection);
    }
  });
};
