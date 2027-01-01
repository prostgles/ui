import { envNames } from "@common/envNames";
import { ConnectionString } from "connection-string";

export const getCliDatabaseConfig = (environment: NodeJS.ProcessEnv) => {
  const serverUrl = getRequiredVariable(environment, envNames.pgServerUrl);
  const appServerUrl = environment[envNames.appPgServerUrl]?.trim();
  const stateName = getRequiredVariable(environment, envNames.stateDbName);
  const appName = getRequiredVariable(environment, envNames.appDbName);
  if (stateName === appName) {
    throw new Error("The state and app database names must be different.");
  }
  return {
    serverUrl: getMaintenanceDatabaseUrl(serverUrl),
    state: getDatabaseConfig({ serverUrl, name: stateName }),
    project: {
      ...getDatabaseConfig({
        serverUrl: appServerUrl || serverUrl,
        name: appName,
      }),
      provision: !appServerUrl,
    },
  };
};

export const getDatabaseConfig = ({
  serverUrl,
  name,
  credentials,
}: {
  serverUrl: string;
  name: string;
  credentials?: { user: string; password: string };
}) => {
  if (!name || name.includes("\0") || Buffer.byteLength(name) > 63) {
    throw new Error(
      "Database names must contain between 1 and 63 bytes and no null characters.",
    );
  }
  const connection = parseServerUrl(serverUrl);
  connection.path = [name];
  delete connection.params?.dbname;
  delete connection.params?.database;
  if (credentials) {
    connection.user = credentials.user;
    connection.password = credentials.password;
    delete connection.params?.user;
    delete connection.params?.password;
  }
  return { name, url: connection.toString() };
};

const parseServerUrl = (url: string) => {
  const connection = new ConnectionString(url);
  const host =
    connection.hostname ?? String(connection.params?.host ?? "localhost");
  if (
    !connection.params?.sslmode &&
    !host.startsWith("/") &&
    !["localhost", "127.0.0.1", "[::1]", "::1"].includes(host)
  ) {
    connection.params = { ...connection.params, sslmode: "verify-full" };
  }
  return connection;
};

const getMaintenanceDatabaseUrl = (serverUrl: string) => {
  const connection = parseServerUrl(serverUrl);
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
