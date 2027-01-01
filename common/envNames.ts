/** Environment variable names shared by the application, CLI and tests. */
export const envNames = {
  /** Bind address for the UI server. Defaults to loopback. */
  uiHost: "PROSTGLES_UI_HOST",
  /** Port for the UI server. Defaults to 3004. */
  uiPort: "PROSTGLES_UI_PORT",
  /** Directory containing the CLI app configuration. */
  uiConfig: "PROSTGLES_UI_CONFIG",
  /** Persistent data directory override. */
  dataDir: "PROSTGLES_DATA_DIR",
  /** Uses the server's default cookie security settings. */
  strictCookie: "PROSTGLES_STRICT_COOKIE",
  /** Marks a replacement server process after a restart. */
  processRestarting: "process_restarting",

  /** Credentials for the initial admin account. */
  adminUsername: "PRGL_USERNAME",
  adminPassword: "PRGL_PASSWORD",

  /** Connection URL for the legacy UI state database. */
  postgresUrl: "POSTGRES_URL",
  /** State database connection settings. The PostgreSQL image also reads the database, username and password. */
  postgresDatabase: "POSTGRES_DB",
  postgresHost: "POSTGRES_HOST",
  postgresPassword: "POSTGRES_PASSWORD",
  postgresPort: "POSTGRES_PORT",
  postgresUser: "POSTGRES_USER",
  /** SSL mode for the legacy UI state database. Defaults to prefer. */
  postgresSsl: "POSTGRES_SSL",
  /** libpq connection and certificate settings for PostgreSQL command-line tools. */
  pgHost: "PGHOST",
  pgPort: "PGPORT",
  pgDatabase: "PGDATABASE",
  pgUser: "PGUSER",
  pgPassword: "PGPASSWORD",
  pgSslMode: "PGSSLMODE",
  pgSslCert: "PGSSLCERT",
  pgSslKey: "PGSSLKEY",
  pgSslRootCert: "PGSSLROOTCERT",

  /** PostgreSQL server URL used to connect to the CLI app's state and application databases. */
  pgServerUrl: "PROSTGLES_PG_SERVER_URL",
  /** Optional alternate server or role for an existing application database. */
  appPgServerUrl: "PROSTGLES_APP_PG_SERVER_URL",
  /** Database names for CLI-managed state and application data. */
  stateDbName: "PROSTGLES_STATE_DB_NAME",
  appDbName: "PROSTGLES_APP_DB_NAME",

  /** Identifies a deployment in Docker resource names. */
  instanceId: "PROSTGLES_INSTANCE_ID",
  /**
   * Optional flat systemd slice (e.g. prostgles_services.slice) shared by
   * managed services, sandboxes and their Dockerfile RUN steps.
   */
  servicesCgroup: "PROSTGLES_SERVICES_CGROUP",
  /** Marks the process as running in Docker. */
  isDocker: "IS_DOCKER",
  /** Host address and port published by the generated Compose file. */
  dockerIp: "PROSTGLES_DOCKER_IP",
  dockerPort: "PROSTGLES_DOCKER_PORT",
  /** Password for the generated Compose deployment's PostgreSQL container. */
  dockerDbPassword: "PROSTGLES_DOCKER_DB_PASSWORD",
  /** Optional error reporting for CLI apps. */
  sentryDsn: "PROSTGLES_SENTRY_DSN",
  /** Overrides the app's DSN in Docker Compose. */
  dockerSentryDsn: "PROSTGLES_DOCKER_SENTRY_DSN",
  composeProfiles: "COMPOSE_PROFILES",
  glitchTipAdminEmail: "PROSTGLES_GLITCHTIP_ADMIN_EMAIL",
  glitchTipAdminPassword: "PROSTGLES_GLITCHTIP_ADMIN_PASSWORD",
  glitchTipAuthToken: "PROSTGLES_GLITCHTIP_AUTH_TOKEN",
  glitchTipUrl: "PROSTGLES_GLITCHTIP_URL",
  glitchTipIp: "PROSTGLES_GLITCHTIP_IP",
  glitchTipPort: "PROSTGLES_GLITCHTIP_PORT",
  glitchTipRetentionDays: "PROSTGLES_GLITCHTIP_RETENTION_DAYS",
  glitchTipSecretKey: "PROSTGLES_GLITCHTIP_SECRET_KEY",
  glitchTipDbPassword: "PROSTGLES_GLITCHTIP_DB_PASSWORD",
  /** Unix socket path used by the UI to contact the Docker broker. */
  brokerSocket: "PROSTGLES_BROKER_SOCKET",
  /** Marks the Docker broker process. */
  brokerProcess: "PROSTGLES_BROKER_PROCESS",
  /** Compose project used to scope Docker resources managed by the broker. */
  brokerProject: "PROSTGLES_BROKER_PROJECT",
  /** Administrator-configured directory for workflow file and folder inputs. */
  workflowInputRoot: "PROSTGLES_WORKFLOW_INPUT_ROOT",
  /** Docker volume that exposes workflow inputs to broker-launched containers. */
  workflowInputVolume: "PROSTGLES_WORKFLOW_INPUT_VOLUME",
  /** JSON-encoded input supplied to a code sandbox. */
  sandboxUserInput: "USER_INPUT_VALUE",

  /** Settings passed to the standalone workflow SDK. */
  workflow: {
    /** Authenticated base URL for the container tool proxy. */
    mcpEndpoint: "DOCKER_MCP_ENDPOINT",
    /** Selects workflow definition discovery or full execution. */
    mode: "MODE",
    /** JSON-encoded workflow user input. */
    userInput: "USER_INPUT",
    /** Runs workflow handlers in series or in parallel. */
    executionMode: "EXECUTION_MODE",
    /** Propagates errors when reporting workflow progress. */
    requireProgress: "REQUIRE_PROGRESS",
  },

  /** Enables test mode in the UI server. */
  test: "PRGL_TEST",
  /** Optional file for UI server logs in test mode. */
  testLogPath: "PRGL_TEST_LOG_PATH",
  /** Selects the local development setup without authentication in Playwright. */
  devEnv: "PRGL_DEV_ENV",
  /** Limits Playwright to tests used for video recording. */
  onlyVideo: "ONLY_VIDEO",
  /** PostgreSQL image override for disposable test databases. */
  testPostgresImage: "PROSTGLES_TEST_POSTGRES_IMAGE",
  /** External PostgreSQL server and database name prefix for Playwright deployments. */
  e2ePgServerUrl: "PROSTGLES_E2E_PG_SERVER_URL",
  e2eDbNamesPrefix: "PROSTGLES_E2E_DB_NAMES_PREFIX",
} as const;
