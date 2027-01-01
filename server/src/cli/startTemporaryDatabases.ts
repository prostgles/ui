import { escapeIdentifier } from "pg";
import {
  createProjectDatabase,
  type ProjectRole,
} from "./createProjectDatabase";
import { getDatabaseConfig } from "./getCliDatabaseConfig";
import {
  getTemporaryClusterOptions,
  startTemporaryCluster,
  type TemporaryCluster,
  type TemporaryClusterConfig,
} from "./startTemporaryCluster";

export { TEST_DATABASE_NAMESPACE } from "./createProjectDatabase";

export const startTemporaryDatabases = async ({
  projectRole = "owner",
  separateProjectCluster = false,
  ...clusterConfig
}: TemporaryClusterConfig & {
  projectRole?: ProjectRole;
  separateProjectCluster?: boolean;
}) => {
  const clusterOptions = await getTemporaryClusterOptions(clusterConfig);
  const { project, state, dispose } = await startTemporaryCluster(
    clusterOptions,
    async (cluster) => ({
      state:
        separateProjectCluster ? undefined : await createStateDatabase(cluster),
      project: await createProjectDatabase({
        ...cluster,
        name: `${cluster.baseName}_project`,
        projectRole,
      }),
    }),
  );
  if (state) {
    return { project, state, dispose };
  }
  try {
    const stateCluster = await startTemporaryCluster(
      { ...clusterOptions, logPath: `${clusterOptions.logPath}.state.log` },
      async (cluster) => ({ state: await createStateDatabase(cluster) }),
    );
    return {
      project,
      state: stateCluster.state,
      dispose: async () => {
        await Promise.all([dispose(), stateCluster.dispose()]);
      },
    };
  } catch (error) {
    await dispose();
    throw error;
  }
};

const createStateDatabase = async ({
  baseName,
  maintenance,
  serverUrl,
}: TemporaryCluster) => {
  const name = `${baseName}_state`;
  await maintenance.query(`CREATE DATABASE ${escapeIdentifier(name)}`);
  return getDatabaseConfig({ serverUrl, name });
};
