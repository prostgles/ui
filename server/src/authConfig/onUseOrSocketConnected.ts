import { getClientRequestIPsInfo } from "prostgles-server/dist/Auth/AuthHandler";
import type { NetworkClientRequest } from "prostgles-server/dist/Auth/AuthTypes";
import type { DB } from "prostgles-server/dist/initProstgles";
import { CHANNELS } from "prostgles-types";
import type { Server } from "socket.io";
import { checkClientIP, getLoginIp } from "./sessionUtils";
import type { AuthConfigForConnection } from "./subscribeToAuthSetupChanges";

export const getIPPolicy = (
  _dbs: DB,
  {
    stateDatabaseConfig,
    connectionDatabaseConfig,
  }: Pick<AuthConfigForConnection, "stateDatabaseConfig"> &
    Partial<Pick<AuthConfigForConnection, "connectionDatabaseConfig">>,
) => {
  const configs = [stateDatabaseConfig];
  if (connectionDatabaseConfig) {
    configs.push(connectionDatabaseConfig);
  }
  const enabledAllowlists = configs.filter(
    (config) => config.allowed_ips_enabled,
  );
  const allowlists = enabledAllowlists.map(
    ({ id, allowed_ips, login_rate_limit }) => ({
      id,
      allowed_ips,
      groupBy: login_rate_limit.groupBy,
    }),
  );

  const checkIP = async (reqInfo: NetworkClientRequest) => {
    for (const config of enabledAllowlists) {
      const { isAllowed } = await checkClientIP(_dbs, reqInfo, config);
      if (!isAllowed) {
        return { error: "Your IP is not allowed", httpCode: 403 } as const;
      }
    }
  };

  const recheckSockets = async (io: Server) => {
    if (!allowlists.length) {
      return;
    }
    /* Share each decision across sockets with the same effective addresses. */
    const checks = new Map<string, ReturnType<typeof checkIP>>();
    await Promise.all(
      Array.from(io.sockets.sockets.values(), async (socket) => {
        const client = getClientRequestIPsInfo({ socket });
        const key = JSON.stringify(
          allowlists.map(({ groupBy }) => getLoginIp(client, groupBy).ip),
        );
        const check = checks.get(key) ?? checkIP({ socket });
        checks.set(key, check);
        const denied = await check;
        if (denied) {
          /* A client opening during the reload is still waiting for a reply. */
          socket.emit(CHANNELS.CONNECTION, { error: denied.error });
          socket.disconnect();
        }
      }),
    );
  };
  return { allowlists, checkIP, recheckSockets };
};
