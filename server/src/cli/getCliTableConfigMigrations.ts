import { existsSync } from "node:fs";
import { join } from "node:path";
import {
  loadTableConfigMigrations,
  type TableConfigMigrations,
} from "prostgles-server";
import type { DatabaseConfigs } from "..";
import type { SchemaConfig } from "../schemaConfig";

export const getCliTableConfigMigrations = async (
  configSync: DatabaseConfigs["config_sync"],
  options: SchemaConfig["tableConfigMigrations"],
): Promise<TableConfigMigrations | undefined> => {
  if (options && ("version" in options || "onMigrate" in options)) {
    throw new Error(
      "CLI apps only support numbered migrations. Use src/migrations instead of version/onMigrate.",
    );
  }
  if (options?.migrations) {
    return { ...options, migrations: options.migrations };
  }
  const directory =
    configSync?.type === "cli" ?
      join(configSync.configPath, "build", "src", "migrations")
    : undefined;
  const migrations =
    directory && existsSync(directory) ?
      await loadTableConfigMigrations(directory)
    : [];
  if (!migrations.length) {
    if (options)
      throw new Error("No numbered migrations found in src/migrations");
    return undefined;
  }
  return { ...options, migrations };
};
