import { envNames } from "@common/envNames";
import { getCliDatabaseConfig } from "./getCliDatabaseConfig";
import {
  cliFileNames,
  glitchTipInitServiceName,
  glitchTipServiceName,
} from "./cliFileNames";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { parse } from "dotenv";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { isObject } from "prostgles-types";
import { saveCliComposeFiles, saveCliTemplateFiles } from "./cliTemplateFiles";

void test("new CLI apps include a native Compose deployment", (context) => {
  const tempDir = mkdtempSync(join(tmpdir(), "prostgles-cli-template-"));
  context.after(() => rmSync(tempDir, { force: true, recursive: true }));

  const targetPath = join(tempDir, "my-app");
  execFileSync(process.execPath, [
    require.resolve("./cli"),
    "create",
    targetPath,
    "--skip-install",
  ]);

  const compose = readFileSync(join(targetPath, cliFileNames.compose), "utf8");
  const dockerfile = readFileSync(
    join(targetPath, cliFileNames.dockerfile),
    "utf8",
  );
  const generatedPackage = JSON.parse(
    readFileSync(join(targetPath, cliFileNames.packageJson), "utf8"),
  ) as { scripts: Record<string, string> };
  assert.match(compose, /^name: my-app$/m);
  assert.match(compose, /^ {2}app:$/m);
  assert.match(compose, /^ {2}db:$/m);
  assert.ok(compose.includes("broker-control:/run/prostgles-broker:ro"));
  /* Kloud copies these three generated files into the deployment directory. */
  const deploymentPath = mkdtempSync(join(targetPath, "deployment-"));
  const servicesCgroup = "prostgles_custom_services.slice";
  const dockerSentryDsn = "http://testkey@glitchtip:8000/42";
  for (const file of [
    cliFileNames.dockerfile,
    cliFileNames.compose,
    cliFileNames.dockerIgnore,
  ]) {
    copyFileSync(join(targetPath, file), join(deploymentPath, file));
  }
  const config = execFileSync(
    "docker",
    ["compose", "config", "--format", "json"],
    {
      cwd: deploymentPath,
      encoding: "utf8",
      env: {
        ...process.env,
        [envNames.adminPassword]: "test",
        [envNames.dockerDbPassword]: "test",
        [envNames.sentryDsn]: dockerSentryDsn,
        [envNames.dockerSentryDsn]: "",
        [envNames.instanceId]: "custom-instance",
        [envNames.servicesCgroup]: servicesCgroup,
        [envNames.workflowInputRoot]: targetPath,
      },
    },
  );
  const resolved: unknown = JSON.parse(config);
  assert.ok(isObject(resolved) && isObject(resolved.services));
  assert.ok(!("glitchtip" in resolved.services));
  assert.ok(!("glitchtip-db" in resolved.services));
  assert.ok(!(glitchTipInitServiceName in resolved.services));
  const privatePath = join(targetPath, ".env");
  assert.equal(statSync(privatePath).mode & 0o777, 0o600);
  const environment = parse(readFileSync(privatePath));
  const example = parse(
    readFileSync(join(targetPath, cliFileNames.environmentExample)),
  );
  assert.equal(environment[envNames.stateDbName], "my-app_state");
  const external = getCliDatabaseConfig({
    ...environment,
    [envNames.pgServerUrl]: "postgres://postgres@example.com",
    [envNames.appPgServerUrl]: "postgres://reader@app.example.com",
  });
  for (const url of [
    external.serverUrl,
    external.state.url,
    external.project.url,
  ]) {
    assert.equal(new URL(url).searchParams.get("sslmode"), "verify-full");
  }
  assert.equal(new URL(external.project.url).username, "reader");
  const explicit = getCliDatabaseConfig({
    ...environment,
    [envNames.pgServerUrl]: "postgres://postgres@example.com?sslmode=require",
  });
  assert.equal(
    new URL(explicit.state.url).searchParams.get("sslmode"),
    "require",
  );
  assert.equal(
    new URL(getCliDatabaseConfig(environment).state.url).searchParams.has(
      "sslmode",
    ),
    false,
  );
  for (const name of [
    envNames.adminPassword,
    envNames.dockerDbPassword,
    envNames.glitchTipAdminPassword,
    envNames.glitchTipAuthToken,
    envNames.glitchTipSecretKey,
    envNames.glitchTipDbPassword,
  ]) {
    assert.equal(example[name], "");
    assert.ok(environment[name]?.length);
  }
  /* The private Compose stack must ignore the development app server. */
  appendFileSync(
    privatePath,
    `\n${envNames.appPgServerUrl}=postgres://reader@app.example.com\n`,
  );
  const getTrackerConfig = (env: NodeJS.ProcessEnv = {}): unknown =>
    JSON.parse(
      execFileSync("docker", ["compose", "config", "--format", "json"], {
        cwd: targetPath,
        encoding: "utf8",
        env: {
          ...process.env,
          [envNames.composeProfiles]: glitchTipServiceName,
          ...env,
        },
      }),
    );
  const defaultConfig = getTrackerConfig({
    [envNames.servicesCgroup]: "",
    [envNames.sentryDsn]: "",
    [envNames.dockerSentryDsn]: "",
  });
  assert.partialDeepStrictEqual(defaultConfig, {
    services: {
      app: {
        environment: {
          [envNames.appPgServerUrl]: "",
          [envNames.sentryDsn]: "",
          [envNames.glitchTipAdminPassword]: "",
          [envNames.glitchTipAuthToken]: "",
          [envNames.glitchTipSecretKey]: "",
          [envNames.glitchTipDbPassword]: "",
        },
        depends_on: {
          [glitchTipInitServiceName]: {
            condition: "service_completed_successfully",
          },
        },
      },
      broker: { environment: { [envNames.servicesCgroup]: "" } },
      glitchtip: {
        environment: {
          GLITCHTIP_URL: "http://localhost:8000",
          GLITCHTIP_RETENTION_DAYS: "90",
        },
        logging: { driver: "local" },
        ports: [{ host_ip: "127.0.0.1", target: 8000 }],
      },
      "glitchtip-db": {
        logging: { driver: "local" },
        networks: { "errors-db": null },
        volumes: [{ source: "glitchtip-database" }],
      },
    },
    networks: { "errors-db": { internal: true } },
  });
  const dashboardUrl = "https://errors.example.com";
  assert.partialDeepStrictEqual(
    getTrackerConfig({
      [envNames.glitchTipIp]: "10.241.0.2",
      [envNames.glitchTipPort]: "8100",
      [envNames.glitchTipUrl]: dashboardUrl,
      [envNames.glitchTipRetentionDays]: "30",
      [envNames.sentryDsn]: "http://testkey@127.0.0.1:8100/42",
      [envNames.dockerSentryDsn]: dockerSentryDsn,
    }),
    {
      services: {
        app: { environment: { [envNames.sentryDsn]: dockerSentryDsn } },
        glitchtip: {
          environment: {
            GLITCHTIP_URL: dashboardUrl,
            GLITCHTIP_RETENTION_DAYS: "30",
          },
          ports: [{ host_ip: "10.241.0.2", published: "8100", target: 8000 }],
        },
      },
    },
  );
  const workflowInputEnvironment = {
    [envNames.workflowInputRoot]: "/workflow-inputs",
  };
  assert.partialDeepStrictEqual(resolved, {
    services: {
      app: {
        environment: {
          ...workflowInputEnvironment,
          [envNames.sentryDsn]: dockerSentryDsn,
          [envNames.pgServerUrl]:
            "postgres://postgres:test@db:5432?sslmode=disable",
          [envNames.brokerSocket]: "/run/prostgles-broker/control.sock",
        },
      },
      broker: {
        environment: {
          ...workflowInputEnvironment,
          [envNames.servicesCgroup]: servicesCgroup,
        },
      },
    },
    volumes: {
      "workflow-inputs": {
        driver_opts: { device: targetPath, o: "bind", type: "none" },
      },
    },
  });
  const dockerSocket = "/var/run/docker.sock";
  const socketOwners = Object.entries<unknown>(resolved.services).filter(
    ([, service]) =>
      isObject(service) &&
      Array.isArray(service.volumes) &&
      service.volumes.some(
        (mount: unknown) => isObject(mount) && mount.source === dockerSocket,
      ),
  );
  assert.deepEqual(
    socketOwners.map(([name]) => name),
    ["broker"],
  );
  assert.partialDeepStrictEqual(resolved.services, {
    broker: {
      network_mode: "none",
      environment: { PROSTGLES_INSTANCE_ID: "custom-instance" },
      volumes: [
        {
          type: "bind",
          source: dockerSocket,
          target: dockerSocket,
          read_only: true,
        },
      ],
    },
  });
  assert.ok(dockerfile.includes("AS runtime"));
  assert.ok(dockerfile.includes("FROM runtime AS app"));
  assert.ok(!dockerfile.includes("prostgles/ui-runtime"));
  assert.ok(
    !readFileSync(
      join(targetPath, "tests/deployment.test.ts"),
      "utf8",
    ).includes("configPath"),
  );
  assert.ok(compose.includes("dockerfile: DB.Dockerfile"));
  assert.ok(
    readFileSync(join(targetPath, cliFileNames.dbDockerfile), "utf8").includes(
      "procps",
    ),
  );
  assert.ok(
    compose.includes(
      "command: postgres -c shared_preload_libraries=pg_stat_statements -c max_connections=200",
    ),
  );
  assert.equal(
    generatedPackage.scripts.upgrade,
    "prostgles upgrade --config .",
  );
});

void test("CLI templates can preserve upgrade inputs", async (context) => {
  const targetPath = mkdtempSync(join(tmpdir(), "prostgles-cli-env-"));
  context.after(() => rmSync(targetPath, { force: true, recursive: true }));

  await saveCliTemplateFiles({
    configId: "my-app",
    targetPath,
    runtimeDependency: "file:../../ui/server",
  });

  assert.equal(existsSync(join(targetPath, ".env")), false);
  const generatedPackage = JSON.parse(
    readFileSync(join(targetPath, cliFileNames.packageJson), "utf8"),
  ) as { dependencies: Record<string, string> };
  assert.equal(
    generatedPackage.dependencies["@prostgles/app"],
    "file:../../ui/server",
  );
});

void test("compose init does not overwrite deployment files", async (context) => {
  const targetPath = mkdtempSync(join(tmpdir(), "prostgles-compose-init-"));
  context.after(() => rmSync(targetPath, { force: true, recursive: true }));
  writeFileSync(join(targetPath, cliFileNames.dockerfile), "custom\n");

  await assert.rejects(
    () => saveCliComposeFiles({ configId: "my-app", targetPath }),
    /Refusing to overwrite existing deployment files: Dockerfile/,
  );
  assert.equal(
    readFileSync(join(targetPath, cliFileNames.dockerfile), "utf8"),
    "custom\n",
  );
});
