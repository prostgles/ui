import { oauthTotpUsernameParam } from "@common/authTypesAndConstants";
import type { DBSSchema } from "@common/publishUtils";
import { MINUTE, ROUTES } from "@common/utils";
import type { Users } from "@src/index";
import type { HttpClientRequest } from "prostgles-server/dist/Auth/AuthTypes";
import { isEqual } from "prostgles-types";
import { authCookieOpts, createSessionSecret } from "../sessionUtils";

const cookieName = "oauth_totp";
const lifetime = 5 * MINUTE;

/* Login handlers are rebuilt on unrelated settings changes. Keep challenges scoped to the issuing app and provider configuration. */
const pending = new Map<
  string,
  {
    app: HttpClientRequest["httpReq"]["app"];
    configId: DBSSchema["database_configs"]["id"];
    providers: DBSSchema["database_configs"]["auth_providers"];
    userId: Users["id"];
    provider: Users["auth_provider"];
    expires: number;
  }
>();

export const createOAuthTotpChallenges = ({
  id,
  auth_providers,
  cookie_options,
}: Pick<
  DBSSchema["database_configs"],
  "id" | "auth_providers" | "cookie_options"
>) => {
  const cookieOptions = {
    path: ROUTES.LOGIN,
    httpOnly: true,
    sameSite: "lax",
    secure: cookie_options?.secure ?? authCookieOpts.secure ?? true,
  } as const;

  return {
    start: (user: Users, { httpReq, res }: HttpClientRequest) => {
      const token = createSessionSecret();
      pending.set(token, {
        app: httpReq.app,
        configId: id,
        providers: auth_providers,
        userId: user.id,
        provider: user.auth_provider,
        expires: Date.now() + lifetime,
      });
      setTimeout(() => pending.delete(token), lifetime).unref();
      res.cookie(cookieName, token, { ...cookieOptions, maxAge: lifetime });
      const fragment = new URLSearchParams({
        [oauthTotpUsernameParam]: user.username,
      });
      res.redirect(`${ROUTES.LOGIN}#${fragment.toString()}`);
    },
    get: (user: Users, { httpReq, res }: HttpClientRequest) => {
      const token: unknown = httpReq.cookies[cookieName];
      if (typeof token !== "string") {
        return;
      }
      const challenge = pending.get(token);
      if (
        !challenge ||
        challenge.app !== httpReq.app ||
        challenge.configId !== id ||
        !isEqual(challenge.providers, auth_providers) ||
        challenge.userId !== user.id ||
        challenge.provider !== user.auth_provider ||
        !user["2fa"]?.enabled ||
        challenge.expires <= Date.now()
      ) {
        return;
      }
      /* Only one concurrent submission can consume the verified provider login. */
      return () => {
        res.clearCookie(cookieName, cookieOptions);
        return pending.delete(token) && challenge.expires > Date.now();
      };
    },
  };
};
