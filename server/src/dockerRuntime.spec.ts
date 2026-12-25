import { envNames } from "@common/envNames";
import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DOCKER_NETWORK_NAME, getDockerRuntime } from "./dockerRuntime";

void test("preserves existing service Docker names without deployment variables", () => {
  const { getServiceNames, networkName } = getDockerRuntime({});
  assert.equal(networkName, undefined);
  assert.deepEqual(getServiceNames("myService"), {
    containerName: "prostgles-service-my-service",
    imageName: "my-service",
  });
});

void test("the app and broker use the same service network without publishing ports", () => {
  for (const environment of [
    { [envNames.brokerSocket]: "/run/broker.sock" },
    { [envNames.brokerProcess]: "yes" },
  ]) {
    const { networkName, getServiceNetworkArgs } =
      getDockerRuntime(environment);
    assert.equal(networkName, DEFAULT_DOCKER_NETWORK_NAME);
    assert.deepEqual(
      getServiceNetworkArgs({ containerPort: 8080, hostPort: 8080 }),
      ["--network", "prostgles-bridge-net"],
    );
  }
});

void test("preserves loopback publishing outside a Docker runtime", () => {
  const { getServiceNetworkArgs } = getDockerRuntime({
    [envNames.instanceId]: "local-test",
  });
  assert.deepEqual(
    getServiceNetworkArgs({ containerPort: 8080, hostPort: 49123 }),
    ["-p", "127.0.0.1:49123:8080"],
  );
  assert.deepEqual(
    getServiceNetworkArgs({ containerPort: 8080, hostPort: undefined }),
    ["-p", "127.0.0.1::8080"],
  );
});

void test("namespaces service Docker resources in a configured runtime", () => {
  const environment = {
    [envNames.isDocker]: "yes",
    [envNames.instanceId]: "My App",
  };
  const app = getDockerRuntime({
    ...environment,
    [envNames.brokerSocket]: "/run/broker.sock",
  });
  const broker = getDockerRuntime({
    ...environment,
    [envNames.brokerProcess]: "yes",
  });
  assert.equal(app.networkName, "My App-runtime");
  assert.equal(broker.networkName, app.networkName);
  assert.deepEqual(
    broker.getServiceNetworkArgs({ containerPort: 8080, hostPort: undefined }),
    ["--network", app.networkName],
  );
  assert.deepEqual(app.getServiceNames("myService"), {
    containerName: "my-app-service-my-service",
    imageName: "my-app-service-my-service",
  });
  assert.deepEqual(broker.getServiceNames("myService"), {
    containerName: "my-app-service-my-service",
    imageName: "my-app-service-my-service-broker",
  });
});

void test("rejects an unusable configured instance id", () => {
  assert.throws(
    () => getDockerRuntime({ [envNames.instanceId]: "---" }),
    /must contain a letter or number/,
  );
});

void test("only the process running Docker validates the services cgroup", () => {
  const environment = {
    [envNames.brokerSocket]: "/run/broker.sock",
    [envNames.servicesCgroup]: "system.slice",
  };
  const client = getDockerRuntime(environment);
  assert.equal(client.brokerSocket, environment[envNames.brokerSocket]);
  assert.equal(client.cgroupParent, undefined);
  assert.throws(
    () => getDockerRuntime({ ...environment, [envNames.brokerProcess]: "yes" }),
    new RegExp(envNames.servicesCgroup),
  );
});
