import { envNames } from "@common/envNames";
import { cliFileNames } from "./cliFileNames";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { isObject } from "prostgles-types";
import { saveCliComposeFiles, saveCliTemplateFiles } from "./cliTemplateFiles";

void test("new CLI apps include a native Compose deployment", async (context) => {
  const targetPath = mkdtempSync(join(tmpdir(), "prostgles-cli-template-"));
  context.after(() => rmSync(targetPath, { force: true, recursive: true }));

  await saveCliTemplateFiles({ configId: "my-app", targetPath });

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
  copyFileSync(
    join(targetPath, cliFileNames.environmentExample),
    join(targetPath, ".env"),
  );
  const getTrackerConfig = (env: NodeJS.ProcessEnv = {}): unknown =>
    JSON.parse(
      execFileSync(
        "docker",
        ["compose", "--profile", "glitchtip", "config", "--format", "json"],
        { cwd: targetPath, encoding: "utf8", env: { ...process.env, ...env } },
      ),
    );
  const defaultConfig = getTrackerConfig({ [envNames.servicesCgroup]: "" });
  assert.partialDeepStrictEqual(defaultConfig, {
    services: {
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
  const sentryDsn = "http://testkey@glitchtip:8000/42";
  assert.partialDeepStrictEqual(
    getTrackerConfig({
      [envNames.glitchTipIp]: "10.241.0.2",
      [envNames.glitchTipPort]: "8100",
      [envNames.glitchTipUrl]: dashboardUrl,
      [envNames.glitchTipRetentionDays]: "30",
      [envNames.sentryDsn]: sentryDsn,
    }),
    {
      services: {
        app: { environment: { [envNames.sentryDsn]: sentryDsn } },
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
    environmentDefaults: {
      [envNames.adminPassword]: "existing-admin-password",
      [envNames.dockerDbPassword]: "existing-database-password",
    },
  });

  const environmentExample = readFileSync(
    join(targetPath, cliFileNames.environmentExample),
    "utf8",
  );
  assert.match(environmentExample, /^PRGL_PASSWORD=existing-admin-password$/m);
  assert.match(
    environmentExample,
    /^PROSTGLES_DOCKER_DB_PASSWORD=existing-database-password$/m,
  );
  assert.ok(environmentExample.includes("PROSTGLES_TEST_POSTGRES_IMAGE"));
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
