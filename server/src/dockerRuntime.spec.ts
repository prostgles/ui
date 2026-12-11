import { envNames } from "@common/envNames";
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_DOCKER_NETWORK_NAME,
  getDockerRuntime,
  getServiceDockerRunArgs,
  getServiceDockerResources,
} from "./dockerRuntime";

void test("preserves existing service Docker names without deployment variables", () => {
  assert.deepEqual(getServiceDockerResources("myService", {}), {
    containerName: "prostgles-service-my-service",
    imageName: "my-service",
    networkName: undefined,
    volumePrefix: "prostgles-service-my-service",
  });
});

void test("uses the runtime network without publishing managed service ports", () => {
  assert.deepEqual(
    getServiceDockerRunArgs({
      containerPort: 8080,
      hostPort: 8080,
      networkName: "my-app-runtime",
    }),
    ["--network", "my-app-runtime"],
  );
});

void test("preserves loopback publishing outside a Docker runtime", () => {
  const { networkName } = getServiceDockerResources("myService", {
    [envNames.instanceId]: "local-test",
  });
  assert.deepEqual(
    getServiceDockerRunArgs({
      networkName,
      containerPort: 8080,
      hostPort: 49123,
    }),
    ["-p", "127.0.0.1:49123:8080"],
  );
  assert.deepEqual(
    getServiceDockerRunArgs({
      networkName,
      containerPort: 8080,
      hostPort: undefined,
    }),
    ["-p", "127.0.0.1::8080"],
  );
});

void test("namespaces service Docker resources in a configured runtime", () => {
  assert.deepEqual(
    getServiceDockerResources("myService", {
      [envNames.isDocker]: "yes",
      [envNames.instanceId]: "My App",
    }),
    {
      containerName: "my-app-service-my-service",
      imageName: "my-app-service-my-service",
      networkName: "My App-runtime",
      volumePrefix: "my-app-service-my-service",
    },
  );
});

void test("rejects an unusable configured instance id", () => {
  assert.throws(
    () => getDockerRuntime({ [envNames.instanceId]: "---" }),
    /must contain a letter or number/,
  );
  assert.equal(DEFAULT_DOCKER_NETWORK_NAME, "prostgles-bridge-net");
});
