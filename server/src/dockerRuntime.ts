import { envNames } from "@common/envNames";
const DEFAULT_INSTANCE_ID = "prostgles";

export const DEFAULT_DOCKER_NETWORK_NAME = "prostgles-bridge-net";
export const COMPOSE_APP_SERVICE_NAME = "app";
export const COMPOSE_DB_SERVICE_NAME = "db";
export const NOBODY_UID_AND_GID = 65534;

const toDockerName = (value: string) =>
  value
    .replace(/([a-z])([A-Z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9_.-]+/g, "-")
    .replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, "")
    .toLowerCase();

let dockerRuntime: ReturnType<typeof readDockerRuntime> | undefined;

export const initializeDockerRuntime = () => {
  dockerRuntime = readDockerRuntime(process.env);
};

export const getDockerRuntime = (environment?: NodeJS.ProcessEnv) => {
  if (!environment && dockerRuntime) {
    return dockerRuntime;
  }
  return readDockerRuntime(environment ?? process.env);
};

const readDockerRuntime = (environment: NodeJS.ProcessEnv) => {
  const configuredInstanceId = environment[envNames.instanceId];
  const instanceId = toDockerName(configuredInstanceId ?? "") || undefined;
  if (configuredInstanceId?.trim() && !instanceId) {
    throw new Error(`${envNames.instanceId} must contain a letter or number.`);
  }

  const isBroker = Boolean(environment[envNames.brokerProcess]);
  const brokerSocket =
    isBroker ? undefined : environment[envNames.brokerSocket];
  const cgroupParent =
    brokerSocket ? undefined : (
      environment[envNames.servicesCgroup] || undefined
    );
  /* BuildKit does not expand hyphens into nested slices like systemd does. */
  if (cgroupParent && !/^prostgles_[a-z0-9_]+\.slice$/.test(cgroupParent)) {
    throw new Error(
      `${envNames.servicesCgroup} must match prostgles_<name>.slice using lowercase letters, digits and underscores.`,
    );
  }
  const cgroupArgs = cgroupParent ? ["--cgroup-parent", cgroupParent] : [];

  /* Compose interpolates the instance ID verbatim in network names. */
  const networks =
    environment[envNames.isDocker] && configuredInstanceId ?
      getInstanceDockerNetworks(configuredInstanceId)
    : undefined;
  const networkName =
    networks?.networkName ??
    (isBroker || brokerSocket ? DEFAULT_DOCKER_NETWORK_NAME : undefined);
  const servicePrefix = getServiceDockerPrefix(instanceId);
  return {
    instanceId,
    brokerSocket,
    isBroker,
    cgroupParent,
    build: ["build", ...cgroupArgs],
    run: ["run", ...cgroupArgs],
    networkName,
    internalNetworkName: networks?.internalNetworkName,
    mcpHostname:
      networks ? COMPOSE_APP_SERVICE_NAME : "prostgles-ui-docker-mcp",
    getServiceNetworkArgs: ({
      containerPort,
      hostPort,
    }: {
      containerPort: number;
      hostPort: number | undefined;
    }) =>
      networkName ?
        ["--network", networkName]
      : ["-p", `127.0.0.1:${hostPort || ""}:${containerPort}`],
    getServiceNames: (serviceName: string) => {
      const serviceId = toDockerName(serviceName);
      if (!serviceId) {
        throw new Error("Service name must contain a letter or number.");
      }
      const containerName = servicePrefix + serviceId;
      return {
        containerName,
        imageName:
          isBroker ? `${containerName}-broker`
          : instanceId ? containerName
          : serviceId,
      };
    },
  } as const;
};

export const getServiceDockerPrefix = (instanceId: string | undefined) =>
  `${instanceId ?? DEFAULT_INSTANCE_ID}-service-`;

export const getInstanceDockerNetworks = (instanceId: string) => ({
  networkName: `${instanceId}-runtime`,
  internalNetworkName: `${instanceId}-runtime-internal`,
});
