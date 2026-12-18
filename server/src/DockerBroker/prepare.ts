/* Runs at image build time. Only immutable service definitions enter the broker. */
import {
  chmodSync,
  cpSync,
  lstatSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import {
  prostglesServices,
  resolveServiceBuildContext,
  type ProstglesService,
} from "../ServiceManager/ServiceManagerTypes";
import { loadCliServices } from "../cli/loadCliServices";
import {
  serviceRegistryFileName,
  type BrokerServiceRegistry,
} from "./serviceRegistry";

const prepareBroker = () => {
  const [directory, project] = process.argv.slice(2);
  if (!directory) {
    throw new Error("Expected a broker output directory");
  }
  const registry = Object.create(null) as BrokerServiceRegistry;
  for (const group of [
    {
      services: prostglesServices,
      serviceRoot: resolve(
        __dirname,
        "../../../../src/ServiceManager/services",
      ),
    },
    project ? loadCliServices(resolve(project)) : undefined,
  ]) {
    if (!group) {
      continue;
    }
    for (const [name, service] of Object.entries<ProstglesService>(
      group.services,
    )) {
      if (Object.hasOwn(registry, name)) {
        throw new Error("Duplicate broker service: " + name);
      }
      const { configs, env, gpus, port, pullBaseImages, volumes } = service;
      const context = join("contexts", String(Object.keys(registry).length));
      const stagedContext = join(directory, context);
      cpSync(
        resolveServiceBuildContext(group.serviceRoot, name, service),
        stagedContext,
        { recursive: true, verbatimSymlinks: true },
      );
      makeContextReadable(stagedContext);
      registry[name] = {
        configs,
        env,
        gpus,
        port,
        pullBaseImages,
        volumes,
        context,
      };
    }
  }
  writeFileSync(
    join(directory, serviceRegistryFileName),
    JSON.stringify(registry),
  );
  cpSync(
    resolve(__dirname, "../../../docker-broker/server.js"),
    join(directory, "server.js"),
  );
};

/* The broker hashes the copied context after dropping privileges. */
const makeContextReadable = (entryPath: string) => {
  const entry = lstatSync(entryPath);
  if (entry.isDirectory()) {
    chmodSync(entryPath, entry.mode | 0o555);
    for (const child of readdirSync(entryPath)) {
      makeContextReadable(join(entryPath, child));
    }
  } else if (entry.isFile()) {
    chmodSync(entryPath, entry.mode | 0o444);
  }
};

if (require.main === module) {
  prepareBroker();
}
