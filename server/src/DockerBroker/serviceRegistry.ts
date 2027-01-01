import type { ProstglesService } from "../ServiceManager/ServiceManagerTypes";

export const serviceRegistryFileName = "services.json";

export type BrokerServiceRegistry = Record<
  string,
  Pick<
    ProstglesService,
    "configs" | "env" | "gpus" | "port" | "pullBaseImages" | "volumes"
  > & { context: string }
>;
