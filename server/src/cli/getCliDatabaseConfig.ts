import { envNames } from "@common/envNames";
import { ConnectionString } from "connection-string";

export const getCliDatabaseConfig = (environment: NodeJS.ProcessEnv) => {
  const serverUrl = getRequiredVariable(environment, envNames.pgServerUrl);
  const stateName = getRequiredVariable(environment, envNames.stateDbName);
  const appName = getRequiredVariable(environment, envNames.appDbName);
  if (stateName === appName) {
    throw new Error("The state and app database names must be different.");
  }
  return {
    serverUrl: getMaintenanceDatabaseUrl(serverUrl),
    state: { name: stateName, url: getDatabaseUrl(serverUrl, stateName) },
    project: { name: appName, url: getDatabaseUrl(serverUrl, appName) },
  };
};

export const getDatabaseUrl = (serverUrl: string, databaseName: string) => {
  if (
    !databaseName ||
    databaseName.includes("\0") ||
    Buffer.byteLength(databaseName) > 63
  ) {
    throw new Error(
      "Database names must contain between 1 and 63 bytes and no null characters.",
    );
  }
  const connection = new ConnectionString(serverUrl);
  connection.path = [databaseName];
  if (connection.params) {
    delete connection.params.dbname;
    delete connection.params.database;
  }
  return connection.toString();
};

const getMaintenanceDatabaseUrl = (serverUrl: string) => {
  const connection = new ConnectionString(serverUrl);
  if (!connection.path?.join("/") && !connection.params?.dbname) {
    connection.path = ["postgres"];
  }
  return connection.toString();
};

const getRequiredVariable = (environment: NodeJS.ProcessEnv, name: string) => {
  const value = environment[name];
  if (!value?.trim()) throw new Error(`${name} is required.`);
  return value;
};
