import { USER_SYNC_REQUIRED_COLUMNS } from "@common/userSync";
import { existsSync, statSync } from "fs";
import path from "path";
import type { DatabaseConfigs } from "..";
import { validateAuthEmailTemplate } from "../authConfig/emailProvider/validateAuthEmailTemplate";
import { actualRootDir } from "../electronConfig";
import type { SchemaConfig } from "../schemaConfig";
import { getCliWorkflows } from "../cli/getCliWorkflows";
import { validateTableCardOptions } from "./validateTableCardOptions";

type ConfigSync = Omit<
  NonNullable<DatabaseConfigs["config_sync"]>,
  "toggleableProperties"
>;
type LoadedSchemaConfig = {
  config: SchemaConfig;
  workflowSources: ReturnType<typeof getCliWorkflows> | undefined;
  configPath: string;
};
type CachedSchemaConfig = LoadedSchemaConfig & {
  lastSynced: ConfigSync["lastSynced"];
  commit: () => void;
};
const savedConfigs = new Map<string, CachedSchemaConfig>();
const pendingConfigs = new Map<string, CachedSchemaConfig>();

export const resolveDatabaseConfig = (
  stored: DatabaseConfigs,
  schemaConfig = getSchemaConfig(stored.config_sync)?.config,
) => {
  const overrides = schemaConfig?.databaseConfig;
  return {
    schemaConfig,
    databaseConfig: {
      ...stored,
      ...overrides,
      sync_users: overrides?.sync_users ?? stored.sync_users,
    } satisfies DatabaseConfigs,
  };
};

export const validateUserSyncConfig = ({
  schemaConfig,
  databaseConfig,
}: ReturnType<typeof resolveDatabaseConfig>) => {
  if (schemaConfig?.audit && !databaseConfig.sync_users) {
    throw new Error(
      "Audit requires user sync. Set databaseConfig.sync_users to true.",
    );
  }
  const users = schemaConfig?.tableConfig?.users;
  if (databaseConfig.sync_users && users) {
    const columns = "columns" in users ? users.columns : undefined;
    const missingColumns = USER_SYNC_REQUIRED_COLUMNS.filter(
      (name) => !columns?.[name],
    );
    if (missingColumns.length) {
      throw new Error(
        `User sync requires tableConfig.users.columns to include: ${missingColumns.join(", ")}`,
      );
    }
  }
};

const validateConfigPath = (config: NonNullable<ConfigSync>) => {
  const { configPath, type } = config;
  if (configPath !== path.resolve(configPath)) {
    throw new Error(
      `config_sync.configPath must be an absolute path. "${configPath}" is not absolute.`,
    );
  }
  const projectPath = path.resolve(actualRootDir);
  const bundledSamplesPath = path.resolve(actualRootDir, "sample_schemas");
  const isBundledSample = configPath.startsWith(bundledSamplesPath + path.sep);

  if (type === "cli" && isBundledSample) {
    throw new Error(
      `config_sync.configPath is set to "${configPath}", which is a bundled sample schema. Please set it to a path outside the project.`,
    );
  }
  if (
    type === "cli" &&
    (configPath === projectPath ||
      configPath.startsWith(projectPath + path.sep))
  ) {
    throw new Error(
      `config_sync.configPath is set to "${configPath}", which is inside the current project. Please set it to a path outside the project.`,
    );
  }
  if (!existsSync(configPath) || !statSync(configPath).isDirectory()) {
    throw new Error(
      `config_sync.configPath must be a Node.js project folder. "${configPath}" is not a directory.`,
    );
  }
  if (!existsSync(path.join(configPath, "package.json"))) {
    throw new Error(
      `config_sync.configPath must contain a package.json. "${configPath}" is not a Node.js project.`,
    );
  }
};
export const getSchemaConfig = (
  config_sync: ConfigSync | undefined | null,
): LoadedSchemaConfig | undefined => {
  if (!config_sync) return;
  const loaded = loadSchemaConfig(config_sync);
  loaded.commit();
  return loaded;
};

export const loadSchemaConfig = (
  config_sync: ConfigSync,
): CachedSchemaConfig => {
  validateConfigPath(config_sync);

  const { configPath, lastSynced } = config_sync;
  const saved = savedConfigs.get(configPath);
  if (saved && saved.lastSynced === lastSynced) return saved;
  const pending = pendingConfigs.get(configPath);
  if (pending && pending.lastSynced === lastSynced) return pending;

  /** Reload the project and its local dependencies whenever the user syncs it. */
  const projectPrefix = configPath + path.sep;
  Object.keys(require.cache).forEach((modulePath) => {
    if (modulePath === configPath || modulePath.startsWith(projectPrefix)) {
      delete require.cache[modulePath];
    }
  });
  const entryPoint = require.resolve(configPath);
  const exports = require(entryPoint) as
    SchemaConfig | { default?: SchemaConfig };
  const config =
    (exports as { default?: SchemaConfig }).default ??
    (exports as SchemaConfig);
  validateTableCardOptions(config.connection?.table_options);
  validateAuthEmailTemplate(config.databaseConfig?.auth_providers?.email);
  const loaded: CachedSchemaConfig = {
    config,
    workflowSources:
      config.workflows && getCliWorkflows(configPath, config.workflows),
    configPath,
    lastSynced,
    commit: () => {
      savedConfigs.set(configPath, loaded);
      if (pendingConfigs.get(configPath) === loaded) {
        pendingConfigs.delete(configPath);
      }
    },
  };
  pendingConfigs.set(configPath, loaded);
  return loaded;
};
