import { ConnectionString, HostType } from "connection-string";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSConnectionInfo } from "../electronConfig";
export type Connections = Required<DBGeneratedSchema["connections"]["columns"]>;
export type ConnectionInsert = DBGeneratedSchema["connections"]["columns"];

type ConnectionDefaults = Pick<
  DBSConnectionInfo,
  "db_host" | "db_name" | "db_port" | "db_ssl" | "db_user"
>;
const getDefaults = (c: Partial<ConnectionDefaults>) =>
  ({
    db_host: c.db_host ?? "localhost",
    db_name: c.db_name ?? "postgres",
    db_user: c.db_user ?? "postgres",
    db_port: c.db_port ?? 5432,
    db_ssl: c.db_ssl ?? "prefer",
  }) satisfies Required<ConnectionDefaults>;

type ValidatedConnectionDetails = Required<ConnectionDefaults> & {
  db_conn: string;
  db_pass?: string;
};

export type ConnectionInfo = Partial<
  DBSConnectionInfo | Connections | ConnectionInsert
>;

export const validateConnection = <C extends ConnectionInfo>(
  rawConnection: C,
): C & ValidatedConnectionDetails => {
  const result = { ...rawConnection };

  if (rawConnection.type === "Connection URI") {
    const db_conn =
      rawConnection.db_conn ||
      validateConnection({
        ...result,
        ...getDefaults(result),
        type: "Standard",
      }).db_conn;

    const cs = new ConnectionString(db_conn);
    const params = cs.params ?? {};
    const {
      sslmode,
      host,
      port = "5432",
      dbname,
      user,
      password,
    } = params as {
      sslmode?: ConnectionDefaults["db_ssl"];
      host?: string;
      port?: string;
      dbname?: string;
      user?: string;
      password?: string;
    };

    const { db_host, db_port, db_user, db_name, db_ssl } = getDefaults({
      db_host: cs.hosts?.[0]?.name || host,
      db_port: cs.hosts?.[0]?.port || +port,
      db_user: cs.user ?? (user || "postgres"),
      db_name: cs.path?.join("/") ?? dbname,
      db_ssl: sslmode,
    });

    const validated = {
      ...rawConnection,
      db_conn,
      db_host,
      db_port,
      db_user,
      db_name,
      db_ssl,
      db_pass: cs.password ?? password,
    };

    return validated;
  } else if (rawConnection.type === "Standard" || rawConnection.db_host) {
    const { db_host, db_port, db_user, db_name, db_ssl, db_pass } = {
      ...getDefaults(rawConnection),
      ...rawConnection,
    };
    const cs = new ConnectionString(null, {
      protocol: "postgres",
      /* Encode the host as supplied. Parsing it as host:port truncates bare IPv6 addresses. */
      hosts: [{ name: db_host, port: db_port, type: HostType.domain }],
    });
    cs.password = db_pass ?? undefined;
    cs.user = db_user;
    cs.path = [db_name];
    cs.params = { sslmode: rawConnection.db_ssl ?? "prefer" };
    const db_conn = cs.toString();

    const validated = {
      ...rawConnection,
      db_host,
      db_port,
      db_user,
      db_name,
      db_ssl,
      db_conn,
      db_pass: rawConnection.db_pass ?? "",
    };

    return validated;
  } else {
    throw "Not supported";
  }
};
