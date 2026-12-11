import { envNames } from "@common/envNames";
const DEFAULT_INSTANCE_ID = "prostgles";

export const DEFAULT_DOCKER_NETWORK_NAME = "prostgles-bridge-net";
export const COMPOSE_APP_SERVICE_NAME = "app";

const toDockerName = (value: string) =>
  value
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9_.-]+/g, "-")
    .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "")
    .toLowerCase();

export const getDockerRuntime = (
  environment: NodeJS.ProcessEnv = process.env,
) => {
  const configuredInstanceId = environment[envNames.instanceId];
  const instanceId = toDockerName(configuredInstanceId ?? "") || undefined;
  if (configuredInstanceId?.trim() && !instanceId) {
    throw new Error(`${envNames.instanceId} must contain a letter or number.`);
  }

  /* Compose interpolates the instance ID verbatim in network names. */
  const networks =
    environment[envNames.isDocker] && configuredInstanceId ?
      getInstanceDockerNetworks(configuredInstanceId)
    : undefined;
  return {
    instanceId,
    networkName: networks?.networkName,
    internalNetworkName: networks?.internalNetworkName,
    mcpHostname:
      networks ? COMPOSE_APP_SERVICE_NAME : "prostgles-ui-docker-mcp",
  };
};

export const getServiceDockerResources = (
  serviceName: string,
  environment: NodeJS.ProcessEnv = process.env,
) => {
  const serviceId = toDockerName(serviceName);
  if (!serviceId)
    throw new Error("Service name must contain a letter or number.");

  const { instanceId, networkName } = getDockerRuntime(environment);
  const containerName = `${getServiceDockerPrefix(instanceId)}${serviceId}`;

  return {
    containerName,
    imageName:
      environment[envNames.brokerProcess] ? `${containerName}-broker`
      : instanceId ? containerName
      : serviceId,
    networkName,
    volumePrefix: containerName,
  };
};

export const getServiceDockerRunArgs = ({
  containerPort,
  hostPort,
  networkName,
}: {
  containerPort: number;
  hostPort: number | undefined;
  networkName?: string;
}) =>
  networkName ?
    ["--network", networkName]
  : ["-p", `127.0.0.1:${hostPort || ""}:${containerPort}`];

export const getServiceDockerPrefix = (instanceId: string | undefined) =>
  `${instanceId ?? DEFAULT_INSTANCE_ID}-service-`;

export const getInstanceDockerNetworks = (instanceId: string) => ({
  networkName: `${instanceId}-runtime`,
  internalNetworkName: `${instanceId}-runtime-internal`,
});
