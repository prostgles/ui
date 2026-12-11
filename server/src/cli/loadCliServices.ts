import { existsSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";
import type { ServiceManagerConfig } from "../ServiceManager/ServiceManager";
import {
  resolveServiceBuildContext,
  type ServiceRegistry,
} from "../ServiceManager/ServiceManagerTypes";
import { cliServicesBuildDir, cliServicesSourceDir } from "./cliFileNames";

export const loadCliServices = (projectPath: string) => {
  const serviceRoot = join(projectPath, cliServicesSourceDir);
  if (!existsSync(join(serviceRoot, "services.ts"))) return;
  const { services } = require(
    join(projectPath, cliServicesBuildDir, "services.js"),
  ) as { services: ServiceRegistry };
  const realServiceRoot = realpathSync(serviceRoot);
  for (const [name, service] of Object.entries(services)) {
    const buildContext = realpathSync(
      resolveServiceBuildContext(serviceRoot, name, service),
    );
    const contextPath = relative(realServiceRoot, buildContext);
    if (
      contextPath === ".." ||
      contextPath.startsWith(".." + sep) ||
      isAbsolute(contextPath)
    ) {
      throw new Error(
        `The Docker build context for "${name}" must be inside ${cliServicesSourceDir}.`,
      );
    }
  }
  return {
    services,
    serviceRoot,
  } satisfies ServiceManagerConfig<ServiceRegistry>;
};

export const getCliServiceManagerConfig = (
  projectPath: string,
  configured: ServiceRegistry | undefined,
) => {
  const folderConfig = loadCliServices(projectPath);
  if (configured && configured !== folderConfig?.services) {
    throw new Error(
      `Export CLI Docker services from ${cliServicesSourceDir}/services.ts and pass that services map to the app config.`,
    );
  }
  return folderConfig;
};
