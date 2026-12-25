import { envNames } from "@common/envNames";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import * as crypto from "crypto";
import { isIP } from "node:net";
import { getClientRequestIPsInfo } from "prostgles-server/dist/Auth/AuthHandler";
import type {
  BasicSession,
  LoginClientInfo,
  NetworkClientRequest,
} from "prostgles-server/dist/Auth/AuthTypes";
import type { DBHandlerServer } from "prostgles-server";
import type { DB } from "prostgles-server/dist/initProstgles";
import { strictCookie } from "../envVars";
import type { DBS, Users } from "../index";

export type Sessions = DBSSchema["sessions"];
export const parseAsBasicSession = (s: Sessions): BasicSession => {
  // TODO send sid and set id as hash of sid
  return {
    ...s,
    sid: s.id,
    expires: +s.expires,
    onExpiration: s.type === "api_token" ? "show_error" : "redirect",
  };
};

export const createSessionSecret = () => {
  return crypto.randomBytes(48).toString("hex");
};

export const makeSession = async (
  user: Pick<Users, "id" | "type"> | undefined,
  client: Pick<Sessions, "user_agent" | "ip_address" | "type"> & {
    sid?: string;
  },
  dbo: Pick<DBHandlerServer<DBGeneratedSchema>, "sessions">,
  expires = 0,
): Promise<BasicSession> => {
  if (user) {
    const session = await dbo.sessions.insert(
      {
        id: client.sid ?? createSessionSecret(),
        user_id: user.id,
        user_type: user.type,
        expires,
        type: client.type,
        ip_address: client.ip_address,
        user_agent: client.user_agent,
      },
      { returning: "*" },
    );

    return parseAsBasicSession(session);
  } else {
    throw "Invalid user";
  }
};

export type SUser = {
  sid: string;
  user: Users;
  clientUser: {
    sid: string;
    uid: string;
    has_2fa: boolean;
  } & Omit<Users, "password" | "2fa">;
  isAnonymous: boolean;
};

export const authCookieOpts =
  process.env[envNames.strictCookie] || strictCookie ?
    {}
  : {
      secure: false,
      sameSite: "lax", //  "none"
    };

const loginIpColumns = {
  ip: "ip_address",
  "x-real-ip": "x_real_ip",
  remote_ip: "ip_address_remote",
} as const satisfies Record<
  DBSSchema["database_configs"]["login_rate_limit"]["groupBy"],
  keyof LoginClientInfo
>;

export const getLoginIp = (
  clientInfo: LoginClientInfo,
  groupBy: keyof typeof loginIpColumns,
) => {
  const column = loginIpColumns[groupBy];
  const address = clientInfo[column];
  const ip =
    address && isIP(address) && !address.includes("%") ? address : undefined;
  return { column, ip };
};

/**
 * This is mainly used to ensure that when there is passwordless admin access external IPs cannot connect
 */
export const checkClientIP = async (
  dbsOrTxSql: Pick<DB, "oneOrNone">,
  args: NetworkClientRequest,
  {
    id,
    login_rate_limit,
  }: Pick<DBSSchema["database_configs"], "id" | "login_rate_limit">,
) => {
  const clientInfo = getClientRequestIPsInfo(args);
  const { ip } = getLoginIp(clientInfo, login_rate_limit.groupBy);
  const { ip_address, ip_address_remote, x_real_ip } = clientInfo;
  const addresses = { ip, ip_address, ip_address_remote, x_real_ip };
  if (!ip) return { ...addresses, isAllowed: false };
  const row = await dbsOrTxSql.oneOrNone<{ is_allowed: boolean | null }>(
    "SELECT ${ip}::inet <<= any (allowed_ips::inet[]) AS is_allowed FROM database_configs WHERE id = ${database_config_id}",
    { ip, database_config_id: id },
  );
  return { ...addresses, isAllowed: row?.is_allowed };
};

export const PASSWORDLESS_ADMIN_ALREADY_EXISTS_ERROR =
  "Only 1 session is allowed for the passwordless admin. If you're seeing this then the passwordless admin session has already been assigned to a different device/browser";

export const insertUser = async (
  db: Pick<DBS, "users">,
  u: Parameters<typeof db.users.insert>[0] & { password: string },
) => {
  const user = await db.users.insert(u, { returning: "*" });
  return user;
};
