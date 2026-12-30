import { getAuth } from "@src/authConfig/getAuth";
import type { SUser } from "@src/authConfig/sessionUtils";
import type { AuthConfigForConnection } from "@src/authConfig/subscribeToAuthSetupChanges";
import type { AuthConfig } from "prostgles-server";
import type { DB } from "prostgles-server/dist/initProstgles";
import type { DBS } from "..";
import type { getConnectionHttpServer } from "./getConnectionHttpServer";
import { getConnectionUser } from "./getConnectionUser";
import { isObject } from "prostgles-types";

export const getConnectionAuth = async (
  server: ReturnType<typeof getConnectionHttpServer>,
  dbs: DBS,
  _dbs: DB,
  authData: AuthConfigForConnection,
) => {
  const auth = await getAuth(server.app, dbs, authData, (reqInfo) =>
    server.ipPolicy.checkIP(reqInfo),
  );
  return {
    ...(!authData.connection.is_state_db && authData.connection.port ?
      (auth as unknown as AuthConfig<void, SUser>)
    : {}),
    sidKeyName: auth.sidKeyName,
    cacheSession: auth.cacheSession,
    onUseOrSocketConnected: auth.onUseOrSocketConnected,
    getUser: async (sid, __, _, cl, reqInfo) => {
      const result = await auth.getUser(sid, dbs, _dbs, cl, reqInfo);
      if (!result || !isObject(result) || !("user" in result) || !result.user) {
        return result;
      }
      const user = await getConnectionUser(
        dbs,
        authData.connection,
        result.user,
      );
      if (!user) return undefined;
      return {
        ...result,
        user,
      };
    },
    findUser: async (filter) =>
      getConnectionUser(dbs, authData.connection, await auth.findUser(filter)),
  } satisfies AuthConfig<void, SUser>;
};
