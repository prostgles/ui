import type { ServiceManager } from "./ServiceManager";
import { type ProstglesService } from "./ServiceManagerTypes";

export const getSelectedConfigEnvs = async (
  serviceManager: ServiceManager,
  serviceName: string,
) => {
  const serviceConfig = serviceManager.services[
    serviceName
  ] as ProstglesService;
  const dbs = serviceManager.dbs;
  const serviceRecord = await dbs?.services.findOne({ name: serviceName });
  const options = serviceRecord?.selected_config_options ?? {};
  return { ...getServiceConfigOptions(serviceConfig, options), options };
};

export const getServiceConfigOptions = (
  serviceConfig: Pick<ProstglesService, "env" | "gpus" | "configs">,
  options: Record<string, string>,
) => {
  let env = serviceConfig.env || {};
  const buildArgs: string[] = [];
  let gpus = serviceConfig.gpus;
  const { configs } = serviceConfig;
  if (configs) {
    for (const [configKey, config] of Object.entries(configs)) {
      const selectedConfig = options[configKey] ?? config.defaultOption;
      const option =
        Object.hasOwn(config.options, selectedConfig) ?
          config.options[selectedConfig]
        : undefined;
      if (option) {
        env = {
          ...env,
          ...option.env,
        };
        if (option.buildArgs) {
          for (const [buildArgKey, buildArgValue] of Object.entries(
            option.buildArgs,
          )) {
            buildArgs.push(`--build-arg`, `${buildArgKey}=${buildArgValue}`);
          }
        }
        if ("gpus" in option) {
          gpus = option.gpus;
        }
      }
    }
  }

  return {
    gpus,
    env,
    buildArgs,
  };
};
