import { envNames } from "@common/envNames";
import type { DatabaseConfigs, DBS } from "..";
import { connectionManager } from "..";
import { grantsSQL, validateSQLGrant } from "../connectionPublish/canGrantSQL";
import { runConnectionQuery } from "../serverFunctions/stateServerFunctions";
import { compileSchemaConfigProject } from "./compileSchemaConfigProject";
import { loadSchemaConfig } from "./getSchemaConfig";
import { getEntries } from "@common/utils";
import {
  SHARED_LOGIN_DEFAULTS,
  SHARED_LOGIN_FIELDS,
} from "../tableConfig/tableConfigDatabaseConfig";
import { getKeys, includes, isEmpty, pickKeys } from "prostgles-types";
import { startConnection } from "./startConnection";

/**
 * Attach the config and seed the shared diagram once.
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
    if (
      schemaConfig.accessControl?.some((rule) => grantsSQL(rule.dbPermissions))
    ) {
      await validateSQLGrant(
        await connectionManager.getConnectionData(connectionId),
      );
    }
    await dbs.tx(async (stateTx) => {
      const projectFilter = {
        $existsJoined: { connections: { id: connectionId } },
      };
      /* Only the startup project manages shared login. Reset removed overrides without touching UI-only settings. */
      if (
        type === "cli" &&
        resolvedConfigPath === process.env[envNames.uiConfig]
      ) {
        const previous = await stateTx.database_configs.findOne(projectFilter, {
          select: { config_sync: 1 },
        });
        const loginSettings = pickKeys(
          schemaConfig.databaseConfig ?? {},
          SHARED_LOGIN_FIELDS,
        );
        config_sync.managedLoginFields = getKeys(loginSettings);
        const changes = {
          ...pickKeys(
            SHARED_LOGIN_DEFAULTS,
            previous?.config_sync?.managedLoginFields,
          ),
          ...loginSettings,
        };
        if (!isEmpty(changes)) {
          const updatedState = await stateTx.database_configs.update(
            { $existsJoined: { connections: { is_state_db: true } } },
            changes,
            { multi: false, returning: { id: 1 } },
          );
          if (!updatedState) {
            throw new Error("State database config not found");
          }
        }
      }
      const updated = await stateTx.database_configs.update(
        projectFilter,
        { config_sync: { ...config_sync, configPath: resolvedConfigPath } },
        { returning: { id: 1 }, multi: false },
      );
      if (!updated) {
        throw new Error("Database config not found");
      }
      if (schemaConfig.schemaDiagram) {
        await stateTx.schema_diagrams.insert(
          { ...schemaConfig.schemaDiagram, database_id: updated.id },
          { onConflict: "DoNothing" },
        );
      }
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
