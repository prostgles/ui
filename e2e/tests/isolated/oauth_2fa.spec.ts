import { registerClient } from "@modelcontextprotocol/sdk/client/auth.js";
import { OpenIdProviderMetadataSchema } from "@modelcontextprotocol/sdk/shared/auth.js";
import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { generate } from "otplib";
import type { AuthRequest } from "prostgles-types";
import { sidKeyName } from "../../../common/authTypesAndConstants";
import { envNames } from "../../../common/envNames";
import type { DBSSchema } from "../../../common/publishUtils";
import { DAY, ROUTES } from "../../../common/utils";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { completeMcpConsent } from "../testAskLLM/testRemoteMcpRecovery";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { getLoginSubmitButton, runDbsMethod } from "../utils/utils";
import { expect, test } from "./keycloakFixtures";

test.skip(!!process.env[envNames.onlyVideo], "Only recording videos");

test("OAuth requires Prostgles 2FA even with an active provider session", async ({
  page,
  request,
  keycloak,
}) => {
  const issuer = `${keycloak.keycloakOrigin}/realms/mcp`;
  const discovery = await request.get(
    `${issuer}/.well-known/openid-configuration`,
  );
  const metadata = OpenIdProviderMetadataSchema.parse(await discovery.json());
  if (!metadata.userinfo_endpoint) {
    throw new Error("Missing Keycloak userinfo endpoint");
  }
  const configId = "oauth-2fa-e2e";
  const configPath = createConfigTestProject({ id: configId, tableConfig: {} });
  /* Point Passport's Google strategy at Keycloak for the entire OIDC exchange. */
  appendFileSync(
    join(configPath, "index.js"),
    `
    const google = require("passport-google-oauth20");
    google.Strategy = class extends google.Strategy {
      constructor(options, verify) {
        super({ ...options, ...${JSON.stringify({
          authorizationURL: metadata.authorization_endpoint,
          tokenURL: metadata.token_endpoint,
          userProfileURL: metadata.userinfo_endpoint,
          scope: "openid profile email",
        })} }, verify);
        this._oauth2.useAuthorizationHeaderforGET(true);
      }
    };
    `,
  );
  const deployment = await createTestDeployment({
    configId,
    configPath,
    logPath: test.info().outputPath("oauth-2fa-server.log"),
  });
  try {
    const { endpoint } = deployment;
    const client = await registerClient(issuer, {
      metadata,
      clientMetadata: {
        redirect_uris: [`${endpoint}/auth/oauth/google/callback`],
        token_endpoint_auth_method: "client_secret_post",
      },
    });
    if (!client.client_secret) {
      throw new Error("Missing Keycloak client secret");
    }
    const admin = await deployment.connectStateAs("admin");
    const authProviders = {
      website_url: endpoint,
      signupMode: "public",
      google: {
        enabled: true,
        clientID: client.client_id,
        clientSecret: client.client_secret,
      },
    } satisfies DBSSchema["database_configs"]["auth_providers"];
    const stateConfig = {
      $existsJoined: { connections: { is_state_db: true } },
    };
    await admin.db.database_configs!.update(stateConfig, {
      auth_providers: authProviders,
    });

    const loginUrl = endpoint + ROUTES.LOGIN;
    const loginWithGoogle = async () => {
      await page.goto(loginUrl);
      await page.getByRole("button", { name: "Continue with google" }).click();
    };
    await loginWithGoogle();
    await completeMcpConsent(page);
    await page.waitForURL(
      (url) => url.origin === endpoint && !url.pathname.startsWith("/auth/"),
    );
    const setup = await runDbsMethod(page, "create2FA");
    const getToken = () => generate({ secret: setup.secret });
    await runDbsMethod(page, "enable2FA", { token: await getToken() }).catch(
      (error: unknown) => {
        expect(error).toMatchObject({
          message: "Socket disconnected before receiving a response",
        });
      },
    );
    const user = await admin.db.users!.findOne({ auth_provider: "google" });
    if (!user) {
      throw new Error("Missing OAuth user");
    }
    expect(user.has_2fa_enabled).toBe(true);
    const activeSessions = () =>
      admin.db.sessions!.count({ user_id: user.id, active: true });
    await expect.poll(activeSessions).toBe(0);

    const expectChallenge = async () => {
      /* Keep Keycloak signed in, clearing only the revoked Prostgles cookie. */
      await page.context().clearCookies({ name: sidKeyName });
      await loginWithGoogle();
      await expect(page.locator("#totp_token")).toBeVisible();
      expect(await activeSessions()).toBe(0);
      const cookies = await page.context().cookies(loginUrl);
      expect(cookies.some(({ name }) => name === sidKeyName)).toBe(false);
      return cookies.map(({ name, value }) => `${name}=${value}`).join("; ");
    };
    const expectRejectedChallenge = async (cookie: string) => {
      const response = await request.post(loginUrl, {
        headers: { cookie },
        data: {
          username: user.username,
          totp_recovery_code: setup.recoveryCode,
        } satisfies AuthRequest.LoginData,
        maxRedirects: 0,
      });
      expect(await response.json()).toMatchObject({ code: "is-from-OAuth" });
      expect(await activeSessions()).toBe(0);
    };
    const challengeCookie = await expectChallenge();
    /* Rebuilding the login handler must preserve the pending second factor. */
    const sessionDays = 3;
    await admin.db.database_configs!.update(stateConfig, {
      session_max_age_days: sessionDays,
    });
    await expectRejectedChallenge("");
    const missingCode = await page.request.post(loginUrl, {
      data: { username: user.username } satisfies AuthRequest.LoginData,
      maxRedirects: 0,
    });
    expect(await missingCode.json()).toMatchObject({
      code: "totp-token-missing",
    });
    await page.locator("#totp_token").fill("12345");
    await getLoginSubmitButton(page).click();
    await expect(page.getByTestId("Login.error")).toContainText(
      "Invalid totp code",
    );
    expect(await activeSessions()).toBe(0);
    await page.locator("#totp_token").fill(await getToken());
    await getLoginSubmitButton(page).click();
    await expect(page.locator("#totp_token")).not.toBeVisible();
    await expect.poll(activeSessions).toBe(1);
    const session = await admin.db.sessions!.findOne({
      user_id: user.id,
      active: true,
    });
    expect(Number(session?.expires)).toBeLessThanOrEqual(
      Date.now() + sessionDays * DAY,
    );

    await page.request.post(endpoint + ROUTES.LOGOUT);
    await expect.poll(activeSessions).toBe(0);
    await expectRejectedChallenge(challengeCookie);
    await expectChallenge();
    await page.getByRole("button", { name: "Enter recovery code" }).click();
    await page.locator("#totp_recovery_code").fill(setup.recoveryCode);
    await getLoginSubmitButton(page).click();
    await expect(page.locator("#totp_recovery_code")).not.toBeVisible();
    await expect.poll(activeSessions).toBe(1);
  } finally {
    await deployment.dispose();
  }
});
