import { getSignupUserType } from "../getSignupUserType";
import type { DBGeneratedSchema } from "@common/DBGeneratedSchema";
import type { Users } from "@src/index";
import type { Profile } from "passport";
import type {
  LoginClientInfo,
  LoginParams,
  LoginSignupConfig,
} from "prostgles-server/dist/Auth/AuthTypes";
import type { DBOFullyTyped } from "prostgles-server/dist/DBSchemaBuilder/DBSchemaBuilder";
import type { SUser } from "../sessionUtils";
import { startRateLimitedLoginAttempt } from "../startRateLimitedLoginAttempt";
import { upsertSession } from "../upsertSession";
import type { AuthConfigForStateConnection } from "../subscribeToAuthSetupChanges";

type LoginReturnType = ReturnType<
  Required<LoginSignupConfig<DBGeneratedSchema, SUser>>["login"]
>;

export const loginWithProvider = async (
  {
    provider,
    profile,
  }: {
    provider: Extract<LoginParams, { type: "OAuth" }>["provider"];
    profile: Profile;
  },
  db: DBOFullyTyped<DBGeneratedSchema>,
  clientInfo: LoginClientInfo,
  database_config: AuthConfigForStateConnection["stateDatabaseConfig"],
  startTotpChallenge: (user: Users) => void,
): Promise<LoginReturnType> => {
  const { user_agent } = clientInfo;
  const auth_provider_user_id = profile.id;
  if (!auth_provider_user_id) {
    return "server-error";
  }
  const username = `${provider}-${auth_provider_user_id}`;
  const auth_provider = provider;
  const matchingUser = await db.users.findOne({ auth_provider, username });
  /* The callback already passed the IP limit. Count each submitted code as a login attempt. */
  if (matchingUser?.status === "active" && matchingUser["2fa"]?.enabled) {
    startTotpChallenge(matchingUser);
    return "totp-token-missing";
  }

  const rateLimitInfo = await startRateLimitedLoginAttempt(db, clientInfo, {
    auth_type: "oauth",
    auth_provider: provider,
  });
  if ("success" in rateLimitInfo) {
    return rateLimitInfo.code;
  }
  const { onSuccess, ip, failedTooManyTimes } = rateLimitInfo;
  if (failedTooManyTimes) {
    return "rate-limit-exceeded";
  }
  let user: Users;
  if (matchingUser) {
    if (matchingUser.status !== "active") {
      return "inactive-account";
    }
    user = matchingUser;
  } else {
    if (database_config.auth_providers?.signupMode !== "public") {
      return "no-match";
    }
    const name =
      profile.displayName ||
      (provider === "github" ? profile.username : profile.name?.givenName);
    user = await db.users
      .insert(
        {
          username,
          name,
          email: profile.emails?.[0]?.value,
          auth_provider,
          auth_provider_user_id,
          auth_provider_profile: profile,
          registration: {
            type: "OAuth",
            provider,
            profile,
            user_id: auth_provider_user_id,
          },
          type: getSignupUserType(database_config.auth_created_user_type),
          status: "active",
          password: "",
        },
        { returning: "*" },
      )
      .catch((e) => {
        console.error(e);
        return Promise.reject("Could not create user");
      });
  }

  await onSuccess();
  const session = await upsertSession({
    user,
    ip,
    db,
    user_agent,
    database_config,
  });
  return { session, response: { success: true } };
};
