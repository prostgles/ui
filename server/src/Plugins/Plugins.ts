import type { HotReloadConfigOptions } from "@src/ConnectionManager/getHotReloadConfigs";
import type { TableOptions } from "@common/managedTableSchema";
import type { FunctionOptionsMap } from "@common/functionOptions";
import type { ProstglesContext } from "@src/schemaConfig";
import type { TableConfig, TableHooks } from "prostgles-server";
import type { AppJobsOptions } from "@src/cli/overrides/createJobDefiner";

export type PluginDefinition = {
  functions?: HotReloadConfigOptions["functions"];
  functionOptions?: FunctionOptionsMap;
  tableConfig?: TableConfig;
  tableOptions?: Record<string, Partial<TableOptions>>;
  tableHooks?: TableHooks<void, ProstglesContext>;
  jobDefinitions?: AppJobsOptions<void, ProstglesContext>["definitions"];
} & Partial<Pick<HotReloadConfigOptions, "fileTable">>;
