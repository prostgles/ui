/* See LICENSE-EXCEPTION for permission to use this API in CLI apps under terms of your choice. */
import type { AlertChannel, AlertsOptions } from "./Alerts/AlertTypes";
import type { EmailOutboxOptions } from "./Emails/EmailOutboxTypes";
export type {
  EmailOutboxOptions,
  EmailOutboxInput,
  EmailTemplate,
} from "./Emails/EmailOutboxTypes";
export type { AlertQueryDefinition } from "./Alerts/alertQuerySchema";
export type {
  AlertChannel,
  AlertContext,
  AlertMessage,
  AlertRule,
} from "./Alerts/AlertTypes";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { McpToolOption } from "@common/mcp/mcpToolAccess";
export { USER_TYPES } from "@common/authTypesAndConstants";
export { createActionColumn } from "@common/createActionColumn";
export type { ActionColumnValue } from "@common/createActionColumn";
export type {
  FunctionOptions,
  FunctionOptionsMap,
} from "@common/functionOptions";
import type { WorkspaceInsertModel } from "@common/DashboardTypes";
import type { DBSSchema, DBSSchemaForInsert } from "@common/publishUtils";
import type { SHARED_LOGIN_FIELDS } from "./tableConfig/tableConfigDatabaseConfig";
import type {
  OnReadyParams,
  SchemaConfigAudit,
  SessionUser,
  TableConfigMigrations,
} from "prostgles-server";
import type { ProstglesInitOptions } from "prostgles-server/dist/ProstglesTypes";
import type { StrictUnion } from "prostgles-types";
import type { LLMProviderName } from "./serverFunctions/askLLM/setupLLMProviders";
import type { AppJobsOptions } from "./cli/overrides/createJobDefiner";
import type { ServerFunctionDefinitions } from "./cli/overrides/defineFunction";
export { createJobDefiner } from "./cli/overrides/createJobDefiner";
export type { JobSummary } from "@common/jobAction";
export {
  createWorkflowJobDefiner,
  type WorkflowJobRunner,
  type WorkflowRegistry,
} from "./cli/overrides/createWorkflowJobDefiner";
export { createJobControlFunctionDefiner } from "./cli/overrides/createJobControlFunctionDefiner";
export {
  defineFunction,
  type ServerFunctionDefinitions,
} from "./cli/overrides/defineFunction";
import type { WorkflowRegistry } from "./cli/overrides/createWorkflowJobDefiner";
import type { getStartAgenticWorkflow } from "./McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/getStartAgenticWorkflow";
import type { getStartAgent } from "./McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/getStartAgent";
import type { ServiceManager } from "./ServiceManager/ServiceManager";
export {
  createFunctionGroupDefiner,
  createFunctionGroupDefinerWithContext,
  createFunctionsDefiner,
  createFunctionsDefinerWithContext,
} from "prostgles-server";
export type { TableHooksDefinition } from "prostgles-server";
export type { Join } from "prostgles-server/dist/ProstglesTypes";

import {
  prostglesServices,
  type ServiceRegistry,
} from "./ServiceManager/ServiceManagerTypes";

export type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
export type * from "@common/DashboardTypes";
export type { DBSSchema } from "@common/publishUtils";
export type {
  DBHandlerServer,
  DBHandlerServerRestricted,
  DBOFullyTyped,
  DBOFullyTypedClient,
  TableConfig,
  OnMigrate,
  TableConfigMigration,
  TableConfigMigrations,
  TableHooks,
} from "prostgles-server";

export type LLMCred = {
  apiKey: string;
  /** Defaults to the built-in provider ID or custom providerName. */
  name?: string;
  isDefault?: boolean;
  extraBody?: DBSSchemaForInsert["llm_credentials"]["extra_body"];
  extraHeaders?: DBSSchemaForInsert["llm_credentials"]["extra_headers"];
} & StrictUnion<
  | { provider: Exclude<LLMProviderName, "Custom"> }
  | {
      provider: "Custom";
      providerName: string;
      endpoint: string;
      providerOptions?: Omit<
        DBSSchemaForInsert["llm_providers"],
        "id" | "api_url"
      >;
      models?: Omit<DBSSchemaForInsert["llm_models"], "id" | "provider_id">[];
    }
>;

export type ProstglesOnMountCleanup = () => void | Promise<void>;

export type ProstglesContext<
  Services extends ServiceRegistry = Record<never, never>,
> = {
  serviceManager: ServiceManager<typeof prostglesServices & Services>;
  /** Delete and recreate configured shared dashboards as an admin, with new IDs. */
  resetSharedWorkspaces: () => Promise<{ id: string; name: string }[]>;
  /** Run an agent as the caller using the existing Prostgles LLM configuration. */
  startAgent: ReturnType<typeof getStartAgent>;
  /** Run a registered workflow in Docker as the current execution user. Resolves after completion. */
  startAgenticWorkflow: ReturnType<typeof getStartAgenticWorkflow>;
};

export type ProstglesOnMount<
  T = void,
  Services extends ServiceRegistry = Record<never, never>,
> = (
  args: OnReadyParams<T, ProstglesContext<Services>>,
) => void | ProstglesOnMountCleanup | Promise<void | ProstglesOnMountCleanup>;

export type TableOptions = NonNullable<
  DBSSchema["connections"]["table_options"]
>[string];

export type TableDisplayConfig = Record<string, TableOptions>;

export type SchemaConfigConnection = Partial<
  Pick<
    DBSSchema["connections"],
    "db_schema_filter" | "display_options" | "table_options"
  >
>;

export type SchemaConfigDatabase = Partial<
  Pick<
    DBSSchema["database_configs"],
    | "file_table_config"
    | "rest_api_enabled"
    | "sync_users"
    | "cors"
    | "csp"
    | "trust_proxy"
    | (typeof SHARED_LOGIN_FIELDS)[number]
  >
>;

/** Normal access rules, with generated IDs omitted and resource references by name. */
export type SchemaConfigAccessControl = Omit<
  DBGeneratedSchema["access_control"]["columns"],
  "id" | "database_id" | "created" | "dbsPermissions"
> & {
  userTypes: string[];
  dbsPermissions?: Omit<
    NonNullable<DBSSchema["access_control"]["dbsPermissions"]>,
    "viewPublishedWorkspaces"
  > & {
    viewPublishedWorkspaces?: { workspaceNames: string[] };
  };
  /** Names of existing published functions on this connection. */
  publishedMethods?: string[];
  allowedCredentials?: string[];
  allowedPrompts?: string[];
  /** Match an existing configuration exactly. Use null for unconfigured servers. */
  allowedMcpTools?: (Pick<McpToolOption, "server_name" | "tool_name"> & {
    config: DBSSchema["mcp_server_configs"]["config"] | null;
  })[];
};

export type { SchemaConfigAudit } from "prostgles-server";

export type SchemaConfigAlerts<S = void> = Omit<
  AlertsOptions<S>,
  "channels"
> & {
  /** Email uses the connection's configured email provider, falling back to the instance provider. */
  channels: Record<
    string,
    | AlertChannel
    | { type: "email"; from?: string; templateKey?: string }
    | { type: "inApp" }
  >;
};

/**
 * Startup options which a config project may provide to the primary Prostgles
 * instance. Transport, authentication, storage wiring, and connection
 * lifecycle remain owned by the host application.
 */
export type SchemaConfigProstglesOptions<
  S = void,
  SUser extends SessionUser = SessionUser,
  Services extends ServiceRegistry = Record<never, never>,
> = Pick<
  ProstglesInitOptions<S, SUser, ProstglesContext<Services>>,
  "joins" | "tableHooks" | "tableConfig" | "watchSchemaType"
> & {
  functions?: ServerFunctionDefinitions<S, SUser, ProstglesContext<Services>>;
  jobs?: AppJobsOptions<S, ProstglesContext<Services>>;
  /** Only numbered migrations are supported; omitted migrations load compiled src/migrations files. */
  tableConfigMigrations?: Omit<
    Extract<TableConfigMigrations, { migrations: unknown }>,
    "migrations"
  > & {
    migrations?: TableConfigMigrations["migrations"];
  };
};
export type SchemaConfig<
  S = void,
  SUser extends SessionUser = SessionUser,
  Services extends ServiceRegistry = Record<never, never>,
> = SchemaConfigProstglesOptions<S, SUser, Services> & {
  /** Stable deployment identifier. Required when starting through the CLI. */
  id?: string;
  /** Non-credential connection display options. Database URLs belong in .env. */
  connection?: SchemaConfigConnection;
  databaseConfig?: SchemaConfigDatabase;
  /** Initial shared layout. Later syncs preserve edits and resets. */
  schemaDiagram?: Omit<DBSSchemaForInsert["schema_diagrams"], "database_id">;
  /** Upserts each credential by name, preserving credentials omitted from the config. */
  llmCredentials?: readonly [LLMCred, ...LLMCred[]];
  /** Audits inserts, updates and deletes and shows the history in row cards. Requires databaseConfig.sync_users to be enabled. */
  audit?: SchemaConfigAudit<S>;
  /** Managed editable alerts, recipients and delivery history. */
  alerts?: SchemaConfigAlerts<S>;
  /** Managed email outbox and templates. Also enabled automatically by email alert channels. */
  emailOutbox?: EmailOutboxOptions;
  /** Access rules matched by user type, just like rules configured through the UI. */
  accessControl?: SchemaConfigAccessControl[];
  /** Create app user types before syncing access rules. Assign them through users.type. */
  userTypes?: Record<string, { description: string }>;
  /** CLI configs use accessControl instead of prostgles-server publish rules. */
  publish?: never;
  onInitSQL?: string;
  onMount?: ProstglesOnMount<S, Services>;
  /** Import the typed CLI service registry from src/services/services.ts. */
  services?: keyof Services extends never ? ServiceRegistry : Services;
  /** Standalone defineAgenticWorkflow entrypoints, keyed by stable workflow name. */
  workflows?: WorkflowRegistry;
  workspaces?: WorkspaceInsertModel[];
};

type KnownKeys<T, Shape> = Record<Exclude<keyof T, keyof Shape>, never>;
type ConfigSections = Pick<
  SchemaConfig,
  "connection" | "databaseConfig" | "schemaDiagram"
>;
type ConfigWithKnownKeys<T extends ConfigSections> = T &
  KnownKeys<T, SchemaConfig> & {
    [K in keyof ConfigSections]?: KnownKeys<
      NonNullable<T[K]>,
      NonNullable<ConfigSections[K]>
    >;
  };

/** Gives a config object contextual types while preserving its exact shape. */
export const defineConfig = <
  S = void,
  SUser extends SessionUser = SessionUser,
>() => {
  function getConfig<
    Services extends ServiceRegistry,
    T extends SchemaConfig<S, SUser, Services>,
  >(
    config: ConfigWithKnownKeys<T> & {
      services: Services;
      onMount?: ProstglesOnMount<S, Services>;
    },
  ): T;
  function getConfig<T extends SchemaConfig<S, SUser>>(
    config: ConfigWithKnownKeys<T> & {
      services?: undefined;
      onMount?: ProstglesOnMount<S>;
    },
  ): T;
  function getConfig(config: unknown) {
    return config;
  }
  return getConfig;
};
