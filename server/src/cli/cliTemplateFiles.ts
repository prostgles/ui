/* See LICENSE-EXCEPTION for permission to use and distribute the generated app files. */
import { cardDetailsLabel } from "@common/ColumnConfig/cardLayout";
import { envNames } from "@common/envNames";
import { getE2ETemplate } from "./cliE2ETemplate";
import { fixIndent } from "@common/utils";
import { randomBytes } from "crypto";
import type { SchemaConfig, SchemaConfigConnection } from "../schemaConfig";
import {
  COMPOSE_APP_SERVICE_NAME,
  COMPOSE_DB_SERVICE_NAME,
  getInstanceDockerNetworks,
} from "../dockerRuntime";
import packageJson from "../../package.json";
import { fromEntries, pickKeys } from "prostgles-types";
import { dirname, join, resolve } from "path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { format, getFileInfo, resolveConfig, type Options } from "prettier";
import { parseDocument } from "yaml";
import {
  brokerComposeFileName,
  cliAssetFileNames,
  cliFileNames,
  cliServicesBuildDir,
  cliServicesSourceDir,
  glitchTipConfigDir,
  glitchTipContainerPort,
  glitchTipInitServiceName,
  glitchTipServiceName,
  type CliFileName,
} from "./cliFileNames";
import {
  configModuleConventions,
  workspacesFolderName,
} from "./configModuleConventions";
import {
  WORKFLOW_MODULE_NAME,
  WORKFLOW_TYPES_FILE_NAME,
} from "../McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow/runtimeSdk/workflowConstants";

type CliTemplateOptions = {
  configId: string;
  runtimeDependency?: string;
  appLicense?: string;
};

export const saveCliTemplateFiles = async ({
  targetPath,
  formatConfigPath = targetPath,
  ...templateOptions
}: CliTemplateOptions & {
  targetPath: string;
  formatConfigPath?: string;
}) => {
  await saveFolderFiles(
    targetPath,
    getCliTemplateFiles(templateOptions),
    await getFormatOptions(formatConfigPath),
  );
};

export const saveCliComposeFiles = async ({
  configId,
  targetPath,
}: {
  configId: string;
  targetPath: string;
}) => {
  const files = getCliComposeFiles({ configId });
  const existingFiles = Object.keys(files).filter((fileName) =>
    existsSync(join(targetPath, fileName)),
  );
  if (existingFiles.length) {
    throw new Error(
      `Refusing to overwrite existing deployment files: ${existingFiles.join(", ")}`,
    );
  }
  await saveFolderFiles(targetPath, files, await getFormatOptions(targetPath));
};

export const srcFolderName = "src";
export const generatedFolderName = "generated";
const testsFolderName = "tests";
const defaultGlitchTipRetentionDays = 90;

const servicesFolderName = "services";
export const srcSubfolderNames = [
  ...new Set(
    configModuleConventions
      .filter(({ type }) => type !== "migration")
      .map(({ folder }) => folder),
  ),
  "workflows",
];

type FolderFiles = {
  [key: string]: string | FolderFiles;
};

const saveFolderFiles = async (
  targetPath: string,
  folderFiles: FolderFiles,
  formatOptions: Options,
  ignorePath = join(targetPath, cliFileNames.prettierIgnore),
) => {
  const prettierIgnore = folderFiles[cliFileNames.prettierIgnore];
  if (typeof prettierIgnore === "string") {
    mkdirSync(targetPath, { recursive: true });
    writeFileSync(ignorePath, fixIndent(prettierIgnore));
  }
  for (const [relativePath, content] of Object.entries(folderFiles)) {
    const fullPath = join(targetPath, relativePath);
    const fullPathDirectory = dirname(fullPath);
    if (typeof content === "string") {
      mkdirSync(fullPathDirectory, { recursive: true });
      const text = fixIndent(content);
      const { inferredParser } = await getFileInfo(fullPath, { ignorePath });
      writeFileSync(
        fullPath,
        inferredParser ?
          await format(text, { ...formatOptions, filepath: fullPath })
        : text,
      );
    } else {
      mkdirSync(fullPath, { recursive: true });
      await saveFolderFiles(fullPath, content, formatOptions, ignorePath);
    }
  }
};

const getFormatOptions = async (targetPath: string): Promise<Options> =>
  (await resolveConfig(join(targetPath, cliFileNames.packageJson), {
    useCache: false,
  })) ?? (JSON.parse(readCliAsset(cliFileNames.prettierConfig)) as Options);

const getCliTemplateFiles = ({
  configId,
  ...packageOptions
}: CliTemplateOptions) =>
  ({
    ...getCliComposeFiles({ configId }),
    [cliFileNames.readme]: `
      # ${configId}

      ## Development

      Configure \`${envNames.pgServerUrl}\` in the generated private \`.env\` file, then run:

      \`\`\`sh
      npm install
      npm run dev
      \`\`\`

      ## Upgrading

      Run \`npm run upgrade\` to compare this app with the installed Prostgles version's scaffold.
      Update the Prostgles dependency first when upgrading to a newer version.
      Each new file prompts for skip/write (default: write). Each differing file prompts for
      skip/merge/overwrite (default: merge). Identical files are left alone.
      Enter the first letter of an action, or press Enter to use the default.
      Merge opens each changed section with inline Accept Current/Incoming/Both actions in VS Code.
      The \`git\` and \`code\` commands must be on PATH; no Git repository is required.
      There is no historical template baseline, so merge is a manual comparison of both versions.
      Save the result and close the file to continue to the next file.
      Changes are applied as you go.

      ## Deployment

      Keep the generated \`.env\` private and use unique credentials per deployment. Use Docker Compose directly:

      \`\`\`sh
      docker compose up -d --build
      docker compose logs -f app
      docker compose down
      \`\`\`

      The database and Prostgles data directory use named volumes. Managed app services share the private runtime network and are not published on host ports.`,
    [cliFileNames.packageJson]:
      JSON.stringify(getPackageJson({ configId, ...packageOptions }), null, 2) +
      "\n",
    [cliFileNames.tsconfig]:
      JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            module: "Node16",
            moduleResolution: "Node16",
            paths: {
              [WORKFLOW_MODULE_NAME]: [
                `./${generatedFolderName}/${WORKFLOW_TYPES_FILE_NAME}`,
              ],
            },
            rootDir: ".",
            outDir: "build",
            sourceMap: true,
            esModuleInterop: true,
            forceConsistentCasingInFileNames: true,
            noImplicitAny: true,
            noUncheckedIndexedAccess: true,
            skipLibCheck: true,
            strict: true,
            strictFunctionTypes: true,
          },
          include: [srcFolderName, generatedFolderName, testsFolderName],
          exclude: [`${srcFolderName}/services/**/src`],
        },
        null,
        2,
      ) + "\n",
    [cliFileNames.agents]: getCliAgentsFile(),
    [generatedFolderName]: {
      [WORKFLOW_TYPES_FILE_NAME]: `export * from "@prostgles/app/workflow";`,
      [cliFileNames.dbGeneratedSchema]: `export type DBGeneratedSchema = Record<string, { columns: Record<string, unknown> }>;
         export type ClientDBSchema = DBGeneratedSchema;
         export type ClientSchemas = [
           { userType: "admin"; schema: ClientDBSchema },
         ];`,
    },
    [srcFolderName]: {
      ...fromEntries(srcSubfolderNames.map((folderName) => [folderName, {}])),
      workflows: {
        "workflows.ts": `import type { WorkflowRegistry } from "@prostgles/app";
          export const workflows = {} satisfies WorkflowRegistry;`,
      },
      "index.ts": `
        import { defineConfig } from "@prostgles/app";
        import type { DBGeneratedSchema } from "../${generatedFolderName}/${cliFileNames.dbGeneratedSchema.slice(0, -3)}";
        import { services } from "./services/services";
        import { workflows } from "./workflows/workflows";
        import { tableConfig } from "./tables/tableConfig";
        import { tableOptions } from "./tables/tableOptions";
        import { tableHooks } from "./tables/tableHooks";
        import { workspaces } from "./${workspacesFolderName}/workspaces";

        const prostgles = defineConfig<DBGeneratedSchema>();

        export default prostgles({
          id: ${JSON.stringify(configId)},
          connection: {
            table_options: tableOptions,
          },
          services,
          workflows,
          tableConfig,
          tableHooks,
          workspaces,
        });`,
      tables: {
        "tableConfig.ts": `
          import type { TableConfig } from "@prostgles/app";

          export const tableConfig = {} satisfies TableConfig;`,
        "tableOptions.ts": `
          import type { TableDisplayConfig } from "@prostgles/app";

          export const tableOptions = {} satisfies TableDisplayConfig;`,
        "tableHooks.ts": `
          import type { TableHooks, ProstglesContext } from "@prostgles/app";
          import type { DBGeneratedSchema } from "../../${generatedFolderName}/${cliFileNames.dbGeneratedSchema.slice(0, -3)}";
          import type { services } from "../services/services";

          export const tableHooks = {} satisfies TableHooks<DBGeneratedSchema, ProstglesContext<typeof services>>;`,
      },
      jobs: {
        "jobs.ts": "export const jobs = {};",
      },
      [workspacesFolderName]: {
        "workspaces.ts": `
          import type { WorkspaceInsertModel } from "@prostgles/app";

          export const workspaces: WorkspaceInsertModel[] = [];`,
      },
      [servicesFolderName]: {
        "services.ts": `import type { ServiceRegistry } from "@prostgles/app/services";
          import { myService } from "./myService/myService.service";
          export const services = { myService } satisfies ServiceRegistry;`,
        myService: {
          "myService.service.ts": ` 
            import type { ProstglesService } from "@prostgles/app/services";

            export const myService = {
              icon: "Extension",
              label: "My service",
              description: "Example local Docker service.",
              port: 8080,
              healthCheck: { endpoint: "/health" },
              endpoints: {
                "/hey": {
                  method: "GET",
                  inputSchema: undefined,
                  description: "Service info endpoint",
                  outputSchema: "string", 
                },
              }, 
            } as const satisfies ProstglesService;`,
          src: {
            [cliFileNames.dockerfile]: `
              FROM python:3.13-alpine

              WORKDIR /app
              RUN printf 'service-ok' > health
              RUN printf 'Hello from myService!' > hey

              EXPOSE 8080

              CMD ["python", "-m", "http.server", "8080", "--bind", "0.0.0.0"]`,
          },
        },
      },
    },
    e2e: getE2ETemplate(configId),
    [testsFolderName]: {
      "deployment.test.ts": `
        import assert from "node:assert/strict";
        import test from "node:test";
        import { createTestDeployment } from "@prostgles/app/testing";
        import type { ClientSchemas } from "../${generatedFolderName}/${cliFileNames.dbGeneratedSchema.slice(0, -3)}";

        void test("starts the configured app with an isolated database", async (context) => {
          const deployment = await createTestDeployment<ClientSchemas>({
            configId: ${JSON.stringify(configId)},
            users: [{ key: "admin", type: "admin" }],
            // Add deterministic rows with:
            // seed: async ({ projectDatabase }) => {
            //   await projectDatabase.query("INSERT INTO ...");
            // },
          });
          context.after(async () => await deployment.dispose());

          const client = await deployment.connectProjectAs("admin");

          assert.equal(client.socket.connected, true);
          assert.equal(client.auth.user?.type, "admin");
          assert.ok(client.db);
        });`,
    },
    [cliFileNames.eslintConfig]: eslintConfig,
    [cliFileNames.prettierConfig]: readCliAsset(cliFileNames.prettierConfig),
    [cliFileNames.prettierIgnore]: `
      node_modules/
      build/
      ${generatedFolderName}/
      .prostgles/
      e2e/test-results/
      e2e/playwright-report/
      src/${servicesFolderName}/*/src/`,
    [cliFileNames.gitIgnore]: `
      node_modules/
      build/
      .env
      .env.*
      !.env.example
      .prostgles/test-logs/
      .prostgles/data/
      *.log`,
    [cliFileNames.environmentExample]: getEnvironmentFile({
      configId,
      privateFile: false,
    }),
  }) as const satisfies FolderFiles &
    Record<
      Exclude<CliFileName, typeof cliFileNames.dbGeneratedSchema>,
      string
    > & {
      [generatedFolderName]: Record<
        typeof cliFileNames.dbGeneratedSchema | typeof WORKFLOW_TYPES_FILE_NAME,
        string
      >;
    };

export const getEnvironmentFile = ({
  configId,
  privateFile,
}: {
  configId: string;
  privateFile: boolean;
}) => {
  const secret = (bytes: number) =>
    privateFile ? randomBytes(bytes).toString("base64url") : "";
  return fixIndent(`
      # Initial admin credentials. Changing these does not reset an existing password.
      ${envNames.adminUsername}=admin
      ${envNames.adminPassword}=${secret(24)}

      # PostgreSQL server URL, optionally including an existing maintenance database.
      ${envNames.pgServerUrl}=postgres://user:password@localhost:5432
      # External servers default to sslmode=verify-full.
      # Optional separate role or cluster for an existing app database outside Compose.
      # ${envNames.appPgServerUrl}=postgres://app:password@localhost:5432
      # The CLI creates missing databases on the primary server.
      ${envNames.stateDbName}=${configId}_state
      ${envNames.appDbName}=${configId}

      # Optional: recreate these test databases on your server and retain them after tests.
      # ${envNames.e2ePgServerUrl}=postgres://user:password@localhost:5432
      # ${envNames.e2eDbNamesPrefix}=${configId}_e2e
      # This recreates ${configId}_e2e_state_db and ${configId}_e2e_app_db before each test.
      # Leave both unset to use disposable Docker databases.

      # Used by compose.yaml for its private PostgreSQL instance.
      ${envNames.dockerDbPassword}=${secret(24)}

      # Uncomment to create a private GlitchTip project on docker compose up -d --wait.
      # ${envNames.composeProfiles}=${glitchTipServiceName}
      # GlitchTip creates the admin and API token on first database initialization.
      ${envNames.glitchTipAdminEmail}=admin@${configId}.example.com
      ${envNames.glitchTipAdminPassword}=${secret(24)}
      ${envNames.glitchTipAuthToken}=${secret(48)}
      ${envNames.glitchTipSecretKey}=${secret(48)}
      ${envNames.glitchTipDbPassword}=${secret(24)}
      # GlitchTip cleans up old events daily. Database size remains uncapped.
      # ${envNames.glitchTipRetentionDays}=${defaultGlitchTipRetentionDays}
      # For a proxy on another host, bind the dashboard to the VM's private IP.
      # ${envNames.glitchTipIp}=127.0.0.1
      # ${envNames.glitchTipPort}=${glitchTipContainerPort}
      # ${envNames.glitchTipUrl}=https://errors.example.com
      # Optional DSN for local development or an external tracker.
      # ${envNames.sentryDsn}=http://PUBLIC_KEY@127.0.0.1:${glitchTipContainerPort}/PROJECT_ID
      # Optional Docker override. Managed GlitchTip supplies its own DSN.
      # ${envNames.dockerSentryDsn}=http://PUBLIC_KEY@${glitchTipServiceName}:${glitchTipContainerPort}/PROJECT_ID

      # Optional test-only override. By default npm test builds DB.Dockerfile.
      # ${envNames.testPostgresImage}=postgis/postgis:17-3.6-alpine`);
};

const readCliAsset = (filename: (typeof cliAssetFileNames)[number]) => {
  const filePath = join(__dirname, filename);
  if (!existsSync(filePath)) {
    throw new Error(`Missing bundled ${filename}: ${filePath}`);
  }
  return readFileSync(filePath, "utf8");
};

export const getCliComposeFiles = ({ configId }: { configId: string }) => {
  const containerPort = `\${${envNames.uiPort}:-3004}`;
  const instanceId = `\${${envNames.instanceId}:-\${COMPOSE_PROJECT_NAME}}`;
  const { networkName, internalNetworkName } =
    getInstanceDockerNetworks(instanceId);
  const dockerDbPassword = `\${${envNames.dockerDbPassword}:?Set ${envNames.dockerDbPassword} in .env}`;
  const glitchTipPort = `\${${envNames.glitchTipPort}:-${glitchTipContainerPort}}`;
  const glitchTipPassword = `\${${envNames.glitchTipDbPassword}:-}`;
  const glitchTipToken = `\${${envNames.glitchTipAuthToken}:-}`;
  const DATA_DIR = "/var/lib/prostgles";
  return {
    [cliFileNames.dbDockerfile]: readCliAsset(cliFileNames.dbDockerfile),
    [cliFileNames.dockerfile]: `${readCliAsset(cliFileNames.dockerfile).trimEnd()}\n\n${fixIndent(`
      FROM runtime AS app

      WORKDIR /app

      COPY . .
      RUN npm ci
      RUN npm run build && mkdir -p ${cliServicesSourceDir} ${cliServicesBuildDir}

      ENV NODE_ENV=production

      CMD ["npm", "start"]

      FROM node:24-trixie-slim AS app-broker-assets
      WORKDIR /app
      ENV NODE_ENV=production
      COPY --from=app /app/package.json .
      RUN --mount=type=bind,from=app,source=/app/node_modules,target=/app/node_modules \\
          --mount=type=bind,from=app,source=/app/${cliServicesSourceDir},target=/app/${cliServicesSourceDir} \\
          --mount=type=bind,from=app,source=/app/${cliServicesBuildDir},target=/app/${cliServicesBuildDir} \\
          node node_modules/@prostgles/app/dist/server/src/DockerBroker/prepare.js /opt/prostgles-broker /app

      FROM broker-runtime AS app-broker
      COPY --from=app-broker-assets /opt/prostgles-broker .

      FROM app AS release-app`)}\n`,
    [cliFileNames.compose]: addBrokerService(
      `
      name: ${configId}

      services:
        ${COMPOSE_APP_SERVICE_NAME}:
          build:
            context: .
            pull: true
          init: true
          restart: unless-stopped
          depends_on:
            broker:
              condition: service_healthy
            ${COMPOSE_DB_SERVICE_NAME}:
              condition: service_healthy
            ${glitchTipInitServiceName}:
              condition: service_completed_successfully
              required: false
          env_file:
            - path: .env
              required: false
          environment:
            ${envNames.isDocker}: "yes"
            ${envNames.composeProfiles}: "\${${envNames.composeProfiles}:-}"
            ${envNames.sentryDsn}: "\${${envNames.dockerSentryDsn}:-\${${envNames.sentryDsn}:-}}"
            ${envNames.glitchTipAdminPassword}: ""
            ${envNames.glitchTipAuthToken}: ""
            ${envNames.glitchTipSecretKey}: ""
            ${envNames.glitchTipDbPassword}: ""
            ${envNames.brokerSocket}: /run/prostgles-broker/control.sock
            ${envNames.workflowInputRoot}: "\${${envNames.workflowInputRoot}:+/workflow-inputs}"
            NODE_ENV: production
            ${envNames.adminUsername}: \${${envNames.adminUsername}:-admin}
            ${envNames.adminPassword}: \${${envNames.adminPassword}:?Set ${envNames.adminPassword} in .env}
            ${envNames.uiHost}: "0.0.0.0"
            ${envNames.uiPort}: "${containerPort}"
            ${envNames.dataDir}: ${DATA_DIR}
            ${envNames.pgServerUrl}: postgres://postgres:${dockerDbPassword}@${COMPOSE_DB_SERVICE_NAME}:5432?sslmode=disable
            ${envNames.stateDbName}: prostgles_state
            # For an existing application database, set both values in compose.override.yaml.
            ${envNames.appPgServerUrl}: ""
            ${envNames.appDbName}: ${configId}
            ${envNames.instanceId}: ${instanceId}
          ports:
            - "\${${envNames.dockerIp}:-127.0.0.1}:\${${envNames.dockerPort}:-${containerPort}}:${containerPort}"
          volumes:
            - prostgles-data:${DATA_DIR}
            - broker-control:/run/prostgles-broker:ro
            - workflow-inputs:/workflow-inputs:ro
            - glitchtip-config:${glitchTipConfigDir}:ro
          networks:
            - runtime
            - internal
            - errors

        ${glitchTipInitServiceName}:
          profiles: [${glitchTipServiceName}]
          build: .
          command: ["node", "node_modules/@prostgles/app/dist/server/src/cli/provisionGlitchTip.js"]
          depends_on:
            ${glitchTipServiceName}:
              condition: service_healthy
          environment:
            ${envNames.instanceId}: ${instanceId}
            ${envNames.glitchTipAuthToken}: "${glitchTipToken}"
          volumes:
            - glitchtip-config:${glitchTipConfigDir}
          networks: [errors]

        ${glitchTipServiceName}:
          profiles: [${glitchTipServiceName}]
          image: glitchtip/glitchtip:7.0.1
          # Check before first migration, which seeds the admin and token only once.
          command:
            - sh
            - -ec
            - |
              : "$\${INITIAL_USER_EMAIL:?Set ${envNames.glitchTipAdminEmail}}"
              : "$\${INITIAL_USER_PASSWORD:?Set ${envNames.glitchTipAdminPassword}}"
              : "$\${INITIAL_USER_AUTH_TOKEN:?Set ${envNames.glitchTipAuthToken}}"
              : "$\${SECRET_KEY:?Set ${envNames.glitchTipSecretKey}}"
              exec ./bin/start.sh
          restart: unless-stopped
          logging:
            driver: local
          depends_on:
            glitchtip-db:
              condition: service_healthy
          healthcheck:
            test: ["CMD", "python", "healthcheck.py"]
            interval: 2s
            timeout: 6s
            retries: 60
          environment:
            INITIAL_USER_EMAIL: "\${${envNames.glitchTipAdminEmail}:-}"
            INITIAL_USER_PASSWORD: "\${${envNames.glitchTipAdminPassword}:-}"
            INITIAL_USER_AUTH_TOKEN: "${glitchTipToken}"
            GLITCHTIP_URL: \${${envNames.glitchTipUrl}:-http://localhost:${glitchTipPort}}
            GLITCHTIP_RETENTION_DAYS: \${${envNames.glitchTipRetentionDays}:-${defaultGlitchTipRetentionDays}}
            SECRET_KEY: "\${${envNames.glitchTipSecretKey}:-}"
            DATABASE_URL: postgres://glitchtip:${glitchTipPassword}@glitchtip-db:5432/glitchtip
            VALKEY_URL: ""
            ENABLE_USER_REGISTRATION: "False"
            GLITCHTIP_ENABLE_UPTIME: "False"
            GLITCHTIP_ENABLE_LOGS: "False"
          ports:
            - "\${${envNames.glitchTipIp}:-127.0.0.1}:${glitchTipPort}:${glitchTipContainerPort}"
          networks: [errors, errors-db]

        glitchtip-db:
          profiles: [${glitchTipServiceName}]
          image: postgres:17-alpine
          command: postgres -c max_locks_per_transaction=512
          restart: unless-stopped
          logging:
            driver: local
          environment:
            POSTGRES_USER: glitchtip
            POSTGRES_PASSWORD: "${glitchTipPassword}"
          healthcheck:
            test: ["CMD", "pg_isready", "-U", "glitchtip"]
            interval: 2s
            timeout: 3s
            retries: 30
          volumes:
            - glitchtip-database:/var/lib/postgresql/data
          networks: [errors-db]

        ${COMPOSE_DB_SERVICE_NAME}:
          build:
            context: .
            dockerfile: ${cliFileNames.dbDockerfile}
          command: postgres -c shared_preload_libraries=pg_stat_statements -c max_connections=200
          restart: unless-stopped
          environment:
            ${envNames.postgresDatabase}: postgres
            ${envNames.postgresUser}: postgres
            ${envNames.postgresPassword}: ${dockerDbPassword}
          healthcheck:
            test: ["CMD-SHELL", "pg_isready -U $$${envNames.postgresUser} -d $$${envNames.postgresDatabase}"]
            interval: 2s
            timeout: 3s
            retries: 30
          volumes:
            - database:/var/lib/postgresql/data
          networks:
            - runtime

      volumes:
        broker-control:
        workflow-inputs:
          driver: local
          driver_opts:
            type: "\${${envNames.workflowInputRoot}:+none}"
            o: "\${${envNames.workflowInputRoot}:+bind}"
            device: "\${${envNames.workflowInputRoot}:-}"
        database:
        glitchtip-config:
        glitchtip-database:
        prostgles-data:

      networks:
        errors:
        errors-db:
          internal: true
        runtime:
          name: ${networkName}
          driver: bridge
        internal:
          name: ${internalNetworkName}
          driver: bridge
          internal: true`,
      instanceId,
    ),
    [cliFileNames.dockerIgnore]: `
      .env
      .env.*
      .git
      .prostgles
      build
      node_modules
      *.log`,
  } as const;
};

const addBrokerService = (appCompose: string, instanceId: string) => {
  const compose = parseDocument(fixIndent(appCompose));
  const brokerCompose = parseDocument(readCliAsset(brokerComposeFileName));
  const brokerPath = ["services", "broker"];
  compose.setIn(brokerPath, brokerCompose.getIn(brokerPath));
  compose.setIn(
    [...brokerPath, "environment", envNames.instanceId],
    instanceId,
  );
  return compose.toString({ lineWidth: 0 });
};

const getPackageJson = ({
  configId,
  runtimeDependency,
  appLicense,
}: CliTemplateOptions) => ({
  name: configId,
  private: true,
  version: "0.0.0",
  main: "build/src/index.js",
  workspaces: ["src/workflows/*"],
  scripts: {
    build: "npm run lint && tsc --project tsconfig.json",
    dev: "prostgles dev --config .",
    lint: "eslint .",
    "lint:fix": "eslint . --fix",
    format: "prettier --write .",
    "format:check": "prettier --check .",
    start: "prostgles start --config .",
    upgrade: "prostgles upgrade --config .",
    "pretest:e2e": "npm run test:e2e:install",
    "test:e2e":
      "npm run build && tsc -p e2e/tsconfig.json && playwright test --config e2e/playwright.config.ts",
    "test:e2e:install": "playwright install chromium",
    "test:e2e:report": "playwright show-report e2e/playwright-report",
    test: 'npm run build && node --env-file-if-exists=.env --test "build/tests/**/*.test.js"',
  },
  dependencies: {
    [packageJson.name]: runtimeDependency ?? getRuntimeDependency(),
  },
  devDependencies: {
    "@playwright/test": packageJson.devDependencies["@playwright/test"],
    prettier: "^3.4.2",
    ...pickKeys(packageJson.dependencies, ["typescript"]),
    ...pickKeys(packageJson.devDependencies, [
      "@eslint/js",
      "eslint",
      "typescript-eslint",
      "@types/node",
    ]),
  },
  exports: {
    "./generated": {
      types: "./build/generated/index.d.ts",
      default: "./build/generated/index.js",
    },
  },
  license: appLicense,
});

const getRuntimeDependency = () => {
  const runtimePath = resolve(__dirname, "../../../..");
  // Source checkouts can be ahead of the published npm version.
  return existsSync(join(runtimePath, "src/cli/cli.ts")) ?
      `file:${runtimePath}`
    : `^${packageJson.version}`;
};
const eslintConfig = `
  import eslint from "@eslint/js";
  import { configModuleEslintPlugin } from "@prostgles/app/eslint";
  import tseslint from "typescript-eslint";
  import { defineConfig } from "eslint/config";

  export default defineConfig(
    {
      ignores: [
        "build", 
        "${generatedFolderName}", 
        "node_modules", 
        "e2e/test-results",
        "e2e/playwright-report",
        "eslint.config.mjs",
        "src/${servicesFolderName}/*/src",
      ],
    },
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    eslint.configs.recommended,
    tseslint.configs.recommendedTypeChecked,
    {
      files: ["${srcFolderName}/**/*.ts", "${testsFolderName}/**/*.ts", "e2e/**/*.ts"],
      languageOptions: {
        parserOptions: {
          projectService: true,
          tsconfigRootDir: import.meta.dirname,
        },
      },
      plugins: {
        "prostgles-config": configModuleEslintPlugin,
      },
      rules: {
        "no-cond-assign": "error",
        "no-magic-numbers": [
          "warn",
          {
            ignore: [-1, 0, 1],
            ignoreArrayIndexes: true,
            ignoreDefaultValues: true,
            ignoreEnums: true,
            ignoreNumericLiteralTypes: true,
            ignoreReadonlyClassProperties: true,
            ignoreTypeIndexes: true,
          },
        ],
        "no-unused-vars": "off",
        "security/detect-object-injection": "off",
        "@typescript-eslint/no-explicit-any": "off",
        "@typescript-eslint/no-floating-promises": "error",
        "@typescript-eslint/no-unnecessary-condition": "error",
        "@typescript-eslint/no-unused-vars": [
          "error",
          {
            argsIgnorePattern: "^_",
            varsIgnorePattern: "^_",
            caughtErrorsIgnorePattern: "^_",
          },
        ],
      },
    },
    {
      files: ["${srcFolderName}/**/*.ts"],
      rules: { "prostgles-config/config-module": "error" },
    },
    {
      files: ["${srcFolderName}/workflows/**/*.ts"],
      ignores: ["${srcFolderName}/workflows/workflows.ts"],
      extends: [tseslint.configs.disableTypeChecked],
      languageOptions: {
        parserOptions: { projectService: false },
      },
      rules: {
        "prostgles-config/config-module": "off",
        "prostgles-config/workflow-module": "error",
      },
    },
  );`;

type SchemaConfigGuidance = {
  [K in keyof SchemaConfig]: string;
};

type ConnectionGuidance = {
  [K in keyof SchemaConfigConnection]: string;
};

/**
 * This exhaustive map keeps the generated guidance in step with SchemaConfig.
 * Adding or removing a config property requires its guidance to be updated too.
 */
const schemaConfigGuidance = {
  accessControl:
    "Configure `accessControl` as an array of normal rules with explicit `userTypes`, `dbPermissions`, and optional `dbsPermissions`. Omit generated IDs; use `viewPublishedWorkspaces.workspaceNames` and `publishedMethods` to reference existing, uniquely named published resources on this connection.",
  audit:
    'Enable `databaseConfig.sync_users` when using built-in `audit` for row-change history, for example `audit: { tableName: "audit_log", tables: { projects: 1, conditions: 1 } }`. Prostgles-server creates an append-only audit table and PostgreSQL triggers; the UI exposes history from row cards. Do not recreate this with audit tables, hooks, or calls in every function. Omit `tables` to audit all eligible tables; use `excludeColumns` for sensitive fields and `idColumns` for tables without primary keys. Keep domain events such as approval reasons separate when row history alone is insufficient. Audit read permissions still need to respect application access boundaries. When replacing custom audit hooks, preserve existing history and workflow reasons; use a new managed audit table instead of reusing an incompatible application table.',
  connection:
    "Keep non-secret connection presentation settings in `connection`; database URLs belong in `.env`.",
  databaseConfig:
    "Use `databaseConfig` for host-managed database features such as file storage and REST access.",
  schemaDiagram:
    "Use `schemaDiagram` to seed shared table positions and the viewport. Later syncs preserve edits and resets.",
  functions:
    "Use top-level `functions` for explicit workflow actions, privileged operations, and server-only business logic. Prefer built-in table insert/edit forms for ordinary CRUD instead of wrapping each insert or update in a function.",
  id: "Keep `id` stable because it identifies the deployed configuration.",
  llmCredentials:
    'Use the optional non-empty `llmCredentials` array to upsert credentials by name. Use `{ provider: "OpenAI", apiKey }` for a built-in provider or `{ provider: "Custom", providerName, endpoint, apiKey }` for a custom endpoint. Names default to the provider name. Set a distinct `name` for each key on the same provider and reference it in access rules. Read API keys from environment variables.',
  joins:
    "Omit `joins` and use inferred foreign-key joins by default, including composite foreign keys and junction tables. The top-level `joins` option is experimental; do not enumerate existing FK relationships. An explicit path with `on` selects a known relationship; it does not define a new non-FK join. When a permission filter requires a non-FK relationship, declare only that relationship and verify the resolved server retains other inferred FK joins. Older servers suppress inferred joins involving either custom-join table; fix/upgrade the source package instead of enumerating the schema's joins.",
  onInitSQL:
    "Use `onInitSQL` only for SQL initialization that cannot be expressed by `tableConfig`.",
  onMount:
    "Use `onMount` for startup integration work and return cleanup logic when resources are opened.",
  services:
    "Register Docker-backed runtimes with `services` so Prostgles can expose and control them.",
  tableConfig:
    "Define tables and columns in `tableConfig`, including constraints and indexes.",
  tableConfigMigrations:
    "For schema changes that transform existing data, add an immutable numbered file in `src/migrations`; the CLI loads its compiled callback before applying the latest `tableConfig`.",
  tableHooks:
    "Define `tableHooks` as a separate top-level config property. Do not implement authorization in table hooks; enforce user, role, ownership, and tenant access through `accessControl`.",
  watchSchemaType:
    "Set `watchSchemaType` only when schema watching must differ from the default.",
  workspaces:
    "Define typed `workspaces` as useful default dashboards that bring related data together.",
} satisfies SchemaConfigGuidance;

const connectionGuidance = {
  db_schema_filter:
    "Use `connection.db_schema_filter` only for connection-level schema visibility.",
  display_options:
    "Use `connection.display_options` for connection-wide display behavior.",
  table_options:
    "Configure `connection.table_options` for application-owned tables where defaults need improvement. Add useful labels, icons, column renderers, styles, and `card` layouts. Preserve built-in display options for managed tables; omit overrides unless a specific application requirement improves on them.",
} satisfies ConnectionGuidance;

const getCliAgentsFile = () => `
  # Prostgles application

  This repository is a Prostgles config project: a typed TypeScript definition of a PostgreSQL-backed application or internal tool. Prostgles is the framework, not the application itself. It makes internal tools easier to build by providing the web UI, authentication, realtime transport, database connections, and deployment lifecycle; the user decides what the application does and this repository defines it.

  This project owns the application's database schema and behavior: permissions, display options, workspaces, server functions, hooks, migrations, and optional Docker services. There is normally no separate frontend or HTTP server to build; Prostgles derives the database UI and typed client API from this config.

  Treat \`src/index.ts\` as the composition root. Keep feature definitions in focused modules under \`src/\`, then assemble them into the default-exported config. Treat \`generated/DBGeneratedSchema.ts\` as generated output: use its types, but do not hand-edit it. Keep credentials and database URLs in \`.env\`, never in the config.

  ## Non-negotiable architecture

  | Concern | Owner |
  | --- | --- |
  | User, role, ownership, and tenant authorization | \`accessControl\` |
  | Universal data integrity | PostgreSQL constraints defined through \`tableConfig\` |
  | Transactional application validation and mutation side effects | \`tableHooks\` |
  | Explicit business workflows and privileged operations | \`functions\` |
  | Row-change history | Built-in \`audit\` |

  Keep these boundaries explicit. Do not introduce a reusable abstraction until at least two concrete, valid uses exist.

  Prefer readability over speculative micro-optimisations. Do not add complexity for negligible gains, such as wrapping two cheap lookup queries in \`Promise.all\` just to save a few milliseconds. Use sequential awaits by default for such queries; introduce parallelism, caching, or other optimisations only when a measured bottleneck or clear performance requirement justifies the readability cost.

  ## Config structure

  - Import \`DBGeneratedSchema\` from \`generated/DBGeneratedSchema\`, create the typed config helper with \`const prostgles = defineConfig<DBGeneratedSchema>()\`, and default-export \`prostgles({ ... })\`. Keep the helper name \`prostgles\` so function return types can be discovered during schema generation.
  - Run \`npm run dev\` after schema or function changes. It rebuilds the config and refreshes \`generated/DBGeneratedSchema.ts\`, including \`GeneratedFunctionSchema\` for clients.
  - Read the resolved type declarations and JSDoc for config APIs such as \`tableConfig\`, \`tableHooks\`, and \`functions\`. Where you are not fully confident about behavior, inspect the **resolved package declaration/source** in the installed Prostgles packages instead of guessing.
  - ${schemaConfigGuidance.id}
  - ${schemaConfigGuidance.connection} ${connectionGuidance.db_schema_filter} ${connectionGuidance.display_options}
  - ${schemaConfigGuidance.databaseConfig}
  - ${schemaConfigGuidance.schemaDiagram}
  - ${schemaConfigGuidance.audit}
  - ${schemaConfigGuidance.accessControl}
  - ${schemaConfigGuidance.watchSchemaType}
  - ${schemaConfigGuidance.onInitSQL} ${schemaConfigGuidance.onMount}

  ## Jobs

  - Configure durable background work with top-level \`jobs: { definitions, tableName? }\`; the managed table defaults to \`prostgles_jobs\`. CLI config reloads update job definitions. The built-in \`extractFileText\` job name is reserved when file text extraction is enabled.
  - Define jobs with \`createJobDefiner<DBGeneratedSchema, ProstglesContext<typeof services>>()\` from \`@prostgles/app\`. The Jobs card uses the title (or default action text), icon, and color of the job’s startOrRetry control. Set any of these on the CLI job’s optional \`display: { title?, icon?, color? }\` to override the card defaults. Row controls inherit missing function titles and button defaults from the job. Jobs without a configured title show their name. Put the trigger fields directly on the job. Row jobs use \`{ type: "row", table, on: { insert: true, update: ["status"] }, jobIdColumn?, when? }\`. Generated \`afterEach\` hooks enqueue jobs before application \`afterEach\` hooks, in the same transaction. Jobs run after commit; rollback removes the queued work and raw SQL bypasses these triggers. Use \`on.update\` to watch specific fields for changes so progress and result writes do not enqueue the job again. Omit \`on\` for explicit starts only.
  - To assign a registered workflow to any job, bind \`const defineWorkflowJob = createWorkflowJobDefiner<DBGeneratedSchema, typeof workflows>();\` once per project. Use \`workflow: { key, getInput: ({ row, params, run }) => ({ ... }) }\`. Workflows inherit the job user. Row and manual jobs default to the caller. Set job-level \`runAs: { userId }\` for a fixed user or \`runAs: "owner"\` for the active admin who owns configured resources. Scheduled workflows require one of these options. Restrict who can start the job and which inputs it accepts. The helper forwards cancellation, progress, logs and warnings and publishes the workflow key for job controls. Set \`workflow.autoApproveAllTools\` when required.
  - Set \`jobIdColumn\` to a non-primary-key UUID column with a foreign key to the jobs table, for example \`job_id: "uuid REFERENCES prostgles_jobs(id)"\`. It stores the job ID atomically, including on reruns. Link updates run normal table hooks and can trigger other jobs; the originating job hook prevents its own recursion. Throwing from a transactional link hook rolls back the mutation and queued job. The linked ID is included in mutation results. Guard result updates with \`{ id: row.id, job_id: run.id }\` when a newer run may supersede the current one. Managed file extraction uses \`text_extraction_job_id\` for this guard.
  - Scheduled jobs use \`{ type: "schedule", cron, timezone?, retention }\`. Missed occurrences while all workers are stopped are skipped. Manual jobs use \`{ type: "manual", retention }\`. \`run\` receives \`row\` (re-fetched on each attempt, absent for schedules), \`params\`, \`dbo\`, \`user\`, \`context\`, \`run\`, \`signal\`, \`progress\`, \`progressMessage\`, \`checkpoint\`, and \`fail\`. Use \`await progressMessage("Processing…")\` for the live row-button label. Params use JSONB column definitions and each needs a default or \`optional: true\`.
  - In jobs and workflows, use \`await log("Connected")\` for timestamped messages in expanded job details. Standalone workflows keep messages in their run log. Jobs also support \`await log(lines)\` and retain recent entries across attempts. In jobs use \`await logProgress("Uploading", { done: 0, total: 10 })\` to log a milestone and update live progress together. Counts are optional. Keep frequent progress updates in \`progressMessage\` or \`progressWithMessage\`. Exclude secrets and grant select access to \`logs\` only to authorized readers.
  - In jobs and workflows, use \`await warn("Missing download link")\` for a non-fatal issue that needs attention. Warnings appear immediately, clear on retry and allow dependent jobs to run on success. Grant select access to \`warnings\` for users who may read these messages. Standalone workflows record warnings in their run log.
  - Return a JSON value from \`run\` to store it in the job’s \`output\` when it succeeds. Returning nothing leaves \`output\` null; failed and cancelled jobs have no output.
  - Set \`retry: { maxAttempts, backoff, delayMs }\` explicitly when recovery is required. The default is one attempt. Jobs may repeat after failures or worker interruption, so make effects idempotent. \`fail(reason)\` stops retries. \`concurrency\` defaults to 1 across workers and runs for the same job/row key are serialized. \`onConflict\` supports \`queue\` (default), \`replace\`, and \`skip\`. Row jobs also support \`reject\` to fail immediately on a conflict.
  - Cancellation and \`timeoutMs\` are cooperative: pass \`signal\` into service requests as their second argument, \`{ signal }\`, and check it before persisting results. \`replace\` requests cancellation; it cannot undo external effects. Persist inputs or immutable revision IDs instead of relying on upload buffers or a snapshot of the triggering row.
  - \`runAs\` defaults to \`"system"\`; use \`"user"\` for work that must obey the triggering/rerunning user's current permissions. Use \`{ userId }\` for a fixed user, including the trigger row lookup. Start work through a configured row mutation, schedule, or published job control. The instance also exposes \`jobs.get\`, \`jobs.cancel\`, and \`jobs.rerun\`; job-table read permissions do not authorize these server operations.

  ### Row job controls

  - Import \`createJobControlFunctionDefiner\` from \`@prostgles/app\` and bind it to the same definitions passed to \`jobs.definitions\`: \`const defineJobControl = createJobControlFunctionDefiner<DBGeneratedSchema, ProstglesContext<typeof services>>()(jobDefinitions);\`. Preserve inferred definition types so job names and callback rows stay typed. Controls support manual jobs and row jobs with \`jobIdColumn\`.
  - Publish one control per job in a function group's \`functions\`, for example \`processOrder: defineJobControl({ jobName: "processOrder", operation: ["startOrRetry", "cancel", "rerun"] })\`. Call it with \`{ row: { id }, operation: "startOrRetry" }\` (include every primary-key column) or \`{ jobId, operation: "cancel" }\` for a linked run. Both return \`{ jobId }\`. Use separate functions when operations need different permissions. A fixed string operation is omitted from the call.
  - \`startOrRetry\` starts an unlinked row or creates a new run after \`failed\`/\`cancelled\`; \`rerun\` creates a new run only after \`succeeded\`; \`cancel\` requests cancellation only during \`pending\`/\`running\`. Cancellation is cooperative, so a running job may remain running until it observes its signal. The server rechecks status and row access transactionally; UI disabling is only feedback.
  - Function publication controls who may invoke each operation, and the caller must be able to read the target row and its primary key. The helper uses privileged transactional handlers after those checks. Its optional \`run: async ({ row, operation, dbx, context }) => { ... }\` prepares or validates the locked row before the operation. Throwing rolls back preparation and the operation. Use \`dbx\` for those writes and preserve the target row and job link. Keep role/tenant permissions in \`accessControl\` and function publication.
  - Without a saved column selection or an explicit action-column format, the UI supplies one Actions column with job controls first, followed by stored actions and other published row methods. Stored action columns are hidden from the default view to avoid duplicate buttons. Explicit column selections and formats take precedence. Job-ID references default to the managed job table's \`referenceDisplay: { columns: [{ name: "status" }] }\`; customize \`referenceDisplay\` or the source column to override it.
  - Published controls for the same job render as one button, with cancel/retry/rerun in its details popup. Keep methods for the same job together; do not split them into separate action columns. All controls using the same job table and job-ID column share one job-state lookup.
  - Set \`cardPlacement: "header"\` or \`"body"\` in \`display.action.defaultValue\` or a condition's \`value\` to place the row action with its configured text, icon and styling. By default, successful jobs open their details from a compact header button using the action icon or a check icon.
  - Avoid repeating job method names: set a column's \`renderAs\` or workspace \`format\` to \`{ type: "ActionColumns", params: { actions: [{ methodsForJobColumn: "condition_extraction_job_id" }] } }\`. This resolves published controls for that job-ID column on the current table. It can be combined with other actions; explicit \`methodName\` entries remain supported and controls for the same job stay grouped. Hide duplicate stored/action columns when placing the same job elsewhere.
  - Source rows open job details. Jobs-table controls run in one click unless they have an input form. Set \`display.action.mustConfirm: true\` on a job control or \`mustConfirm: true\` on a jobs-table action column to require confirmation when there is no form. Job controls reject \`runImmediately\`. During work they show \`progress_message\` (or Queued/Running), after success green Complete, and after failure/cancellation Retry. Existing jobs remain inspectable; the popup enables operations only in allowed states. Customize labels via \`display.action.job: { runningText, succeededText, retryText }\` and initial styling via \`display.action.defaultValue\`. For cancel, \`runningText\` labels Cancel; for rerun, \`succeededText\` labels Rerun. Additional configured disabled reasons still apply.
  - Grant appropriate job-table select access to \`id\`, \`status\`, and \`progress_message\`, plus optional \`cancel_requested\` and filter access for the row's job-link join. Scope job reads to authorized rows. Do not maintain a second job-status field or hand-build conditional controls.

  ## Alerts

  - Configure scheduled notifications with top-level \`alerts: { channels, rules?, tableName? }\`. For in-app notifications, use \`channels: { inApp: { type: "inApp" } }\` and select \`channels: ["inApp"]\` on each rule. Keep configured rule keys stable: each seeds one shared alert, and later config syncs preserve UI edits to existing alerts.
  - Each rule needs \`name\`, \`enabled\`, \`schedule: { cron, timezone }\`, \`userFilter\`, and \`channels\`. \`userFilter\` is a normal Prostgles filter selecting active recipients at each occurrence. It selects who receives an alert; the query determines which records to include.
  - Alert queries run with each recipient's current \`accessControl\` table, column, and row permissions. Admin recipients retain their normal admin access. Configure authorization through \`accessControl\`; alerts have no separate \`permissionScope\` option. Add ordinary query conditions when a reminder needs a narrower set of records than the recipient can access.
  - Use \`query\` and \`template\` for saved, UI-editable alerts. A query sends only when it returns rows. \`query.filter\` and optional \`query.having\` use the UI's grouped detailed-filter format: \`{ $and: [...] }\` or \`{ $or: [...] }\`, with conditions such as \`{ fieldName: "status", type: "=", value: "pending" }\`. These compile to normal Prostgles filters, including joined and function filters. Raw \`$filter\` expressions belong in normal database calls; use the detailed-filter representation below in a saved alert.
  - Relative dates use the existing \`$age\` or \`$ageNow\` filters, evaluated by PostgreSQL on every execution. \`$age\` measures from the start of the database's current day; \`$ageNow\` measures from the current timestamp. Future dates have negative ages. Alert-specific \`$ref\`, \`$date\`, and \`$if\` bindings are not supported.
  - For deadline reminders, use \`query.reminder: { dateColumn: "due_date", daysBefore: [14, 7, 1, 0], includeOverdue: false }\` with a daily schedule. The column must be a PostgreSQL date. Each run matches only the listed calendar offsets and applies the usual query filter. Zero means the due date. Set \`includeOverdue: true\` to also match past deadlines on every run. Null dates never match.
  - \`schedule.timezone\` controls the schedule and the calendar day for reminders. It does not change the database session timezone used by age filters. Templates and callbacks receive \`localDate\` as a \`YYYY-MM-DD\` string for the scheduled occurrence, or today when previewing.

  This saved query selects tasks overdue by at least seven days, using the standard age filter controls:

  \`\`\`ts
  import type { AlertQueryDefinition } from "@prostgles/app";
  import type { DBGeneratedSchema } from "../${generatedFolderName}/${cliFileNames.dbGeneratedSchema.slice(0, -3)}";

  const overdueQuery = {
    table: "tasks",
    filter: {
      $and: [{
        fieldName: "due_date",
        type: "$age",
        value: "7 days",
        complexFilter: {
          type: "controlled",
          funcName: "$age",
          argsLeftToRight: true,
          comparator: ">=",
        },
      }],
    },
    select: ["id", "title", "due_date"],
  } satisfies AlertQueryDefinition<DBGeneratedSchema>["query"];
  \`\`\`

  - For tasks due within the next seven days, combine two age conditions: \`>= "-7 days"\` and \`<= "0 days"\`. Both boundaries are inclusive.
  - Set the rule's \`query: overdueQuery\` and provide \`template: { title, body, data }\`. Templates can reference \`{{rows.length}}\`, \`{{rows.0.title}}\`, \`{{recipientId}}\`, and \`{{localDate}}\`. To render every row, define \`data: { tasks: { text: "{{title}}: {{due_date}}", separator: "\\n" } }\` and use \`{{data.tasks}}\` in the body. Optional \`deduplicate: { key: ["id"], for: "24h" }\` suppresses previously sent items per recipient and channel; select every key column in the query.
  - For logic that cannot be expressed as a saved query, use a configured \`prepare({ clientDb, recipientId, localDate, signal })\` callback instead of \`query\`/\`template\`. Read through the recipient-scoped \`clientDb\` and return \`{ title, body }\` or \`null\` to skip. Callbacks remain in trusted config and do not support automatic query-row deduplication.

  ## Access control

  - Each user type may appear in only one config rule. Keep \`public\` in its own rule; it cannot be combined with non-public user types. Table hooks validate this on access-rule user-type inserts and updates.
  - CLI sync persists access rules in the same tables used by the UI editor. UI edits take effect, but the next sync replaces this connection's rules from config; omitted or empty \`accessControl\` clears them. Rules still linked to other connections are preserved.
  - Reference shared dashboards with \`dbsPermissions.viewPublishedWorkspaces.workspaceNames\`. Matching top-level \`workspaces\` are persisted under an admin owner before resolving permissions. Resource names must resolve uniquely; \`publishedMethods\` refers to existing published functions on this connection, separate from top-level \`functions\`.
  - Define authorization in \`accessControl\` using explicit per-table \`select\`, \`insert\`, \`update\`, and \`delete\` permissions. Use \`type: "Custom"\` with \`customTables\` for granular access. Do not put authorization checks in \`beforeEach\`, \`afterEach\`, or \`afterAll\` hooks, including admin-only mutation checks.
  - Read the resolved \`SchemaConfigAccessControl\` and rule types before implementing permissions. Each CLI rule contains \`userTypes\` and \`dbPermissions\`: \`forcedFilterDetailed\`, \`checkFilterDetailed\`, and \`forcedDataDetail\` map to the server's \`forcedFilter\`, \`checkFilter\`, and \`forcedData\`. Use the config property names and inspect their filter/context syntax rather than copying raw server publish rules.
  - Forced filters restrict which existing rows a user can select, update, or delete. Apply ownership, tenant, and related-table membership restrictions to every relevant operation; select permissions alone do not protect writes.
  - Check filters require inserted or updated rows to satisfy the permission condition or the write fails. Use them to prevent linking to an unauthorized parent or moving a row into another tenant/project. For updates, combine a forced filter on existing rows with a check filter on the resulting rows.
  - Joined permission filters support nested \`$and\`/\`$or\` groups inside their \`filter\`. Put current-user and allowed-role conditions inside one \`$existsJoined\` so they must match the same membership row; separate existence checks can match different users. Ensure the join correlates every scope key, such as both project and discipline.
  - Forced data supplies trusted insert/update values and overrides client input, such as the authenticated user's ID or a fixed status. Use server context for identity values; never trust a client-supplied owner or tenant ID. Configure insert and update rules as needed.
  - Use \`fields\` to limit readable/writable columns, \`filterFields\` to limit query filter columns, \`orderByFields\` for selectable sort columns, and update \`dynamicFields\` when editable columns depend on the row. Grant only the operations and fields required by the workflow.
  - Verify permissions through authenticated deployment tests: allowed and denied reads/writes, cross-tenant access, forged ownership values, and unauthorized foreign-key changes. Hooks are for application validation and transactional side effects; they are not the authorization boundary.

  ## LLM agents

  - Agentic workflows are finite jobs: process available inputs, persist results, and finish. Never poll or subscribe to database rows or job status while waiting for future data; polling helpers such as \`waitForDocumentText\` flood workflow logs. Put dependent work in a separate row-triggered job that starts an agentic workflow when its inputs are ready (for example, after extracted text is saved). Keep persistent reactive behavior in services or the UI. Do not add database subscriptions to the workflow SDK to support waiting.
  - ${schemaConfigGuidance.llmCredentials}
  - Use \`accessControl[].allowedCredentials\` and \`allowedPrompts\` to reference credentials and prompts by name. Set \`llm_budget: { amount_usd: 10, interval: "7 days" }\` to limit cumulative spend across credentials.
  - In a server function, call \`ctx.context.startAgent({ prompt, input, outputSchema })\`, where \`ctx\` is the function's second argument. This uses Prostgles' configured models and credentials and inherits the caller's identity from the execution context. The returned object is typed from \`outputSchema\`.
  - For agentic work triggered by a mutation, use a table \`afterCommit\` hook. Its \`run\` callback receives the committed \`rows\`, \`context\`, \`localParams\`, and \`getClientDBHandlers\`. Resolve permission-checked database handlers with \`await getClientDBHandlers({ userId }, undefined)\`; derive \`userId\` from trusted hook context or committed ownership data, never arbitrary client input.
  - \`startAgent\` requires a user and invocation in the execution context, but no HTTP or socket request. Database tools resolve permission-checked handlers from that user's ID. Internal mutations without an execution user cannot start an agent implicitly.
  - Read the resolved \`ProstglesContext\` and agent option types before adding tools or database access. \`startAgent\` also accepts \`signal\` and \`timeout\` in milliseconds; tool auto-approval defaults to false.

  ## Services

  - If a server function needs a non-Node.js runtime or system dependencies, implement that work as a service instead of running it directly in the function.
  - Define services under \`src/services/<serviceName>/\`, with the typed \`*.service.ts\` definition beside a \`src/\` Docker build context. Declare a health check and typed endpoints for every operation the app calls.
  - Export the named services map from \`src/services/services.ts\` and import its named export \`services\` in the app config for type inference. Service definitions can share modules inside \`src/services/\` and must load without the app's runtime environment.
  - Prostgles injects the host-owned service manager as \`context.serviceManager\` in \`onMount\`, table hooks, and server functions. In a function's \`run\` callback, destructure it from the function context with \`run: async (input, { context }) => { ... }\`.
  - Call \`context.serviceManager.getServiceWithRetries(serviceName)\` before using an endpoint. This is the instance shown in the Prostgles Services UI; do not construct another \`ServiceManager\`.

  ## Typed database object

  - Database handlers are schema-typed, but their permissions and transaction scope depend on where they come from. Default function \`dbo\` and \`clientDb\` use \`DBHandlerServerRestricted<DBGeneratedSchema>\`; privileged server \`dbo\` uses \`DBHandlerServer<DBGeneratedSchema>\`. A shared variable name or schema type does not imply shared privileges.

  | Context | Handler and transaction scope |
  | --- | --- |
  | Default server function | \`dbo\` enforces the caller's table permissions. Use the separate \`withClientDbTx(async (dbx) => ...)\` context helper for permission-checked transactions; this \`dbo\` has no \`tx\`. |
  | Explicitly unrestricted function | \`dbo\` and \`dbo.tx\` are privileged and bypass caller table permissions; \`db\` and \`sql\` expose raw SQL. Use only for deliberately privileged operations. |
  | \`onMount\` | Privileged \`dbo\`; use \`dbo.tx\` for atomic server initialization work. It is not a caller-scoped handler to capture for later user requests. |
  | Transactional table hook | Use supplied privileged \`dbx\` table handlers for related integrity writes in the existing mutation transaction. \`tx\` is the raw PostgreSQL transaction, not a table handler or transaction starter. |
  | \`afterCommit\` hook | \`dbo\`/\`db\` are privileged, non-transactional handlers; the original transaction has ended. Resolve user handlers with \`getClientDBHandlers\` for permission-checked follow-up work. |
  | Job \`run\` callback | \`dbo\` is privileged for \`runAs: "system"\` (default). For user runs, \`dbo\` enforces the user's current permissions and \`dbo.tx\` wraps \`withClientDbTx\`. |

  - Keep the schema and context generics connected when moving code into separate modules. Use \`ProstglesOnMount<DBGeneratedSchema, typeof services>\` for \`onMount\`, \`TableHooks<DBGeneratedSchema, ProstglesContext<typeof services>>\` for hooks, and \`createFunctionGroupDefinerWithContext<DBGeneratedSchema, ProstglesContext<typeof services>>()\` or \`createFunctionsDefinerWithContext<DBGeneratedSchema, ProstglesContext<typeof services>>()\` for functions that use app services.
  - Prefer typed \`dbo\` table handlers and let TypeScript infer values. Casts should be very rare; before adding one, check the table definition, JSONB schema, generated schema, and helper generic.
  - Use the same table-handler APIs on a hook's \`dbx\` to keep work in the mutation transaction. Before writing per-row loops, manual joins, or raw SQL, check the installed \`prostgles-types\` declarations (\`TableHandler\`, \`SelectParams\`, \`FullFilter\`, \`InsertParams\`, \`InsertDataWithNested\`) and \`prostgles-server\` implementation for built-in support. Client and restricted server-function handlers expose only the operations allowed by their permissions.
  - Bulk inserts: use \`insertMany(rows, params?)\` for multiple rows, rather than calling \`insert\` in a loop or \`Promise.all\`. For example, \`if (disciplines.length) await dbx.project_members.insertMany(disciplines.map(discipline_id => ({ project_id: row.id, discipline_id })));\`. Include any other required columns from your schema. Use \`insert(row, params?)\` for one row and \`{ returning: ["id"] }\` when you need inserted IDs without re-querying.
  - Bulk updates/deletes: use \`update(filter, data, params?)\` or \`delete(filter, params?)\` to affect all matching rows, including filters such as \`{ id: { $in: ids } }\`. Use \`updateBatch([[filter, data], ...], params?)\` when each update needs different data. \`upsert(filter, data, params?)\` inserts or updates a matching record; inserts also support \`onConflict\` options. Check their documented conflict semantics and the table's unique constraints before choosing one.
  - Nested inserts: \`insert\` and \`insertMany\` can create related rows through foreign-key relationships in one transaction. For example, with \`project_members.project_id REFERENCES projects(id)\`, \`dbx.projects.insert({ name: "Example", project_members: [{ discipline_id }] }, { returning: "*" })\` creates the project and its member, propagating the parent key. Use actual related table names and required fields; do not manually insert a parent and loop over children when a nested insert fits.
  - The runtime also supports inserting a referenced row through an FK column, for example \`tasks.insert({ title: "Example", project_id: { name: "New project" } })\`. This creates a new project, not a link to an existing one; pass an existing ID to link instead. Relationship ambiguity and nested-insert permissions still apply. The installed types may not fully express FK-column nested objects: inspect the resolved declarations and propose fixing \`prostgles-types\`/\`prostgles-server\` rather than adding broad casts or app-level workarounds.
  - Reads: use \`find\`, \`findOne\`, and \`count\` with typed filters and \`select\`, \`orderBy\`, \`limit\`, and \`offset\` options. Filters support operators such as \`$in\`, \`$ilike\`, \`$and\`, and \`$or\`. Request only needed columns and use \`count\` rather than fetching rows to count them.
  - Relational reads and aggregates: selects support nested related-table results, explicit \`$leftJoin\`/\`$innerJoin\` paths, and aggregate functions such as \`$count\` and \`$sum\` with \`groupBy\`. Prefer these to per-row lookups or client-side aggregation; inspect \`SelectParams\` and installed examples for the exact syntax and join path when multiple foreign keys exist.
  - For multi-step writes in a default server function, use \`withClientDbTx\` (see Server-side functions). Use only the callback's handlers for transactional operations; calls through the outer \`dbo\`/\`clientDb\` do not join that transaction. Await every operation and do not retain transaction handlers after the callback finishes. Inside transactional hooks, use the existing \`dbx\` instead of starting another transaction. Raw SQL bypasses table-handler hooks and publish rules; prefer table handlers when they express the operation.
  - \`getClientDBHandlers\` returns \`{ clientDb, withClientDbTx, clientSql, clientMethods, clientSchema }\`. \`clientDb\` exposes permitted table operations; \`withClientDbTx\` supplies the same permission checks inside a transaction; \`clientSql\` and \`clientMethods\` remain subject to SQL/function permissions. In an unrestricted function, \`await getClientDBHandlers(undefined)\` uses the bound caller (the argument is an optional permission scope). On a Prostgles instance or in \`afterCommit\`, use \`await getClientDBHandlers(clientReq, undefined)\` or \`await getClientDBHandlers({ userId }, undefined)\` with a trusted identity. These signatures are different; do not pass a user/request to the function-context version.
  - For live UI or persistent service updates, use realtime \`subscribe\` and \`subscribeOne\` on database handlers, for example \`dbo.orders.subscribe(filter, params, onData)\`. Keep the returned subscription handler and call \`unsubscribe()\` during cleanup; an \`onMount\` callback can return that cleanup function.

  ## Project structure

  - Keep \`src/index.ts\` focused on composing and exporting the config.
  - Put access rules in \`src/accessControl/\`, server functions in \`src/functions/\`, jobs in \`src/jobs/\`, and each table's definitions, display metadata, and hooks together in \`src/tables/<tableName>/\` as \`<tableName>.tableConfig.ts\`, \`<tableName>.tableOptions.ts\`, and \`<tableName>.tableHooks.ts\`. Add domain subfolders when a folder becomes crowded.
  - Semantic modules require a named export derived from their filename: \`orders.tableConfig.ts\` exports \`ordersTableConfig\`, \`customers.tableOptions.ts\` exports \`customersTableOptions\`, and \`users.tableHooks.ts\` exports \`usersTableHooks\`. Convert hyphenated or underscored stems to camelCase; do not repeat a role suffix already present in the stem, so \`myService.service.ts\` exports \`myService\`.
  - Numbered migrations instead use \`src/migrations/<number>_<description>.migration.ts\`, for example \`0002_rename_customer.migration.ts\`, with unique positive integer versions and a default-exported callback checked with \`satisfies OnMigrate\` (import the type from \`@prostgles/app\`). ESLint and CLI compilation validate these conventions. Keep helpers outside this folder; subfolders are not loaded.
  - The CLI automatically loads \`build/src/migrations\` when \`tableConfigMigrations.migrations\` is omitted. An empty folder disables numbered migrations. Explicit numbered migration arrays take precedence; legacy \`version\`/\`onMigrate\` configuration is rejected. Fresh databases baseline all files without running them; existing databases without numbered history require an explicit \`tableConfigMigrations: { baseline: N }\` (use 0 to run all files). Set this deliberately when adopting numbered migrations, then remove it after adoption.
  - Migrations receive \`{ db, oldVersion, getConstraints }\`; use the transaction-scoped \`db\` for all changes. They run in numeric order before the latest \`tableConfig\`, so include intermediate schema changes when needed. Keep applied files and imported helpers unchanged; add a new higher-numbered file for later changes. Restart after editing a loaded migration. Use \`onMount\` or test seeds for fresh-database data, since baselined callbacks do not execute.
  - Each \`*.tableConfig.ts\` or \`*.tableOptions.ts\` exports only the entry for the table named by its filename, matching \`TableConfig[string]\` or \`TableDisplayConfig[string]\`. For example, \`users.tableOptions.ts\` exports \`usersTableOptions = { label: "Users" } satisfies TableDisplayConfig[string]\`, without a wrapping \`users\` key. Prefer \`satisfies\` or a type annotation to check definitions where they are written.
  - Assemble table imports in \`src/tables/tableConfig.ts\`, \`src/tables/tableOptions.ts\`, and \`src/tables/tableHooks.ts\`, exporting \`tableConfig\`, \`tableOptions\`, and \`tableHooks\` maps. For example, import \`usersTableOptions\` from \`./users/users.tableOptions\` and export \`tableOptions = { users: usersTableOptions } satisfies TableDisplayConfig\`. Each entry must reference its matching module's named export; inline definitions and spreads are rejected. Use these maps in \`src/index.ts\`; do not create \`tables.tableOptions.ts\` or other multi-table semantic modules.
  - Each \`*.tableHooks.ts\` exports only its table's hook definition, checked with \`TableHooks<DBGeneratedSchema, ProstglesContext<typeof services>>["tableName"]\`; keep the wrapping table-name keys in \`tableHooks.ts\`. Export a \`SchemaConfigAccessControl[]\` from \`*.accessControl.ts\` and a \`ProstglesService\` from \`*.service.ts\`.
  - Distinguish individual \`*.function.ts\` definitions, \`*.functions.ts\` function maps, and \`*.functionGroup.ts\` permission groups. Their exports are named \`deployProjectFunction\`, \`projectFunctions\`, and \`projectFunctionGroup\` for the corresponding filename stems. Use the existing schema/context-aware function definers to preserve input and return inference.
  - Keep each job in \`src/jobs/<jobName>.job.ts\`: \`processOrder.job.ts\` exports \`processOrderJob\`, a single definition created with \`createJobDefiner<DBGeneratedSchema, ProstglesContext<typeof services>>()\`. Assemble named imports in \`src/jobs/jobs.ts\` as \`export const jobs = { processOrder: processOrderJob }\`, using filename stems as job keys. Inline definitions, spreads, and mismatched imports are rejected. When enabling jobs, import this map in \`src/index.ts\` and pass \`jobs: { definitions: jobs }\`.
  - In a named \`*.workflow.ts\` file, import \`defineAgenticWorkflow\` from \`${WORKFLOW_MODULE_NAME}\` and export \`const workflow = defineAgenticWorkflow(...)\`. Map each key in \`src/workflows/workflows.ts\` to \`() => import("./<key>.workflow.js")\` or \`() => import("./<key>/<key>.workflow.js")\`. Pass the named workflows map to the app config. Put a workflow's npm dependencies in the nested folder's package.json. The project installs them as npm workspaces. The host reads the mapped source without running it. Prostgles generates database and MCP types in \`${generatedFolderName}/${WORKFLOW_TYPES_FILE_NAME}\`.
  - Keep private helpers in their module. Shared helpers may use ordinary sibling files such as \`tables/tasks/categoryColumns.ts\`; helpers used across concerns belong in descriptive domain modules such as \`shared/planningCategories.ts\`. These files may export multiple related values and do not have a configuration-module type requirement. Supporting types and related constants may also be exported alongside a module's primary configuration export.
  - \`npm run lint\`, CLI startup, and CLI reloads check semantic export names and their actual TypeScript types, including unused semantic modules. Run \`npm run lint\` before committing.

  ## Local development

  - For disposable development or UI checks, use \`npm run dev -- --temp-db\` or \`npm start -- --temp-db\`. The CLI manages PostgreSQL using the same helper as tests; no database URLs or manual Docker commands are needed. Docker must be available.
  - Each command creates fresh state and project databases, overrides database URLs from the environment, and removes its container on exit. Dev reloads keep the databases until the command stops. Use normal dev/start with configured URLs only when persistent data is required.
  - PostgreSQL logs are saved under \`.prostgles/test-logs/\`; the CLI prints the exact path. Logs remain after cleanup. Inspect these logs when database setup fails instead of starting another container.

  ## Tests

  - Do not manually start PostgreSQL containers for tests. Run the existing \`npm test\` workflow directly; it provisions and cleans up its own databases. Build and lint commands do not need a database.
  - Run \`npm test\` before committing. Tests use \`@prostgles/app/testing\` to start the real app against fresh state and project databases without opening the UI.
  - For browser workflows, use \`e2e/AGENTS.md\`, \`npm run test:e2e\`, and the shared \`@prostgles/app/testing/ui\` helpers. Play passing and failing test videos with \`npm run test:e2e:report\`.
  - Keep deployment tests in \`tests/\`. Each call to \`createTestDeployment\` uses the current app directory and its \`DB.Dockerfile\` when present, starts a disposable PostgreSQL Docker container bound only to \`127.0.0.1\`, creates fresh state and project databases, and removes the container during cleanup. Set \`${envNames.testPostgresImage}\` only to override the Dockerfile. To inspect test data, set ${envNames.e2ePgServerUrl} and ${envNames.e2eDbNamesPrefix} in the app’s .env: the helper recreates <prefix>_state_db and <prefix>_app_db before each deployment and retains them after success or failure. Run these deployments serially; overlapping use of the same prefix is rejected. With both settings unset, Docker remains the default.
  - \`npm test\` automatically saves each test deployment's stdout and stderr to \`.prostgles/test-logs/<timestamp>-<random>.log\` relative to the app root. Logs remain after cleanup; the exact file is returned as \`deployment.logPath\` and included in deployment startup errors. No custom logging command or output redirection is needed to capture deployment logs.
  - PostgreSQL stdout and stderr are also saved to \`deployment.databaseLogPath\` (the app log path plus \`.postgres.log\`), including database startup failures. These logs remain after cleanup.
  - After a test failure, inspect the existing logs before rerunning tests or requesting custom commands. Use \`ls -t .prostgles/test-logs/\` to find recent logs, then \`tail -n 200 .prostgles/test-logs/<filename>\` or \`rg -n -i 'error|failed' .prostgles/test-logs/<filename>\`. Logs may be large; do not read an entire log unless its size is known to be small.
  - These files contain deployment output, not the npm/build/test-runner output. Check the test command's terminal output for lint, TypeScript, assertion, or Docker setup failures. Failures before the deployment starts may not create a log file.
  - If the deployment fixture blocks a valid scenario, inspect \`deployment.logPath\` and report the issue against \`@prostgles/app\`; do not weaken the app or its assertions to work around the fixture.
  - Add test users through the fixture's \`users\` option and parameterize \`createTestDeployment<ClientSchemas>\`. A key matching a published user type uses its generated permission-aware schema. For multiple users of one type, use distinct keys and a matching test schema tuple. Sessions are seeded directly, so deployment tests do not need to exercise the login UI.
  - Add deterministic database state with the fixture's \`seed\` callback. Never use development or production database URLs for test setup.

  ## Deployment

  - Use \`docker compose up -d --build\` for production deployment. Keep Compose as the operational interface for logs, restarts, upgrades, and shutdown.
  - The generated stack persists PostgreSQL and \`/var/lib/prostgles\`. Back up both named volumes.
  - Managed services use the configured private Docker runtime network. Do not publish their ports unless an external client explicitly requires access.

  ## Table hooks

  - ${schemaConfigGuidance.tableHooks} Hooks apply only to table-handler mutations; raw SQL bypasses them. Use \`beforeEach\` to validate or transform pending data, \`afterEach\` for each affected row, \`afterAll\` once for all affected rows, and \`afterCommit\` once after the outer transaction commits with at least one affected row.
  - \`beforeEach\` receives raw input. Upserts use command \`"insertOnConflictDoUpdate"\` with no filter and require applicable before hooks to target both insert and update. After hooks receive actual inserted/updated/deleted rows; use \`rows\` rather than \`data\` for mixed upsert batches. On updates, after-hook \`changedFields\` checks actual PostgreSQL value changes, including changes to null; inserts and deletes always qualify. After hooks require trigger privileges on ordinary or partitioned tables; update \`changedFields\` requires an ordinary table.
  - Recursion protection is off by default. Nested writes retrigger hooks. Set \`preventRecursion: true\` on an individual \`afterEach\`, \`afterAll\`, or \`afterCommit\` hook when its writes could invoke it again, including indirectly through another table. This skips only that hook while it is in the current hook ancestry; other hooks and permission validation still run, and later independent mutations can invoke it again. It is not a global guard or a concurrency lock. Prefer transforming pending data in \`beforeEach\` when an additional write is unnecessary.
  - Transactional hooks' \`tx\` and \`dbx\` use the mutation's PostgreSQL transaction. This provides atomicity and read-your-writes, but not serialization between requests. Use the supplied \`dbx\` for transactional reads and writes; a separate handler, including a \`dbo\` captured from \`onMount\`, cannot see uncommitted rows.
  - Prefer PostgreSQL constraints or atomic conditional writes for invariants under concurrency. Do not add \`FOR UPDATE\`, advisory locks, mutex helpers, or retry loops unless all of these are true:
    1. The protected invariant and every competing operation are documented.
    2. A deterministic concurrency test reproduces the failure. Sequential tests do not validate concurrency.
    3. Constraints or atomic conditional writes cannot enforce the invariant.
    4. The lock is acquired before reading the protected state.
    5. The smallest relevant row is locked, and multiple locks use a consistent order.
  - Locks acquired in \`afterEach\` or \`afterAll\` cannot protect checks performed earlier; do not use them for that purpose.
  - Throwing from a transactional hook rolls back the mutation. An \`afterCommit\` hook is awaited, but its errors are only logged and cannot roll back committed data. Use it for post-commit workflows needing committed rows, app context, or permission-checked user handlers; prefer built-in jobs when delivery must be durable or retried. Do not start detached work from a hook or hold the transaction open across avoidable network calls.

  ## Tables and display options

  - ${schemaConfigGuidance.tableConfig} ${schemaConfigGuidance.tableConfigMigrations}
  - ${connectionGuidance.table_options} Keep each table's options in its matching \`*.tableOptions.ts\` module and merge them under \`connection.table_options\`.
  - Give every JSONB column a \`jsonbSchema\` or \`jsonbSchemaType\` so its contents are validated and typed.
  - Follow PostgreSQL schema best practices: use primary and foreign keys, appropriate nullability, unique constraints, and indexes. Model fixed sets of values as lookup tables with \`isLookupTable\` and references instead of \`CHECK (value IN (...))\` constraints.
  - ${schemaConfigGuidance.joins}

  ### Card layouts

  - Configure \`card.headerColumn\`, \`subHeaderColumns\`, and \`avatarColumn\` for the card identity. Put up to 10 additional fields in \`summaryFields\`, in display order. The header and summary remain visible above the detail sections when the title is opened.
  - Use \`layoutSections\` for ordered detail sections. Each section has optional \`header\`, optional \`layout\` (\`"grid"\` by default or \`"inline"\`), and \`items\`. A string item uses its field name and a label above it. An object item uses \`{ key, labelPlacement, columnSpan }\`; \`labelPlacement\` is \`"above"\` (default), \`"inline"\`, or \`"hidden"\`. Grid sections have optional \`columns\` (1–4, default 2); each item's \`columnSpan\` defaults to 1 and must not exceed the section's columns. Grids collapse to one column on narrow screens. Inline sections size fields to their content and wrap as needed; \`columns\` and \`columnSpan\` have no effect on inline placement.
  - Choose a short summary and group the remaining useful fields into named sections. Array order controls placement. Do not repeat a field across header roles, summary fields, or sections. Use actual column names, including foreign keys and configured computed/linked columns.
  - Use \`[]\` to explicitly select no fields for a list. When either list is configured, unlisted fields appear under **${cardDetailsLabel}** unless listed in \`card.excludeFromAdditional\`. If both lists are omitted, the first 10 fields (including headers) and action controls form the automatic summary. Remaining fields appear in details.
  - Card placement is independent of table column visibility: use column \`show\` or \`defaultColumns\` for the table, and these card lists for cards. Read permissions still apply. Preserve a managed table's existing card lists when replacing its \`card\` options.

  \`\`\`ts
  import type { TableDisplayConfig } from "@prostgles/app";

  export const tasksTableOptions = {
    card: {
      headerColumn: "title",
      subHeaderColumns: ["status"],
      summaryFields: ["due_date", "assignee_id"],
      layoutSections: [
        {
          header: "Details",
          columns: 2,
          items: [
            "project_id",
            { key: "priority", labelPlacement: "inline" },
            { key: "description", labelPlacement: "hidden", columnSpan: 2 },
          ],
        },
      ],
    },
  } satisfies TableDisplayConfig[string];
  \`\`\`

  ### Preserve managed display defaults

  \`*.tableOptions.ts\` modules supply \`connection.table_options\`; they are optional overrides, not a checklist to fill for every table. Inspect the installed \`@prostgles/app\` defaults in \`dist/server/src/ConnectionManager/modifyClientSchema.js\` and \`dist/server/src/Alerts/getAlertTableOptions.js\` before changing managed tables. Use the configured table names; file, annotation, audit, and alert table names can differ between apps.

  | Managed table | Built-in display to preserve |
  | --- | --- |
  | Synced \`users\` | Users label, Account icon, card header \`username\` and subheader \`name\`; \`referenceDisplay: { columns: [{ name: "username", format: { type: "Avatar" } }] }\` supplies avatar references. |
  | File table | Card header \`original_name\`, subheader from \`original_last_modified\` and \`content_length\`, icon from \`url\`, media rendering for \`url\`, Docling rendering for \`docling_metadata\`, and extraction-status controls. Foreign keys use the built-in file viewer. |
  | File annotations | Card header \`name\` and subheader \`text\`; foreign keys use the built-in annotation viewer. |
  | Audit table | Newest-first rows with Time, Action, Table, User, and Changes columns; relative time, operation colors, and JSON diffs. User summaries follow \`users.referenceDisplay\` unless \`columns.actor.nested\` is explicitly replaced. |
  | Alerts | Name references, name card header, Rule rendering for \`definition\`, and default columns for name, enabled, rule, and schedule. |
  | Alert recipients | References show \`user_id\` and \`channel\`; cards use them as header/subheader, with Alert and Recipient column labels. |
  | Alert deliveries | Newest occurrence first, outcome card header, recipient subheader, outcome colors, and Rule snapshot rendering. |

  - Omitted options inherit managed defaults. Table properties merge shallowly; \`columns\` merge by column name and then by property. Supplying \`card\`, \`referenceDisplay\`, \`sort\`, or a column's \`format\`, \`style\`, or \`nested\` replaces that entire value, not its individual fields or array entries. For example, \`users: { label: "Team" }\` preserves the avatar references and card; \`users: { card: { headerColumn: "name" } }\` also removes the default card subheader.
  - \`referenceDisplay\` belongs to the **referenced table** and controls how foreign keys pointing to it appear. With no explicit or managed \`referenceDisplay\`, ordinary references use \`card.headerColumn\`; file and annotation references retain their specialized viewers. Do not add a generic name/ID reference display to those tables unless replacing their viewer is intentional.
  - Reference fields are ordered by \`columns\` and inherit the target column's format/style when omitted. The default display provides drill-down without labels; \`display: { type: "values", labels: "inline" }\` opts out of record drill-down. \`referenceDisplay: { columns: [] }\` disables automatic reference display. Explicit FK column formats, computed columns, and linked-column configs take precedence.
  - Replacing \`users.referenceDisplay\` with plain \`username\` or \`name\` fields loses the built-in Avatar format. If adding fields, retain \`{ name: "username", format: { type: "Avatar" } }\` unless the user requests otherwise. Prefer minimal overrides and avoid copying defaults into app config or workspace columns. Verify references, cards, file/annotation navigation, and audit diffs as the intended non-admin user; reference fields must be readable.

  ## Table forms first

  - Table insert/edit forms derive controls from column types, defaults, JSONB schemas, foreign keys, and permissions. They provide FK autocomplete, related-row search, nested inserts where permitted, and file uploads. Model relationships and configure useful referenced-table card labels instead of asking users to enter raw IDs or duplicate existing organisations by name.
  - Grant the intended users the required insert/update fields and select access to referenced lookup rows through \`accessControl\`. Use forced data for trusted values such as the current user. Verify the flow as a non-admin; a function's \`userFilter\` does not grant table-form permissions. Administrators retain full access, as in the access-control UI.
  - If creating a project also creates default memberships, put that setup in a transactional insert hook using \`dbx\`, so the table form retains autocomplete and all writes commit or roll back together. Keep a dedicated function when the operation is an explicit business workflow rather than an ordinary row mutation.

  ## Workspaces

  - ${schemaConfigGuidance.workspaces} Include tables and, where useful, aggregate SQL results, bar charts, time charts, maps, and summary statistics.
  - Define each dashboard in \`${srcFolderName}/${workspacesFolderName}/<name>.workspace.ts\`. For example, \`order-overview.workspace.ts\` exports \`orderOverviewWorkspace\` checked with \`satisfies WorkspaceInsertModel\`. Import these named exports into the \`workspaces\` array in \`${srcFolderName}/${workspacesFolderName}/workspaces.ts\`.
  - Keep window IDs stable and ensure every layout item references the matching window ID.

  ### Action button columns

  Action buttons, including stored actions, open a confirmation/input popup by default. Set \`display.action.runImmediately\` to \`true\` to run directly when the bound row/value is the only input. A single \`Action\` can override this in \`params.runImmediately\`; an \`ActionColumns\` function entry can override it in \`runImmediately\`. Explicit \`false\` restores the popup. Any additional input, including optional inputs, requires the popup. For job controls use \`mustConfirm\` instead of \`runImmediately\`.

  - Set shared styling in \`display: { action: { defaultValue: { text: "Start", icon: "Play" }, conditions: [] } }\`. Function metadata supplies these defaults to table, linked-table, and row-card actions; workspace styling and stored row values override them. Shared conditions filter the function's lookup table; workspace conditions use their own \`joinPath\`. Set \`defaultArgs\` here for function forms, including popups.
  - For stored workflow state, import \`createActionColumn\` from \`@prostgles/app\` and use \`tableConfig.orders.columns.action = createActionColumn("startOrder", { text: "Start", icon: "Play" })\`. The optional second argument sets the initial button state. The typed JSONB column automatically renders as ActionColumns; no workspace format is needed. Null renders nothing.
  - Store plain values such as \`{ text: "Start", icon: "Play", details: "Ready to **start**" }\`. Fields are optional: \`text\`, \`icon\`, \`variant\`, \`color\`, \`disabledInfo\`, \`isLoading\`, \`details\`, \`methodName\`, \`argName\`. Non-job stored actions also have a separate details button for Markdown and related agent chats, usable while execution is disabled. Job details appear in the job popup.
  - Execution binds the sole matching RowLookup or ValueLookup argument for this table. RowLookup actions send only the complete primary key, including hidden key columns. All key columns must be readable and filterable. Fetch other fields with \`dbo\` using the key. Extra fields supplied by callers are unchecked. ValueLookup receives its column value. Set \`argName\` if multiple lookups match. The helper's methodName is the fallback; stored methodName overrides it. Stored actions inherit \`runImmediately\` from the selected function's metadata. Popups collect additional inputs and show results; immediate execution does not display a return value, so persist progress and results in the row or its \`details\`.
  - Hooks and functions can update the same action column. For Stop, store \`{ text: "Stop", methodName: "stopOrder", isLoading: true }\`; for Retry, replace the value with \`{ text: "Retry" }\` to use the helper's fallback method again. For stored actions, \`isLoading: true\` shows a spinner and still allows clicking; set a nonempty \`disabledInfo\` to block clicks. Functions should enqueue work and return promptly; the application owns cancellation, concurrency and permission checks. Use realtime refresh below for progress updates.

  - Group stored actions and function buttons in one section with \`format: { type: "ActionColumns", params: { actions: [{ columnName: "action" }, { methodName: "inspectOrder", argName: "order", conditions: [], defaultValue: { text: "Inspect" } }] } }\`. Grouping preserves each action's execution settings. Set \`runImmediately\` on a function entry to override its shared default. Hide the original stored columns to avoid duplicate buttons.
  - Add a synthetic column to a non-aggregated table window's \`columns\` with a unique \`name\` and \`format: { type: "Action", params: ... }\`. It does not require a database column. The popup keeps the bound row/value fixed, lets the user complete other inputs, and displays the result after execution.
  - \`methodName\` and the optional \`joinPath\` are fixed. Omit \`argName\` when the function has exactly one matching \`RowLookup\` for this table or \`ValueLookup\` for a readable column of this table; specify it when multiple lookups match. Plain string IDs and array lookups are not eligible row-action arguments.
  - Button state uses an optional \`conditions: [{ filter, value }]\` list (default \`[]\`) and an optional \`defaultValue\`. Each value is a complete object of optional \`text\`, \`icon\`, \`variant\`, \`color\`, \`disabledInfo\`, and \`isLoading\` properties. One \`$case\` selects the first matching state; otherwise it uses the default state. States do not merge. Omitting \`defaultValue\` uses \`{}\`, which does not hide the button. Filters require a \`$and\` or \`$or\` array of objects, containing detailed filters such as \`{ $and: [{ fieldName: "status", type: "=", value: "pending" }] }\`, not raw database filters. Omit \`conditions\` for a default-only state.
  - The optional \`joinPath\` uses \`[{ table, on: [{ sourceColumn: "targetColumn" }] }]\`. All conditions apply to the final linked table and match if any related row satisfies them; when no condition matches, the default state applies. The join affects button state, not the function's row argument. Without a shared \`joinPath\`, grouped filters can combine current-row fields with \`$existsJoined\` or \`$notExistsJoined\` filters carrying their own \`path\` and \`filter\`.
  - Text may be omitted for an icon-only button. Icons use names such as \`Check\`. Variants are \`text\`, \`faded\`, \`filled\`, or \`outline\` (default \`filled\`); colors are \`default\`, \`action\`, \`danger\`, \`warn\`, \`green\`, \`indigo\`, \`inherit\`, \`transparent\`, or \`white\` (default \`action\`). For both button types, \`isLoading: true\` shows a spinner and still allows clicking; a nonempty \`disabledInfo\` blocks execution or opening the form and supplies its tooltip. Loading state does not start or track a job.
  - CLI startup validates configured action functions, lookup arguments, stored defaults and conditional queries before publishing workspaces. Unknown methods, ambiguous lookups and invalid conditions fail with the configuration location. Stored values changed later are checked by the renderer and server when used.
  - Recognized actions are hidden when the server's per-row allowed-action list excludes their method. An unavailable method/lookup renders disabled. Display conditions do not authorize execution; enforce access and workflow prerequisites on the server.
  - Action columns do not support per-column preset arguments, a \`hidden\` state, or automatic result downloads. Use shared \`defaultArgs\` for popup defaults and propose shared source-package changes when more behaviour is needed.
  - For live updates, including linked-row changes, set the table window's \`options.refresh\` to \`{ type: "Realtime", intervalSeconds: 10, throttleSeconds: 0 }\`.

  Example column for an orders table, assuming an available \`approveOrder\` function with an \`order\` RowLookup argument and an \`order_jobs.order_id\` relationship:

  \`\`\`ts
  {
    name: "approve_action", label: "Approval", width: 180, show: true,
    format: {
      type: "Action",
      params: {
        methodName: "approveOrder", argName: "order",
        joinPath: [{ table: "order_jobs", on: [{ id: "order_id" }] }],
        conditions: [{
          filter: { $and: [{ fieldName: "status", type: "=", value: "processing" }] },
          value: { text: "Processing", icon: "Check", isLoading: true },
        }],
        defaultValue: { text: "Approve", icon: "Check" },
      },
    },
  }
  \`\`\`

  ## File storage

  - Enable managed file storage with \`databaseConfig.file_table_config\`. For local storage, use \`{ fileTable: "files", storageType: { type: "local" } }\`. Add \`versioning: {}\` to retain immutable file revisions. Prostgles manages \`files_versions\` by default (or \`versioning.tableName\`), mirrors custom columns added to \`tableConfig.files\`, and derives revision read access, fields, and row filters from the files table. Do not define the revisions table in \`tableConfig\` or grant it broader standalone access. Prostgles creates and manages the file table and serves its files.
  - For S3 storage, use \`storageType: { type: "S3", credential_id }\`; configure the credential in Prostgles and never put access keys in this repository.
  - Reference \`files.id\` from application tables with foreign keys rather than storing file URLs. Referencing tables must have a primary key. Use \`referencedTables\` when file type or size restrictions are required.
  - For PDF source references, configure \`annotationsTable: "file_annotations"\` alongside \`fileTable\` and \`storageType\`. Prostgles creates the annotation table and marks it as \`file-annotations\` in the client schema; do not create a replacement annotation table or set that marker manually.
  - Reference an annotation from a domain row, for example \`conditions.columns.source_annotation_id: "integer REFERENCES file_annotations(id)"\`, or use a junction table for multiple excerpts. Insert through \`dbo.file_annotations.insert\` (or the permission-checked client handler), then link the returned \`id\`. Use the configured annotation table name.
  - Agents can insert a continuous excerpt using \`file_id\`, \`page\`, \`start_text\`, \`end_text\`, and optional \`end_page\` (defaults to \`page\`). Pages are one-based PDF page numbers, not printed labels. Both phrases are included and must match uniquely on their respective pages; use longer verbatim phrases to disambiguate. Matching ignores whitespace and expands ligatures. Omit \`text_selections\` for this shorthand; an empty array is invalid. Multi-page shorthand requires extracted text.

  \`\`\`ts
  const annotation = await dbo.file_annotations.insert({
    file_id: fileId,
    name: "Condition 5",
    page: 2,
    end_page: 3,
    start_text: "Before construction begins,",
    end_text: "approved in writing.",
  }, { returning: "*" });
  // Use annotation.id as the domain row's source_annotation_id.
  \`\`\`

  - Agents can insert multi-page annotations directly with a non-empty \`text_selections\` array, without supplying rectangles. Provide an entry for every selected page or separate excerpt; multiple entries may use the same page. This supports both continuous multi-page annotations and disjoint excerpts. Omit \`rects\` and \`bounds\` so Prostgles resolves the geometry. Gaps between entries are not selected. Omit the top-level page/anchor fields: the server derives \`page\` and \`end_page\` from the selections.

  \`\`\`ts
  const annotation = await dbo.file_annotations.insert({
    file_id: fileId,
    text_selections: [
      { page: 2, startText: "The scheme shall include", endText: "maintenance arrangements." },
      { page: 2, startText: "Monitoring shall continue", endText: "for five years." },
      { page: 4, startText: "Submit the report annually.", endText: "Submit the report annually." },
    ],
  }, { returning: "*" });
  \`\`\`

  - The server fills \`text\` and saves resolved \`text_selections\`; callers need not populate derived fields. With Docling, it excludes page headers, footers and furniture and supplies per-element \`bounds\`. Check the returned \`text\` before using it as evidence. Without extraction, provide each page selection explicitly; the PDF viewer resolves its anchors. Set \`startText\` and \`endText\` to the same full excerpt when its complete text is known.
  - Manual PDF selections can supply \`rects\` on each selection: \`{ page, startText: selectedText, endText: selectedText, rects: selectedRects }\`. Rectangles are \`{ x, y, width, height }\` in unscaled page coordinates relative to the top-left; retain the viewer's captured values. Agents should omit \`rects\` and \`bounds\`, never invent coordinates. The renderer uses supplied rectangles or clips matched text to its element bounds; unresolved anchors do not produce guessed highlights.
  - With file \`versioning\` enabled, annotations store \`file_version\`, the integer revision number paired with \`file_id\`. Supply it when citing a historical revision; inserts otherwise use the current revision. Text anchors resolve against that revision's extracted text, and the PDF viewer loads its bytes and highlights. Grant annotation read/insert access to \`file_version\`. Existing annotations without a known revision remain unassigned; migrate them only from reliable source references. Referenced revisions cannot be pruned while annotations use them.
  - The PDF viewer displays saved highlights and an annotation selector. An FK opens the related annotation row; do not assume it automatically opens the PDF at that highlight. Include the source relation in the row card and verify the full navigation flow. Keep managed table definitions out of \`tableConfig\`, since a same-name definition replaces the managed definition.
  - Configure annotation read/write permissions explicitly and restrict them to files the user may access. A foreign key does not grant permission. Ensure each condition's annotation belongs to its source file/version and project; test that users cannot link another project's excerpt. Once an excerpt is used as reviewed evidence, prevent edits or deletion that would change its text, file, page, or highlight coordinates; create a new annotation for corrections.
  - Set \`extractText: false\` for manual PDF text annotations without server-side extraction, or \`extractText: true\` for extraction through the managed documents service (also supported without an annotation table). Configure Docling with \`extractTextOptions\`, for example \`{ do_ocr: false, table_mode: "fast" }\`; Markdown and JSON outputs remain enabled because the managed extraction columns require them. Older runtimes ignore this flag; upgrade/fix the runtime instead of adding app-level extraction workarounds.
  - When the job linked by \`text_extraction_job_id\` succeeds, read the extracted rows in \`file_pages\` (or \`<file table>_pages\` for a custom file table). Each row identifies its file, revision (1 for unversioned files), and one-based page number. Page select access is inferred from source file/revision content permissions; explicit page rules can narrow or disable it. Include the page table and its source file/revision tables in workflow database scopes. Docling timing is available in the job output.

  - For relevance-ranked results, filter on the indexed \`search_vector\` with \`@@\` and pass the same search text to \`$ts_rank_cd\`. Its defaults match the page vector's English configuration and the filter's \`websearch_to_tsquery\` parser. Double quotes match a phrase, \`OR\` accepts alternatives, and a leading minus excludes a term.

  \`\`\`ts
  const searchText = '"approved in writing" OR drainage';
  const matches = await dbo.file_pages.find({
    file_id: fileId,
    file_version: fileVersion,
    "search_vector.@@.websearch_to_tsquery": ["english", searchText],
  }, {
    select: {
      page_number: 1,
      page_text: 1,
      rank: { $ts_rank_cd: ["search_vector", searchText] },
    },
    orderBy: { rank: -1, page_number: 1 },
    limit: 20,
  });
  \`\`\`

  - Use \`page_number\` directly as the annotation page and copy unique anchors from \`page_text\`. Paginated Docling output stores plain text and element bounds. Documents without page metadata store Markdown with \`text_format = "markdown"\`.
  - Enable \`versioning: {}\` to retain file revisions in the managed \`files_versions\` table (or \`versioning.tableName\`). Reference revision rows from evidence and submissions, and use their \`version\` as an annotation's \`file_version\`. Keep domain metadata and review/approval rules in the app; audit row history alone does not preserve overwritten file bytes.
  - Local file data lives outside PostgreSQL. Use persistent storage and include it in deployment backups.

  ## Server-side functions

  - ${schemaConfigGuidance.functions}
  - Organize \`functions\` into groups shaped as \`{ userFilter, functions }\`. The group filter controls which authenticated users receive those functions.
  - Create a schema-aware group helper with \`createFunctionGroupDefiner<DBGeneratedSchema>()\`. For function maps kept in separate modules, use \`createFunctionsDefiner<DBGeneratedSchema>()\` so names, database context, inputs, and return types remain inferred across imports.
  - Define every function with \`defineFunction({ inputSchema, description, display, run })\` or a job control helper from \`@prostgles/app\`. Inputs use Prostgles JSONB field definitions and are validated before \`run\` executes.
  - Set \`output\` only in \`display\`. Use \`output: "jobId"\` with configured jobs and return \`{ jobId }\` for live details. A null ID or unavailable job shows the JSON result. Use \`output: "markdownContent"\` and return \`{ markdownContent: "## Done" }\` for Markdown. Both allow additional fields. Set \`outputTable\` to show a related table alongside the result in the function window. Action popups show only the result.
  - Keep functions restricted by default. Their \`run(input, { dbo, withClientDbTx, user, context })\` context already supports permission-checked reads, writes, and transactions. Omit \`unrestrictedDbAccess\` for ordinary user workflows; needing a transaction is not a reason to enable it. Missing tables or operations require appropriate \`accessControl\`, not a privilege escalation or type cast.

  \`\`\`ts
  // Within a schema-aware function group; assumes projects and project_members tables.
  createProject: defineFunction({
    inputSchema: { name: "string" },
    run: async ({ name }, { withClientDbTx, user }) =>
      withClientDbTx(async (dbx) => {
        const project = await dbx.projects.insert({ name }, { returning: "*" });
        await dbx.project_members.insert({ project_id: project.id, user_id: user.id });
        return project;
      }),
  }),
  \`\`\`

  - \`withClientDbTx\` returns the callback result and commits only on success. Throw to roll back; even a caught table-request error marks the transaction for rollback. All operations still enforce the caller's table/field/row permissions and normal table hooks run. It requires runtime \`transactions: true\`, which the CLI app host already enables.
  - Set \`unrestrictedDbAccess: true\` only for a deliberately privileged workflow that must exceed caller permissions. It replaces the context with privileged \`dbo\`, \`db\`, \`sql\`, and caller-bound \`getClientDBHandlers\`; \`withClientDbTx\` is not supplied directly. Restrict invocation with the function group's \`userFilter\` and validate the privileged action. For caller-scoped steps in such a function, obtain \`clientDb\`/\`withClientDbTx\` from \`await getClientDBHandlers(undefined)\`. Do not use privileged \`dbo.tx\` as a substitute for a permission-checked transaction.
  - Keep secrets on the server and use database transactions for multi-step writes.`;
