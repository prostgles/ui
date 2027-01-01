import { envNames } from "@common/envNames";
import * as dotenv from "dotenv";
import path from "path";
import type { DBSConnectionInfo } from "./electronConfig";
import { actualRootDir } from "./electronConfig";
import { DB_SSL_ENUM } from "./tableConfig/tableConfigConnections";
import { validateConnection } from "./connectionUtils/validateConnection";
import { getCliDatabaseConfig } from "./cli/getCliDatabaseConfig";

const envFileVars =
  process.env[envNames.uiConfig] ?
    undefined
  : dotenv.config({
      path: path.resolve(actualRootDir + "/../.env"),
    });

const environment: NodeJS.ProcessEnv = {
  ...(envFileVars?.parsed ?? {}),
  ...process.env,
};

export const {
  [envNames.adminUsername]: adminUsername = "",
  [envNames.adminPassword]: adminPassword = "",
  [envNames.strictCookie]: strictCookie,
} = environment;

export const secureCookie =
  Boolean(environment[envNames.uiConfig]) &&
  environment.NODE_ENV === "production";

const postgresSsl = environment[envNames.postgresSsl]?.trim().toLowerCase();
const db_ssl: DBSConnectionInfo["db_ssl"] =
  DB_SSL_ENUM.find((mode) => mode === postgresSsl) ?? "prefer";

const stateDatabaseUrl =
  process.env[envNames.uiConfig] ?
    getCliDatabaseConfig(process.env).state.url
  : environment[envNames.postgresUrl];

export const DBS_CONNECTION_INFO = validateConnection({
  name: "Prostgles UI state",
  type: !stateDatabaseUrl ? "Standard" : "Connection URI",
  db_conn: stateDatabaseUrl ?? null,
  db_name: environment[envNames.postgresDatabase],
  db_user: environment[envNames.postgresUser],
  db_pass: environment[envNames.postgresPassword] ?? null,
  db_host: environment[envNames.postgresHost],
  db_port: parseInt(environment[envNames.postgresPort] ?? "5432"),
  db_ssl,
});
