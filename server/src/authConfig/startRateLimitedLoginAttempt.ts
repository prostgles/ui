import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { DBSSchema } from "@common/publishUtils";
import { HOUR } from "@common/utils";
import type { LoginClientInfo } from "prostgles-server/dist/Auth/AuthTypes";
import type { DBOFullyTyped } from "prostgles-server/dist/DBSchemaBuilder/DBSchemaBuilder";
import { type AuthResponse, isEmpty, pickKeys } from "prostgles-types";
import { waitForDatabaseConfig } from "./subscribeToAuthSetupChanges";

type FailedAttemptsInfo =
  | {
      ip: string;
      failedTooManyTimes: boolean;
      disabled?: false;
      matchByFilter: Pick<
        LoginClientInfo,
        "ip_address" | "x_real_ip" | "ip_address_remote"
      >;
    }
  | {
      ip: string;
      matchByFilter?: undefined;
      failedTooManyTimes: false;
      disabled?: true;
    };
export const getFailedTooManyTimes = async (
  db: DBOFullyTyped<DBGeneratedSchema>,
  clientInfo: LoginClientInfo,
): Promise<FailedAttemptsInfo | AuthResponse.AuthFailure> => {
  const lastHour = new Date(Date.now() - 1 * HOUR).toISOString();
  const database_config = await waitForDatabaseConfig();
  const loginIPs = getIPsFromClientInfo(clientInfo, database_config);
  if (loginIPs.disabled) return loginIPs;
  const { ip, ipFromMatchByFilterKey, matchByFilterKey } = loginIPs;
  if (!ipFromMatchByFilterKey) {
    return {
      success: false,
      code: "something-went-wrong",
      message: "Invalid/empty ip",
    };
  }
  const matchByFilter = pickKeys(clientInfo, [matchByFilterKey]);
  if (isEmpty(matchByFilter)) {
    const message =
      "matchByFilter is empty " +
      JSON.stringify([matchByFilter, matchByFilterKey]);

    return {
      success: false,
      code: "something-went-wrong",
      message,
    };
  }
  const previousFails = await db.login_attempts.find({
    ...matchByFilter,
    failed: true,
    created: { ">=": lastHour },
  });
  const maxAttemptsPerHour = Math.max(
    1,
    database_config.login_rate_limit.maxAttemptsPerHour,
  );
  // Concurrent session checks can log the same missing SID more than once.
  const failedAttemptCount = new Set(
    previousFails.map(({ auth_type, sid, id }) =>
      auth_type === "session-id" && sid ? `session:${sid}` : `attempt:${id}`,
    ),
  ).size;
  if (failedAttemptCount >= maxAttemptsPerHour) {
    return { ip, matchByFilter, failedTooManyTimes: true };
  }

  return { ip, matchByFilter, failedTooManyTimes: false };
};

type AuthAttepmt =
  | {
      auth_type: "login" | "registration" | "otp-code";
      username: string;
    }
  | { auth_type: "oauth"; auth_provider: string }
  | { auth_type: "magic-link"; magic_link_id: string }
  | { auth_type: "session-id"; sid: string };

/**
 * Used to prevent ip addresses from authentication after too many recent failed attempts
 * Configured in global_settings.login_rate_limit found in Server settings page
 */
export const startRateLimitedLoginAttempt = async (
  db: DBOFullyTyped<DBGeneratedSchema>,
  clientInfo: LoginClientInfo,
  authInfo: AuthAttepmt,
) => {
  const failedInfo = await getFailedTooManyTimes(db, clientInfo);
  if ("success" in failedInfo) {
    return failedInfo;
  }
  const { failedTooManyTimes, matchByFilter, ip, disabled } = failedInfo;
  const result = {
    ip,
    onSuccess: async () => {},
    disabled,
    failedTooManyTimes,
  };
  if (failedTooManyTimes || disabled) {
    return result;
  }

  /** In case of a bad sid do not log it multiple times */
  if (authInfo.auth_type === "session-id") {
    const alreadyFailedOnThisSID = await db.login_attempts.findOne(
      { ...matchByFilter, failed: true, sid: authInfo.sid },
      { orderBy: { created: false } },
    );
    if (alreadyFailedOnThisSID) {
      return result;
    }
  }

  const loginAttempt = await db.login_attempts.insert(
    {
      failed: true,
      ...authInfo,
      ...clientInfo,
      user_agent: clientInfo.user_agent ?? "",
      x_real_ip: clientInfo.x_real_ip ?? "",
      ip_address_remote: clientInfo.ip_address_remote ?? "",
    },
    { returning: { id: 1 } },
  );
  return {
    ip,
    failedTooManyTimes,
    loginAttemptId: loginAttempt.id,
    onSuccess: async () => {
      await db.login_attempts.update(
        { id: loginAttempt.id },
        { failed: false },
      );

      /**
       * Upon successfully confirming an email
       * must delete all failed attempts within last day for that email
       * */
      if (
        authInfo.auth_type === "otp-code" ||
        authInfo.auth_type === "login" ||
        authInfo.auth_type === "magic-link"
      ) {
        const getUsername = async () => {
          if (authInfo.auth_type === "magic-link") {
            const user = await db.users.findOne({
              $existsJoined: { magic_links: { id: authInfo.magic_link_id } },
            });
            return user?.username;
          }
          return authInfo.username;
        };

        const username = await getUsername();
        if (!username) throw "No username found for magic link";
        await db.login_attempts.delete({
          ...matchByFilter,
          username,
          failed: true,
          created: { ">=": new Date(Date.now() - 24 * HOUR).toISOString() },
        });
      }
    },
  };
};

export const getIPsFromClientInfo = (
  clientInfo: LoginClientInfo,
  {
    login_rate_limit: { groupBy },
    login_rate_limit_enabled,
  }: Pick<
    DBSSchema["database_configs"],
    "login_rate_limit_enabled" | "login_rate_limit"
  >,
) => {
  const { ip_address } = clientInfo;

  if (!login_rate_limit_enabled) {
    return {
      ip:
        ip_address ||
        clientInfo.ip_address_remote ||
        clientInfo.x_real_ip ||
        "",
      failedTooManyTimes: false,
      disabled: true,
    } satisfies FailedAttemptsInfo;
  }
  const matchByFilterKey = (
    {
      ip: "ip_address",
      "x-real-ip": "x_real_ip",
      remote_ip: "ip_address_remote",
    } as const
  )[groupBy];

  const ipFromMatchByFilterKey = clientInfo[matchByFilterKey];
  const ip = ipFromMatchByFilterKey ?? ip_address;
  return { ip, ipFromMatchByFilterKey, matchByFilterKey };
};
