import { generate } from "otplib";
import { createHash } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { getPasswordHash } from "../../../server/dist/server/src/authConfig/authUtils";
import prostgles from "../../../server/node_modules/prostgles-client";
import type {
  DBGeneratedSchema,
  GeneratedFunctionSchema,
} from "../../../common/DBGeneratedSchema";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { DEFAULT_EMAIL_VERIFICATION_TEMPLATE } from "../../../common/OAuthUtils";
import type { SchemaConfig } from "../../../server/dist/server/src/schemaConfig";
import type { DBSSchema } from "../../../common/publishUtils";
import { startMockSMTPServer } from "../mockSMTPServer";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { test, expect } from "../utils/fixtures";
import { openTable } from "../utils/utils";

for (const { emailLoginType, body, error } of [
  {
    emailLoginType: "withMagicLink",
    body: "Sign in: {{magicLink}}",
    error: "Extra placeholders: {{magicLink}} in body",
  },
  {
    emailLoginType: "withPassword",
    body: "Confirm your email: {{url}}",
    error: "Missing placeholder: {{code}} from body",
  },
] as const) {
  test(`CLI startup rejects an invalid ${emailLoginType} email template`, async () => {
    const config = {
      id: "invalid-auth-email-template-e2e",
      databaseConfig: {
        auth_providers: {
          website_url: "http://127.0.0.1",
          signupMode: "invitationOnly",
          email: {
            enabled: true,
            emailLoginType,
            smtp: {
              type: "smtp",
              host: "127.0.0.1",
              port: 1,
              user: "",
              pass: "",
            },
            emailTemplate: { ...DEFAULT_EMAIL_VERIFICATION_TEMPLATE, body },
          },
        },
      },
    } satisfies SchemaConfig;
    const configPath = createConfigTestProject(config);
    await expect(
      createTestDeployment({
        configPath,
        configId: config.id,
        logPath: test.info().outputPath("invalid-auth-email-template.log"),
      }).then((deployment) => deployment.dispose()),
    ).rejects.toThrow(
      `Invalid auth_providers.email.emailTemplate (${emailLoginType}): ${error}`,
    );
  });
}

test("CLI auth providers enable connection-scoped invitations for synced users", async ({
  browser,
  request,
}) => {
  const emails: { recipient: string; message: string }[] = [];
  const smtp = await startMockSMTPServer({
    port: 0,
    disabledCommands: ["AUTH", "STARTTLS"],
    onEmail: (email, callback) => {
      emails.push(email);
      callback();
    },
  });
  let deployment: Awaited<ReturnType<typeof createTestDeployment>> | undefined;
  try {
    const config = {
      id: "connection-user-invites-e2e",
      databaseConfig: {
        sync_users: true,
        auth_providers: {
          website_url: "http://127.0.0.1",
          signupMode: "invitationOnly",
          email: {
            enabled: true,
            allowInvites: true,
            emailLoginType: "withMagicLink",
            smtp: {
              type: "smtp",
              host: "127.0.0.1",
              port: smtp.port,
              user: "",
              pass: "",
            },
            emailTemplate: DEFAULT_EMAIL_VERIFICATION_TEMPLATE,
          },
        },
      },
      userTypes: {
        connection_reader: { description: "Read synced users" },
        connection_sql: { description: "Run SQL" },
      },
      tableConfig: {
        users: {
          columns: {
            id: "uuid PRIMARY KEY",
            username: "text NOT NULL",
            status: "text NOT NULL",
            last_updated: "bigint NOT NULL",
          },
        },
      },
      accessControl: [
        {
          userTypes: ["connection_reader"],
          dbPermissions: {
            type: "All views/tables",
            allowAllTables: ["select"],
          },
        },
        {
          userTypes: ["connection_sql"],
          dbPermissions: { type: "Run SQL", allowSQL: true },
        },
      ],
    } satisfies SchemaConfig;
    const configPath = createConfigTestProject(config);
    deployment = await createTestDeployment({
      projectRole: "owner",
      separateProjectCluster: true,
      configPath,
      configId: config.id,
      users: [
        { key: "admin", type: "admin" },
        { key: "owner", type: "connection_admin" },
        { key: "reader", type: "connection_reader" },
      ],
      logPath: test.info().outputPath("connection-user-invites-server.log"),
    });
    const stateAdmin = await deployment.connectStateAs("admin");
    const databaseConfigs = stateAdmin.db.database_configs!;
    const stateConfigFilter = {
      $existsJoined: { connections: { is_state_db: true } },
    };
    await test.step("invalid auth email templates roll back config inserts and updates", async () => {
      const { auth_providers } = config.databaseConfig;
      const invalidProviders = {
        ...auth_providers,
        email: {
          ...auth_providers.email,
          emailTemplate: {
            ...auth_providers.email.emailTemplate,
            body: "{{magicLink}}",
          },
        },
      } satisfies NonNullable<DBSSchema["database_configs"]["auth_providers"]>;
      const templateError = {
        message: expect.stringContaining(
          "Extra placeholders: {{magicLink}} in body",
        ),
      };
      const newConfig = {
        db_host: "localhost",
        db_port: 5432,
        db_name: "invalid_template",
      };
      await expect(
        databaseConfigs.insert({
          ...newConfig,
          auth_providers: invalidProviders,
        }),
      ).rejects.toMatchObject(templateError);
      expect(await databaseConfigs.count(newConfig)).toBe(0);
      await expect(
        databaseConfigs.update(stateConfigFilter, {
          auth_providers: invalidProviders,
        }),
      ).rejects.toMatchObject(templateError);
    });
    const stateConfig = await databaseConfigs.findOne(stateConfigFilter);
    expect(stateConfig?.auth_providers).toEqual(
      config.databaseConfig.auth_providers,
    );
    const projectAdmin = await deployment.connectProjectAs("admin");
    const projectOwner = await deployment.connectProjectAs("owner");
    const projectReader = await deployment.connectProjectAs("reader");
    const connectionInvite = projectAdmin.methods?.inviteUser;
    const connectionOwnerInvite = projectOwner.methods?.inviteUser;
    if (!connectionInvite || !connectionOwnerInvite) {
      throw new Error("Connection invitation function missing");
    }
    expect(projectReader.methods?.inviteUser).toBeUndefined();
    expect(projectAdmin.methodSchema?.inviteUser?.function_options).toEqual(
      stateAdmin.methodSchema?.inviteUser?.function_options,
    );
    expect(projectAdmin.methodSchema?.inviteUser?.inputSchema).toMatchObject({
      userType: {
        enum: ["connection_reader", "connection_sql"],
        title: "User type",
      },
    });
    for (const userType of ["admin", "public", "default", "missing-type"]) {
      await expect(
        connectionInvite({ email: "forbidden@example.com", userType }),
      ).rejects.toBeTruthy();
    }
    await expect(
      connectionOwnerInvite({
        email: "sql@example.com",
        userType: "connection_sql",
      }),
    ).rejects.toBeTruthy();
    expect(emails).toHaveLength(0);
    await connectionOwnerInvite({
      email: "owner-invited@example.com",
      userType: "connection_reader",
    });
    expect(
      await stateAdmin.db.users!.findOne({
        email: "owner-invited@example.com",
      }),
    ).toMatchObject({ status: "pending" });

    const adminContext = await browser.newContext({
      storageState: deployment.storageStateAs("admin"),
    });
    const page = await adminContext.newPage();
    await page.goto(deployment.dashboardUrl);
    await openTable(page, "users", true);
    const tableHeader = page.locator(
      '[data-table-name="users"] > .silver-grid-item-header',
    );
    const inviteButton = tableHeader.getByRole("button", {
      name: "Invite user",
      exact: true,
    });
    const insertButton = tableHeader.getByTestId("dashboard.window.rowInsert");
    const searchButton = tableHeader.getByTestId(
      "dashboard.window.toggleFilterBar",
    );
    await expect(inviteButton).toBeVisible();
    await expect(insertButton).toHaveCount(0);
    await expect(searchButton).toBeVisible();
    const inviteBounds = await inviteButton.boundingBox();
    const searchBounds = await searchButton.boundingBox();
    if (!inviteBounds || !searchBounds)
      throw new Error("Table header buttons missing");
    expect(inviteBounds.x + inviteBounds.width).toBeLessThanOrEqual(
      searchBounds.x,
    );
    expect(
      Math.abs(
        inviteBounds.y +
          inviteBounds.height / 2 -
          (searchBounds.y + searchBounds.height / 2),
      ),
    ).toBeLessThanOrEqual(1);
    await inviteButton.click();
    const form = page.getByTestId("ActionPopup");
    const recipient = "connection-invited@example.com";
    await form.getByLabel("email", { exact: true }).fill(recipient);
    await form.getByLabel("User type", { exact: true }).click();
    await page
      .getByRole("option", { name: "connection_reader", exact: true })
      .click();
    await form
      .getByRole("button", { name: "Send invitation", exact: true })
      .click();
    await expect(form.getByRole("status")).toHaveText(
      `Invitation sent to ${recipient}. They can sign in after confirming their email.`,
    );
    expect(
      await stateAdmin.db.users!.findOne({ email: recipient }),
    ).toMatchObject({
      type: "connection_reader",
      status: "pending",
      registration: { type: "invite", confirmed_on: null },
    });
    await expect
      .poll(() => projectAdmin.db.users!.findOne!({ username: recipient }))
      .toMatchObject({ status: "pending" });
    const invitationUrl = new URL(getLatestEmailUrl(emails, recipient));
    expect(invitationUrl.origin).toBe(
      config.databaseConfig.auth_providers.website_url,
    );
    const localInvitationUrl = new URL(
      invitationUrl.pathname + invitationUrl.search,
      deployment.endpoint,
    );
    expect(
      (
        await request.get(localInvitationUrl.href, { maxRedirects: 0 })
      ).status(),
    ).toBe(302);
    await expect
      .poll(() => projectAdmin.db.users!.findOne!({ username: recipient }))
      .toMatchObject({ status: "active" });
    await adminContext.close();

    const { syncSchema } = deployment;
    await test.step("schema sync rejects configured and published inviteUser collisions", async () => {
      const collisionError = {
        message: 'Function "inviteUser" conflicts with built-in invitations',
      };
      appendFileSync(
        join(configPath, "index.js"),
        `
module.exports.functions = {
  customInvites: {
    userFilter: { type: "admin" },
    functions: { inviteUser: { run: async () => "Custom invitation" } },
  },
};`,
      );
      await expect(syncSchema()).rejects.toMatchObject(collisionError);
      writeFileSync(
        join(configPath, "index.js"),
        `module.exports = ${JSON.stringify(config)};`,
      );
      const { connection } = await syncSchema();
      const publishedInvite = await stateAdmin.db.published_methods!.insert(
        {
          connection_id: connection.id,
          name: "inviteUser",
          run: 'exports.run = async () => "Custom invitation";',
        },
        { returning: "*" },
      );
      await expect(syncSchema()).rejects.toMatchObject(collisionError);
      await stateAdmin.db.published_methods!.delete({ id: publishedInvite.id });
      const { project } = await syncSchema();
      expect(project.methods?.inviteUser).toBeDefined();
    });
  } finally {
    await deployment?.dispose();
    await smtp.close();
  }
});

test("user invitations confirm email, enforce roles independently of connection access, and support later sign-ins", async ({
  browser,
  request,
}) => {
  const emails: { recipient: string; message: string }[] = [];
  const smtp = await startMockSMTPServer({
    port: 0,
    disabledCommands: ["AUTH", "STARTTLS"],
    onEmail: (email, callback) => {
      if (email.recipient === "delivery-failure@example.com") {
        callback(new Error("Simulated delivery failure"));
        return;
      }
      emails.push(email);
      callback();
    },
  });
  let deployment: Awaited<ReturnType<typeof createTestDeployment>> | undefined;
  try {
    const readerType = "invite_reader" as DBSSchema["user_types"]["id"];
    const sqlType = "invite_sql" as DBSSchema["user_types"]["id"];
    const noAccessType = "invite_no_access" as DBSSchema["user_types"]["id"];
    const config = {
      id: "user-invites-e2e",
      userTypes: {
        [readerType]: { description: "Read records" },
        [sqlType]: { description: "Run SQL" },
      },
      tableConfig: {
        records: { columns: { id: "serial PRIMARY KEY", value: "text" } },
      },
      accessControl: [
        {
          userTypes: [readerType],
          dbsPermissions: { createWorkspaces: true },
          dbPermissions: {
            type: "All views/tables",
            allowAllTables: ["select"],
          },
        },
        {
          userTypes: [sqlType],
          dbPermissions: { type: "Run SQL", allowSQL: true },
        },
      ],
    } satisfies SchemaConfig;
    const configPath = createConfigTestProject(config);
    /* Mock only the external OAuth exchange; exercise the app's real callback. */
    appendFileSync(
      join(configPath, "index.js"),
      `
      require("oauth").OAuth2.prototype.getOAuthAccessToken = (code, params, done) =>
        done(null, code, "test-refresh-token", {});
      require("passport-github2").Strategy.prototype.userProfile = (accessToken, done) =>
        done(null, { id: accessToken, displayName: "OAuth test user", emails: [] });
    `,
    );
    deployment = await createTestDeployment({
      projectRole: "owner",
      separateProjectCluster: true,
      configPath,
      configId: config.id,
      users: [
        { key: "admin", type: "admin" },
        { key: "owner", type: "connection_admin" },
        { key: "reader", type: readerType },
      ],
      logPath: test.info().outputPath("user-invites-server.log"),
    });
    const admin = await deployment.connectStateAs("admin");
    await admin.db.user_types!.insert({
      id: noAccessType,
      description: "No access rules",
    });
    const owner = await deployment.connectStateAs("owner");
    const reader = await deployment.connectStateAs("reader");
    const [connection] = await owner.db.connections!.find();
    const stateConnection = await admin.db.connections!.findOne({
      is_state_db: true,
    });
    if (!connection || !stateConnection) {
      throw new Error("Missing test connections");
    }
    const stateConfig = await admin.db.database_configs!.findOne({
      $existsJoined: { connections: { id: stateConnection.id } },
    });
    if (!stateConfig) throw new Error("State configuration missing");
    const inviteUser = admin.methods?.inviteUser;
    const inviteAsOwner = owner.methods?.inviteUser;
    if (!inviteUser || !inviteAsOwner) {
      throw new Error("Invitation function missing");
    }
    expect(admin.methodSchema?.inviteUser?.function_options).toMatchObject({
      title: "Invite user",
      showInTableHeader: ["users"],
      action: {
        defaultValue: {
          text: "Send invitation",
          icon: "AccountPlusOutline",
          color: "green",
        },
      },
      output: "markdownContent",
    });
    expect(
      owner.tableSchema?.find((table) => table.name === "users")?.columnConfigs,
    ).not.toHaveProperty("last_logged_in");
    expect(
      admin.tableSchema?.find((table) => table.name === "user_types"),
    ).toMatchObject({
      card: {
        headerColumn: "id",
        subHeaderColumn: "description",
        summaryFields: [],
      },
      referenceDisplay: { columns: [{ name: "id" }] },
      sort: [{ key: "id", asc: true }],
      columnConfigs: {
        id: { label: "Role", idx: 0 },
        description: { label: "Description", idx: 1 },
      },
    });
    const { endpoint, dashboardUrl } = deployment;
    const invite = (email: string) =>
      inviteUser({ email, userType: readerType });
    const getUser = (email: string) => admin.db.users!.findOne({ email });
    const setAllowInvites = (allowInvites: boolean) =>
      admin.sql!(
        "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{email,allowInvites}', $1::jsonb) WHERE id = $2",
        [JSON.stringify(allowInvites), stateConfig.id],
      );
    const getEmailUrl = (email: string) => getLatestEmailUrl(emails, email);
    const rejectLink = async (url: string) => {
      await admin.sql!("DELETE FROM login_attempts");
      const response = await request.get(url, { maxRedirects: 0 });
      expect(response.status()).toBeGreaterThanOrEqual(400);
      expect(response.headers()["set-cookie"]).toBeUndefined();
    };
    await admin.sql!(
      "UPDATE database_configs SET auth_providers = $1 WHERE id = $2",
      [
        JSON.stringify({
          website_url: endpoint,
          signupMode: "invitationOnly",
          email: {
            enabled: true,
            emailLoginType: "withMagicLink",
            smtp: {
              type: "smtp",
              host: "127.0.0.1",
              port: smtp.port,
              user: "",
              pass: "",
            },
            emailTemplate: DEFAULT_EMAIL_VERIFICATION_TEMPLATE,
          },
        }),
        stateConfig.id,
      ],
    );

    await test.step("invitations default to disabled and can be enabled independently of public signup", async () => {
      await expect(
        invite("disabled-invites@example.com"),
      ).rejects.toMatchObject({
        message: "Invitations are disabled",
      });
      expect(await getUser("disabled-invites@example.com")).toBeFalsy();
      expect(emails).toHaveLength(0);

      const adminContext = await browser.newContext({
        storageState: deployment!.storageStateAs("admin"),
      });
      const page = await adminContext.newPage();
      const emailSettings = page.getByTestId("EmailAuthSetup");
      const openEmailSettings = async () => {
        await page.goto(`${endpoint}/server-settings`);
        await page.locator('[data-key="auth"]').click();
        await emailSettings
          .getByRole("button", { name: "Email authentication", exact: true })
          .click();
      };
      await openEmailSettings();
      const allowInvitesToggle = page.getByTestId(
        "EmailAuthSetup.allowInvites",
      );
      await expect(allowInvitesToggle).toHaveAttribute("aria-checked", "false");
      await allowInvitesToggle.click();
      for (const emailLoginType of ["withPassword", "withMagicLink"]) {
        await page.getByTestId("EmailAuthSetup.SignupType").click();
        await page.locator(`[data-key="${emailLoginType}"]`).click();
        await expect(allowInvitesToggle).toHaveAttribute(
          "aria-checked",
          "true",
        );
        await emailSettings
          .getByRole("button", { name: "Save", exact: true })
          .click();
        await expect
          .poll(
            async () =>
              (await admin.db.database_configs!.findOne({ id: stateConfig.id }))
                ?.auth_providers?.email,
          )
          .toMatchObject({ enabled: true, allowInvites: true, emailLoginType });
        await openEmailSettings();
        await expect(allowInvitesToggle).toHaveAttribute(
          "aria-checked",
          "true",
        );
        await expect(
          page.getByTestId("EmailSMTPAndTemplateSetup"),
        ).toContainText("Configured");
      }
      await adminContext.close();
    });

    await test.step("signup policy blocks new OAuth accounts while existing accounts retain normal login", async () => {
      await admin.sql!(
        "UPDATE database_configs SET auth_providers = auth_providers || $1::jsonb WHERE id = $2",
        [
          JSON.stringify({
            signupMode: "public",
            github: {
              enabled: true,
              clientID: "test-client",
              clientSecret: "test-secret",
            },
          }),
          stateConfig.id,
        ],
      );
      const oauthLogin = (code: string) =>
        request.get(`${endpoint}/auth/oauth/github/callback?code=${code}`, {
          maxRedirects: 0,
        });
      await expect
        .poll(async () => {
          await oauthLogin("existing-oauth-user");
          return admin.db.users!.findOne({
            username: "github-existing-oauth-user",
          });
        })
        .toMatchObject({ status: "active" });
      const oauthUser = await admin.db.users!.findOne({
        username: "github-existing-oauth-user",
      });
      if (!oauthUser) throw new Error("OAuth user missing");
      await admin.sql!(
        "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{signupMode}', '\"invitationOnly\"'::jsonb) WHERE id = $1",
        [stateConfig.id],
      );
      const adminContext = await browser.newContext({
        storageState: deployment!.storageStateAs("admin"),
      });
      const page = await adminContext.newPage();
      await page.goto(`${endpoint}/server-settings`);
      await page.locator('[data-key="auth"]').click();
      await expect(
        page.getByTestId("AuthProviderSetup.signupMode"),
      ).toContainText("Invitation only");
      await adminContext.close();
      await admin.sql!("DELETE FROM login_attempts");
      const rejectedLogin = await oauthLogin("uninvited-oauth-user");
      expect(await rejectedLogin.json()).toMatchObject({
        success: false,
        code: "no-match",
      });
      expect(
        await admin.db.users!.findOne({
          username: "github-uninvited-oauth-user",
        }),
      ).toBeFalsy();
      expect((await oauthLogin("existing-oauth-user")).status()).toBe(302);
      await admin.db.users!.update(
        { id: oauthUser.id },
        { status: "disabled" },
      );
      expect(
        await (await oauthLogin("existing-oauth-user")).json(),
      ).toMatchObject({ code: "inactive-account" });
      await admin.sql!("DELETE FROM login_attempts");
    });

    await test.step("only authorized inviters can assign allowed user types", async () => {
      expect(reader.methods?.inviteUser).toBeUndefined();
      for (const userType of ["admin", "public", "missing-type"]) {
        await expect(
          inviteUser({
            email: "forbidden@example.com",
            userType,
          }),
        ).rejects.toBeTruthy();
      }
      await expect(
        inviteAsOwner({
          email: "sql@example.com",
          userType: sqlType,
        }),
      ).rejects.toBeTruthy();
      await expect(invite("invalid-email")).rejects.toBeTruthy();
      await expect(invite("delivery-failure@example.com")).rejects.toBeTruthy();
      expect(await getUser("delivery-failure@example.com")).toBeFalsy();
      await admin.db.users!.insert({
        username: "Existing",
        email: "Existing@Example.com",
        password: "test-password",
        type: readerType,
      });
      await expect(invite("existing@example.com")).rejects.toBeTruthy();
      expect(emails).toHaveLength(0);
    });

    const email = "invited@example.com";
    const noAccessEmail = "no-access@example.com";

    await test.step("the Users form sends a pending invite while public signup remains disabled", async () => {
      const adminContext = await browser.newContext({
        storageState: deployment!.storageStateAs("admin"),
      });
      const page = await adminContext.newPage();
      await page.goto(`${endpoint}/connections`);
      await page.getByRole("link", { name: "Users", exact: true }).click();
      const userDetails = page.locator(".DetailedCardPopup");
      for (const invitation of [
        { email, userType: readerType },
        { email: noAccessEmail, userType: noAccessType },
      ]) {
        const userList = page.getByTestId("SmartCardList");
        const userListHeader = userList.locator(".SmartCardListControls");
        await expect(
          userListHeader.getByRole("heading", { name: "Users", exact: true }),
        ).toBeVisible();
        await expect(
          userListHeader.getByRole("status", { name: "Record count" }),
        ).toHaveText((await admin.db.users!.count()).toLocaleString("en-US"));
        const inviteButton = userListHeader.getByRole("button", {
          name: "Invite user",
          exact: true,
        });
        await expect(inviteButton).toHaveText("Invite user");
        await expect(inviteButton).toHaveClass(/green/);
        await expect(inviteButton.locator("svg")).toBeVisible();
        await expect(
          userList.getByText("Last logged in").first(),
        ).toBeVisible();
        await inviteButton.click();
        const form = page.getByTestId("ActionPopup");
        await expect(form).toHaveAccessibleName("Invite user");
        const searchButton = userList.getByTestId(
          "SmartCardList.toggleFilterBar",
        );
        const searchBounds = await searchButton.boundingBox();
        const inviteBounds = await inviteButton.boundingBox();
        if (!searchBounds || !inviteBounds) {
          throw new Error("User list header buttons missing");
        }
        expect(inviteBounds.x + inviteBounds.width).toBeLessThanOrEqual(
          searchBounds.x,
        );
        await expect(form).toBeInViewport({ ratio: 1 });
        await expect(form).toHaveCSS(
          "top",
          `${Math.round(inviteBounds.y + inviteBounds.height)}px`,
        );
        const sendInvitation = form.getByRole("button", {
          name: "Send invitation",
          exact: true,
        });
        await sendInvitation.click();
        await expect(form.getByText("Required", { exact: true })).toHaveCount(
          2,
        );
        await expect(sendInvitation).toBeDisabled();
        await form
          .getByLabel("email", { exact: true })
          .fill(invitation.email.toUpperCase());
        await expect(page.getByText("Connection", { exact: true })).toHaveCount(
          0,
        );
        await form.getByLabel("User type", { exact: true }).click();
        const userTypeOptions = page.getByRole("option");
        await expect(userTypeOptions).not.toHaveCount(0);
        for (const forbiddenType of ["admin", "public"]) {
          await expect(
            page.getByRole("option", { name: forbiddenType, exact: true }),
          ).toHaveCount(0);
        }
        for (const allowedType of [
          "default",
          "connection_admin",
          noAccessType,
        ]) {
          await expect(
            page.getByRole("option", { name: allowedType, exact: true }),
          ).toBeVisible();
        }
        await page
          .getByRole("option", { name: invitation.userType, exact: true })
          .click();
        if (invitation.email === email) {
          await form.getByLabel("email", { exact: true }).fill("invalid-email");
          await sendInvitation.click();
          await expect(
            form.getByText("Enter a valid email address"),
          ).toBeVisible();
          await form
            .getByLabel("email", { exact: true })
            .fill(invitation.email.toUpperCase());
        }
        await sendInvitation.click();
        await expect(form.getByRole("status")).toHaveText(
          `Invitation sent to ${invitation.email}. They can sign in after confirming their email.`,
        );
        await expect(sendInvitation).toHaveCount(0);
        await expect(form.getByLabel("email", { exact: true })).toHaveCount(0);
        await form
          .getByTestId("Popup.footer")
          .getByRole("button", { name: "Close", exact: true })
          .click();
        const userCard = userList.locator(".SmartCard").filter({
          has: page.getByRole("button", {
            name: invitation.email,
            exact: true,
          }),
        });
        await expect(userCard).toBeVisible();
        await expect(userCard).toHaveCSS("border-radius", "0px");
        await expect(userCard).toHaveCSS("box-shadow", "none");
        await expect(userCard.locator("time")).toHaveCount(1);
        await expect(
          userCard
            .locator(".SmartCardHeader")
            .getByText("pending", { exact: true }),
        ).toBeVisible();
        await expect(userCard.getByText(/^status$/i)).toHaveCount(0);
        /* User details reveal level 2 fields before expanding level 3 fields. */
        await expect(userCard.getByText("Id", { exact: true })).toHaveCount(0);
        await userCard
          .getByRole("button", { name: invitation.email, exact: true })
          .click();
        await expect(userDetails.locator("label")).toContainText([
          "Id",
          "Two-factor authentication",
        ]);
        await expect(userDetails).toBeInViewport({ ratio: 1 });
        await expect
          .poll(() =>
            userDetails
              .locator(".SmartCardContent")
              .evaluate(
                (element) => element.scrollHeight - element.clientHeight,
              ),
          )
          .toBeLessThanOrEqual(1);
        const additionalFields = userDetails
          .locator("label")
          .filter({ hasText: /^(Last Updated|Options)$/ });
        await expect(additionalFields).toHaveCount(0);
        const moreDetails = userDetails.getByRole("button", {
          name: "More details",
        });
        await moreDetails.click();
        await expect(additionalFields).toHaveText(["Last Updated", "Options"]);
        await moreDetails.click();
        await expect(additionalFields).toHaveCount(0);
        const detailsWidth = await userDetails.evaluate(
          (element) => element.getBoundingClientRect().width,
        );
        await userDetails.getByTestId("Popup.close").click();
        await test.step("detailed cards keep their width and stay near the trigger", async () => {
          /* Keep the relocated trigger outside the list's scroll mask. */
          const maskOverride = await page.addStyleTag({
            content: ".SmartCardList { mask: none !important; }",
          });
          const detailsButton = userCard.getByRole("button", {
            name: invitation.email,
            exact: true,
          });
          const previousButtonStyle = await detailsButton.getAttribute("style");
          await detailsButton.evaluate((button) => {
            button.style.position = "fixed";
            button.style.right = "0";
            button.style.top = "80px";
            button.style.zIndex = "4";
          });
          await detailsButton.click();
          await expect(userDetails).toBeInViewport({ ratio: 1 });
          await expect
            .poll(() =>
              userDetails.evaluate(
                (element) => element.getBoundingClientRect().width,
              ),
            )
            .toBeCloseTo(detailsWidth, 0);
          await expect(detailsButton).toHaveCSS("anchor-name", "none");
          await userDetails.getByTestId("Popup.close").click();
          /* Leave too little room on either side of the trigger for the card. */
          const viewport = page.viewportSize()!;
          await page.setViewportSize({
            ...viewport,
            width: Math.ceil(detailsWidth),
          });
          await detailsButton.evaluate((button) => {
            button.style.right = "auto";
            button.style.left = "calc(50vw - 40px)";
            button.style.top = "50vh";
            button.style.width = "80px";
          });
          await detailsButton.click();
          await expect(userDetails).toBeInViewport({ ratio: 1 });
          const triggerCenter = await detailsButton.evaluate((button) => {
            const { x, width } = button.getBoundingClientRect();
            return x + width / 2;
          });
          await expect
            .poll(() =>
              userDetails.evaluate((element) => {
                const { x, width } = element.getBoundingClientRect();
                return x + width / 2;
              }),
            )
            .toBeCloseTo(triggerCenter, 0);
          await userDetails.getByTestId("Popup.close").click();
          await page.setViewportSize(viewport);
          await detailsButton.evaluate((button, previousStyle) => {
            if (previousStyle === null) {
              button.removeAttribute("style");
            } else {
              button.setAttribute("style", previousStyle);
            }
          }, previousButtonStyle);
          await maskOverride.evaluate((style) => {
            style.parentNode?.removeChild(style);
          });
        });
        const userTypeButton = userCard.getByRole("button", {
          name: invitation.userType,
          exact: true,
        });
        await expect(userTypeButton).toBeVisible();
        await expect(userTypeButton).toHaveCSS(
          "background-color",
          "rgb(229, 237, 255)",
        );
        await userTypeButton.click();
        const userTypeDetails = page.locator(".DetailedCardPopup");
        await expect(userTypeDetails.locator(".SmartCardHeader")).toContainText(
          invitation.userType === readerType ?
            "Read records"
          : "No access rules",
        );
        await expect(userTypeDetails.locator("label")).toHaveCount(0);
        expect((await userTypeDetails.boundingBox())!.width).toBeLessThan(700);
        await userTypeDetails.getByTestId("Popup.close").click();
        const registrationButton = userCard.getByTitle(
          "View Registration JSON",
        );
        await expect(registrationButton).toHaveText("invite");
        await registrationButton.click();
        const registrationPopup = page.getByRole("dialog", {
          name: "Registration",
          exact: true,
        });
        await expect(
          registrationPopup.getByTestId("MonacoEditor"),
        ).toContainText('"confirmed_on": null');
        const jsonLines = registrationPopup.locator(".view-lines");
        const jsonText = await jsonLines.innerText();
        const editor = registrationPopup.getByRole("textbox", {
          name: "Editor content",
        });
        await editor.press("Control+Home");
        await editor.press("Delete");
        await expect(jsonLines).toHaveText(jsonText, { useInnerText: true });
        await registrationPopup.getByTestId("Popup.close").click();
        await userCard.screenshot({
          path: test.info().outputPath(`user-card-${invitation.userType}.png`),
        });
      }
      /* Browser Back dismisses the open user card when leaving Users. */
      await page.getByRole("button", { name: email, exact: true }).click();
      await expect(userDetails).toBeVisible();
      await page.goBack();
      await expect(page.getByTestId("Connections")).toBeVisible();
      await expect(userDetails).toHaveCount(0);
      await adminContext.close();
      const user = await getUser(email);
      expect(user).toMatchObject({
        status: "pending",
        type: readerType,
        registration: {
          type: "invite",
          confirmed_on: null,
        },
      });
      expect(await admin.db.sessions!.count({ user_id: user!.id })).toBe(0);
      const token = new URL(getEmailUrl(email)).searchParams.get("code");
      if (!token) throw new Error("Invitation code missing");
      expect(user?.registration).toHaveProperty(
        "code_hash",
        createHash("sha256").update(token).digest("hex"),
      );
      const wrongLink = new URL(getEmailUrl(email));
      wrongLink.searchParams.set("code", "invalid-token");
      await rejectLink(wrongLink.href);
      expect((await getUser(email))?.status).toBe("pending");
    });

    await test.step("disabling invitations blocks new invites and pending resends without changing the pending account", async () => {
      await setAllowInvites(false);
      await expect
        .poll(async () => {
          const response = await request.post(`${endpoint}/auth/login`, {
            data: { username: email },
          });
          return response.json();
        })
        .toMatchObject({ success: false, code: "server-error" });

      const pendingUser = await getUser(email);
      const emailCount = emails.length;
      for (const recipient of [email, "disabled-invites@example.com"]) {
        await expect(invite(recipient)).rejects.toMatchObject({
          message: "Invitations are disabled",
        });
      }
      const response = await request.post(`${endpoint}/auth/login`, {
        data: { username: email },
      });
      expect(await response.json()).toMatchObject({ success: false });
      expect(emails).toHaveLength(emailCount);
      expect(await getUser(email)).toEqual(pendingUser);
      expect(await getUser("disabled-invites@example.com")).toBeFalsy();
      await setAllowInvites(true);
      await admin.sql!("DELETE FROM login_attempts");
    });

    await test.step("disabled email authentication blocks new invitations and resends for both login methods", async () => {
      const previousEmailConfig = (
        await admin.db.database_configs!.findOne({ id: stateConfig.id })
      )?.auth_providers?.email;
      if (!previousEmailConfig) throw new Error("Email configuration missing");
      const pendingUser = await getUser(email);
      const emailCount = emails.length;
      for (const emailLoginType of ["withPassword", "withMagicLink"]) {
        await admin.sql!(
          "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{email}', $1::jsonb) WHERE id = $2",
          [
            JSON.stringify({
              ...previousEmailConfig,
              enabled: false,
              emailLoginType,
            }),
            stateConfig.id,
          ],
        );
        for (const recipient of [email, "disabled-email@example.com"]) {
          await expect(invite(recipient)).rejects.toMatchObject({
            message: "Invitations are disabled",
          });
        }
      }
      expect(emails).toHaveLength(emailCount);
      expect(await getUser(email)).toEqual(pendingUser);
      expect(await getUser("disabled-email@example.com")).toBeFalsy();
      await admin.sql!(
        "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{email}', $1::jsonb) WHERE id = $2",
        [JSON.stringify(previousEmailConfig), stateConfig.id],
      );
    });

    await test.step("pending users require an email and unconfirmed email registration", async () => {
      const pendingUser = await getUser(email);
      if (pendingUser?.registration?.type !== "invite") {
        throw new Error("Pending invitation missing");
      }
      for (const invalidState of [
        { email: null, registration: pendingUser.registration },
        { email, registration: null },
        {
          email,
          registration: {
            type: "OAuth",
            provider: "google",
            user_id: "pending-oauth",
            profile: {},
          },
        },
        {
          email,
          registration: {
            ...pendingUser.registration,
            confirmed_on: new Date().toISOString(),
          },
        },
      ]) {
        await expect(
          admin.sql!(
            "UPDATE users SET email = $1, registration = $2 WHERE id = $3",
            [
              invalidState.email,
              invalidState.registration ?
                JSON.stringify(invalidState.registration)
              : null,
              pendingUser.id,
            ],
          ),
        ).rejects.toMatchObject({
          code: "23514",
          constraint: "users_pending_registration_check",
        });
      }
      expect(await getUser(email)).toEqual(pendingUser);
    });

    await test.step("database writes reject restricted invitation types before insertion or confirmation", async () => {
      const pendingUser = await getUser(email);
      if (pendingUser?.registration?.type !== "invite") {
        throw new Error("Pending invitation missing");
      }
      for (const userType of ["admin", "public"]) {
        for (const confirmedOn of [null, new Date().toISOString()]) {
          const status = confirmedOn ? "active" : "pending";
          const registration = JSON.stringify({
            ...pendingUser.registration,
            confirmed_on: confirmedOn,
          });
          await expect(
            admin.sql!(
              "INSERT INTO users (username, email, password, type, status, registration) VALUES ($1, $1, '', $2, $3, $4)",
              [`sql-${userType}@example.com`, userType, status, registration],
            ),
          ).rejects.toMatchObject({
            message: "This user type cannot be invited",
          });
          await expect(
            admin.sql!(
              "UPDATE users SET type = $1, status = $2, registration = $3 WHERE id = $4",
              [userType, status, registration, pendingUser.id],
            ),
          ).rejects.toMatchObject({
            message: "This user type cannot be invited",
          });
        }
      }
      expect(await getUser(email)).toEqual(pendingUser);
    });

    await test.step("types without access rules can confirm invitations and sign in without gaining connection access", async () => {
      for (const userType of [noAccessType, "default", "connection_admin"]) {
        const recipient =
          userType === noAccessType ? noAccessEmail : `${userType}@example.com`;
        if (userType !== noAccessType) {
          await inviteAsOwner({ email: recipient, userType });
        }
        const inviteUrl = getEmailUrl(recipient);
        expect(new URL(inviteUrl).searchParams.get("returnURL")).toBe(
          "/connections",
        );
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(inviteUrl);
        if (userType === "connection_admin") {
          await expect(page).toHaveURL(dashboardUrl);
        } else {
          await expect(page).toHaveURL(`${endpoint}/connections`);
          await expect(
            page.getByText("No connections available/permitted"),
          ).toBeVisible();
        }
        expect(await getUser(recipient)).toMatchObject({
          status: "active",
          type: userType,
        });
        await context.close();
        const response = await request.post(`${endpoint}/auth/login`, {
          data: { username: recipient },
        });
        expect(await response.json()).toMatchObject({
          code: "magic-link-sent",
        });
        const signInResponse = await request.get(getEmailUrl(recipient), {
          maxRedirects: 0,
        });
        expect(signInResponse.status()).toBe(302);
      }
    });

    await test.step("confirmed invitees can change roles but cannot become restricted pending invitations", async () => {
      const confirmedUser = await getUser(noAccessEmail);
      if (confirmedUser?.registration?.type !== "invite") {
        throw new Error("Confirmed invitation missing");
      }
      for (const userType of ["admin", "public"] as const) {
        await admin.db.users!.update(
          { id: confirmedUser.id },
          { type: userType },
        );
        expect((await getUser(noAccessEmail))?.type).toBe(userType);
        await expect(
          admin.sql!(
            "UPDATE users SET status = 'pending', registration = jsonb_set(registration, '{confirmed_on}', 'null'::jsonb) WHERE id = $1",
            [confirmedUser.id],
          ),
        ).rejects.toMatchObject({
          message: "This user type cannot be invited",
        });
      }
      await admin.db.users!.update(
        { id: confirmedUser.id },
        { type: noAccessType },
      );
    });

    await test.step("resend replaces the link and confirmation opens the user's available connection", async () => {
      const oldUrl = getEmailUrl(email);
      const existingUser = await getUser(email);
      expect(await invite(`  ${email.toUpperCase()}  `)).toEqual({
        markdownContent: `Invitation sent to ${email}. They can sign in after confirming their email.`,
      });
      expect((await getUser(email))?.id).toBe(existingUser!.id);
      await rejectLink(oldUrl);
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(getEmailUrl(email));
      await expect(page).toHaveURL(dashboardUrl);
      await expect(page.getByRole("option", { name: /Records/ })).toBeVisible();
      expect(await getUser(email)).toMatchObject({
        status: "active",
        registration: {
          confirmed_on: expect.any(String),
        },
      });
      await rejectLink(getEmailUrl(email));
      await expect(invite(email)).rejects.toBeTruthy();

      /* The invitee can clear an empty search and see their active session again. */
      await page.goto(`${endpoint}/account?section=security`);
      const sessions = page.getByTestId("SmartCardList");
      const sessionCount = sessions.getByRole("status", {
        name: "Record count",
      });
      await expect(sessionCount).toHaveText("1");
      await sessions.getByTestId("SmartCardList.toggleFilterBar").click();
      const search = sessions.locator(".SmartSearch input");
      await search.fill("nonexistent-browser");
      await search.press("Enter");
      await expect(sessionCount).toHaveText("0");
      await expect(sessions).toContainText("No matching records");
      await sessions.locator(".FilterWrapper_MinimisedRoot").click();
      await sessions.getByTestId("FilterWrapper.deleteFilter").click();
      await expect(sessionCount).toHaveText("1");

      /* Logout from the account menu must POST and end the session. */
      await page.goto(dashboardUrl);
      await page.locator(".TopControls").getByTitle(email).click();
      const logoutRequest = page.waitForRequest(
        (request) => new URL(request.url()).pathname === "/auth/logout",
      );
      await page.getByRole("option", { name: "Logout", exact: true }).click();
      expect((await logoutRequest).method()).toBe("POST");
      await expect(page).toHaveURL((url) => url.pathname === "/auth/login");
      await page.goto(dashboardUrl);
      await expect(page).toHaveURL((url) => url.pathname === "/auth/login");
      await context.close();
    });

    await test.step("confirmed invitees receive the configured sign-in template with invitations disabled and keep their invitation history", async () => {
      const authProviders = (
        await admin.db.database_configs!.findOne({ id: stateConfig.id })
      )?.auth_providers;
      if (!authProviders?.email) throw new Error("Email configuration missing");
      const signInTemplate = {
        from: authProviders.email.emailTemplate.from,
        subject: "Your Example App sign-in",
        body: '<p>Welcome back to Example App.</p><p><a href="{{url}}">Sign in securely</a></p>',
      };
      await admin.db.database_configs!.update(
        { id: stateConfig.id },
        {
          auth_providers: {
            ...authProviders,
            email: {
              ...authProviders.email,
              allowInvites: false,
              emailTemplate: signInTemplate,
            },
          },
        },
      );
      const confirmedUser = await getUser(email);
      if (!confirmedUser) throw new Error("Confirmed user missing");
      const invitationUrl = getEmailUrl(email);
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${endpoint}/auth/login`);
      await expect(page.getByTestId("Login.toggle")).toHaveCount(0);
      await expect(page.locator("#password")).toBeHidden();
      await page.locator("#username").fill(email.toUpperCase());
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page.getByTestId("AuthNotifPopup")).toContainText(
        "Magic link sent",
      );
      const signInEmail = emails
        .filter(({ recipient }) => recipient === email)
        .at(-1);
      expect(signInEmail?.message).toContain(
        `Subject: ${signInTemplate.subject}`,
      );
      expect(signInEmail?.message).toContain("Welcome back to Example App.");
      expect(signInEmail?.message).not.toContain("{{");
      const signInUrl = getEmailUrl(email);
      const magicLink = await admin.db.magic_links!.findOne({
        user_id: confirmedUser.id,
        magic_link_used: null,
      });
      if (!magicLink) throw new Error("Sign-in magic link missing");
      expect(new URL(signInUrl).pathname).toBe(
        `/auth/magic-link/${magicLink.id}`,
      );
      expect(new URL(signInUrl).searchParams.get("returnURL")).toBe(
        "/connections",
      );
      expect(Number(magicLink.expires)).toBeGreaterThan(Date.now());
      expect(Number(magicLink.expires)).toBeLessThanOrEqual(
        Date.now() + 15 * 60_000,
      );
      await page.goto(signInUrl);
      await expect(page).toHaveURL(dashboardUrl);
      await context.close();
      expect(
        (await admin.db.magic_links!.findOne({ id: magicLink.id }))
          ?.magic_link_used,
      ).toEqual(expect.any(String));
      expect((await getUser(email))?.registration).toEqual(
        confirmedUser.registration,
      );
      await rejectLink(signInUrl);
      await rejectLink(invitationUrl);
      const response = await request.post(`${endpoint}/auth/login`, {
        data: { username: "uninvited@example.com" },
      });
      expect(await response.json()).toMatchObject({
        success: false,
        code: "no-match",
      });
      expect(await getUser("uninvited@example.com")).toBeFalsy();
      await setAllowInvites(true);
    });

    await test.step("magic-link resends replace pending links and expiry and concurrent use are enforced", async () => {
      const user = await getUser(email);
      if (!user) throw new Error("Confirmed user missing");
      await request.post(`${endpoint}/auth/login`, {
        data: { username: email },
      });
      const oldUrl = getEmailUrl(email);
      await request.post(`${endpoint}/auth/login`, {
        data: { username: email },
      });
      const expiredUrl = getEmailUrl(email);
      expect(expiredUrl).not.toBe(oldUrl);
      await rejectLink(oldUrl);
      await admin.db.magic_links!.update(
        { user_id: user.id, magic_link_used: null },
        { expires: 0 },
      );
      await rejectLink(expiredUrl);
      await request.post(`${endpoint}/auth/login`, {
        data: { username: email },
      });
      const signInUrl = getEmailUrl(email);
      const sessionCount = await admin.db.sessions!.count({ user_id: user.id });
      const responses = await Promise.all(
        [1, 2].map(() => request.get(signInUrl, { maxRedirects: 0 })),
      );
      expect(
        responses.filter((response) => response.status() === 302),
      ).toHaveLength(1);
      expect(await admin.db.sessions!.count({ user_id: user.id })).toBe(
        sessionCount + 1,
      );
      expect((await getUser(email))?.registration).toEqual(user.registration);
    });

    await test.step("failed session creation rolls back invitation and magic-link consumption but preserves failed attempts", async () => {
      const recipient = "retry-session@example.com";
      await invite(recipient);
      await admin.sql!(
        `ALTER TABLE sessions ADD CONSTRAINT reject_test_session
         CHECK (user_agent <> 'reject-test-session') NOT VALID`,
      );
      try {
        for (const linkType of ["invite", "magic-link"]) {
          if (linkType === "magic-link") {
            await request.post(`${endpoint}/auth/login`, {
              data: { username: recipient },
            });
          }
          const user = await getUser(recipient);
          if (!user) throw new Error("Retry test user missing");
          const url = getEmailUrl(recipient);
          const sessionCount = await admin.db.sessions!.count({
            user_id: user.id,
          });
          await admin.sql!("DELETE FROM login_attempts");
          const failedResponse = await request.get(url, {
            maxRedirects: 0,
            headers: { "user-agent": "reject-test-session" },
          });
          expect(failedResponse.status()).toBeGreaterThanOrEqual(400);
          expect(failedResponse.headers()["set-cookie"]).toBeUndefined();
          expect(await getUser(recipient)).toMatchObject({
            status: user.status,
            registration: user.registration,
          });
          expect(await admin.db.sessions!.count({ user_id: user.id })).toBe(
            sessionCount,
          );
          expect(await admin.db.login_attempts!.count({ failed: true })).toBe(
            1,
          );
          if (linkType === "magic-link") {
            expect(
              await admin.db.magic_links!.findOne({ user_id: user.id }),
            ).toMatchObject({
              magic_link_used: null,
            });
          }

          const acceptedAt = Date.now();
          const retryResponse = await request.get(url, { maxRedirects: 0 });
          expect(retryResponse.status()).toBe(302);
          expect(await admin.db.sessions!.count({ user_id: user.id })).toBe(
            sessionCount + 1,
          );
          expect(await admin.db.login_attempts!.count({ failed: true })).toBe(
            linkType === "invite" ? 0 : 1,
          );
          expect(await admin.db.login_attempts!.count({ failed: false })).toBe(
            1,
          );
          if (linkType === "invite") {
            const session = await admin.db.sessions!.findOne({
              user_id: user.id,
            });
            const sessionMaxAge =
              stateConfig.session_max_age_days * 24 * 60 * 60_000;
            expect(Number(session?.expires)).toBeGreaterThanOrEqual(
              acceptedAt + sessionMaxAge,
            );
            expect(Number(session?.expires)).toBeLessThanOrEqual(
              Date.now() + sessionMaxAge,
            );
          }
        }
      } finally {
        await admin.sql!(
          "ALTER TABLE sessions DROP CONSTRAINT reject_test_session",
        );
      }
    });

    await test.step("password invitations remain pending until password setup and then use normal login", async () => {
      const previousEmailConfig = (
        await admin.db.database_configs!.findOne({ id: stateConfig.id })
      )?.auth_providers?.email;
      if (!previousEmailConfig) throw new Error("Email configuration missing");
      await admin.sql!(
        "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{email}', auth_providers->'email' || $1::jsonb) WHERE id = $2",
        [
          JSON.stringify({
            emailLoginType: "withPassword",
            emailTemplate: DEFAULT_EMAIL_VERIFICATION_TEMPLATE,
            minPasswordLength: 12,
          }),
          stateConfig.id,
        ],
      );
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${endpoint}/auth/login`);
      await expect(page.locator("#password")).toBeVisible();
      await expect(page.getByTestId("Login.toggle")).toHaveCount(0);
      await page.goto(`${endpoint}/auth/register`);
      await expect(
        page.getByText("An invitation is required to register"),
      ).toBeVisible();
      const recipient = "password-invite@example.com";
      const password = "invited-user-password";
      for (const invitationToken of [undefined, "invalid-token"]) {
        const uninvitedEmail = "uninvited-password@example.com";
        const response = await request.post(`${endpoint}/auth/register`, {
          data: { username: uninvitedEmail, password, invitationToken },
        });
        expect(response.status()).toBe(400);
        expect(await getUser(uninvitedEmail)).toBeFalsy();
      }
      await invite(recipient);
      const invitationUrl = new URL(getEmailUrl(recipient));
      expect(invitationUrl.pathname).toBe("/auth/register");
      const pendingUser = await getUser(recipient);
      if (!pendingUser) throw new Error("Pending password invitation missing");
      const code = invitationUrl.searchParams.get("invitationToken");
      const accept = ({
        code,
        password,
      }: {
        code: string | null;
        password: string;
      }) =>
        request.post(`${endpoint}/auth/register`, {
          data: { username: recipient, invitationToken: code, password },
        });
      await page.goto(invitationUrl.href);
      await expect(
        page.getByRole("heading", { name: "Set your password" }),
      ).toBeVisible();
      await expect(page.locator("#username")).toHaveValue(recipient);
      expect(await getUser(recipient)).toEqual(pendingUser);
      expect(await admin.db.sessions!.count({ user_id: pendingUser.id })).toBe(
        0,
      );

      await admin.sql!("DELETE FROM login_attempts");
      const bypassResponse = await request.post(`${endpoint}/auth/magic-link`, {
        data: { email: recipient, code, returnToken: true },
      });
      expect(await bypassResponse.json()).toMatchObject({ success: false });
      for (const data of [
        { code: null, password },
        { code: "", password },
        { code, password: "" },
        { code, password: "too-short" },
        { code: "invalid-token", password },
        { code, password: "a".repeat(401) },
      ]) {
        const response = await accept(data);
        expect(response.status()).toBe(400);
        expect(await response.json()).toMatchObject({ success: false });
        expect(response.headers()["set-cookie"]).toBeUndefined();
      }
      expect(await getUser(recipient)).toEqual(pendingUser);
      await admin.sql!("DELETE FROM login_attempts");
      await invite(recipient);
      expect((await accept({ code, password })).status()).toBe(400);
      const replacementUrl = new URL(getEmailUrl(recipient));
      await setAllowInvites(false);
      await page.goto(replacementUrl.href);
      await page.locator("#password").fill(password);
      await page.locator("#new-password").fill("different-password");
      await page.getByRole("button", { name: "Activate account" }).click();
      await expect(page.getByText("Passwords do not match")).toBeVisible();
      expect((await getUser(recipient))?.status).toBe("pending");
      await page.locator("#new-password").fill(password);
      await page.getByRole("button", { name: "Activate account" }).click();
      await expect(
        page.getByTestId("AuthNotifPopup").getByTestId("Popup.content"),
      ).toHaveText("Your email has been confirmed. You can now sign in");
      await page.getByRole("button", { name: "OK", exact: true }).click();
      await expect(page).toHaveURL(`${endpoint}/auth/login`);
      expect(await getUser(recipient)).toMatchObject({
        status: "active",
        registration: { type: "invite", confirmed_on: expect.any(String) },
      });
      expect(
        await admin.sql!(
          "SELECT password FROM users WHERE id = $1",
          [pendingUser.id],
          { returnType: "value" },
        ),
      ).toBe(getPasswordHash(pendingUser, password));
      expect(await admin.db.sessions!.count({ user_id: pendingUser.id })).toBe(
        0,
      );
      expect(
        (
          await accept({
            code: replacementUrl.searchParams.get("invitationToken"),
            password,
          })
        ).status(),
      ).toBe(400);
      const emailCount = emails.length;
      await page.locator("#username").fill(recipient.toUpperCase());
      await page.locator("#password").fill(password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).not.toHaveURL(`${endpoint}/auth/login`);
      expect(emails).toHaveLength(emailCount);
      await context.close();
      await setAllowInvites(true);

      await test.step("password sign-in validates the password before two-factor authentication", async () => {
        const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
        const recoveryCode = "password-user-recovery";
        await admin.sql!('UPDATE users SET "2fa" = $1 WHERE id = $2', [
          JSON.stringify({
            secret,
            enabled: true,
            recoveryCode: getPasswordHash(pendingUser, recoveryCode),
          }),
          pendingUser.id,
        ]);
        await admin.sql!("DELETE FROM login_attempts");
        const login = (data: {
          password: string | undefined;
          totp_token?: string;
          totp_recovery_code?: string;
        }) =>
          request.post(`${endpoint}/auth/login`, {
            data: { username: recipient, ...data },
            maxRedirects: 0,
          });
        for (const { credentials, code } of [
          { credentials: { password: undefined }, code: "password-missing" },
          { credentials: { password: "wrong-password" }, code: "no-match" },
          { credentials: { password }, code: "totp-token-missing" },
          {
            credentials: { password, totp_token: "invalid" },
            code: "invalid-totp-code",
          },
        ]) {
          const response = await login(credentials);
          expect(await response.json()).toMatchObject({ success: false, code });
          expect(response.headers()["set-cookie"]).toBeUndefined();
        }
        for (const credentials of [
          { password, totp_token: await generate({ secret }) },
          { password, totp_recovery_code: recoveryCode },
        ]) {
          const response = await login(credentials);
          expect(response.status()).toBe(302);
          expect(response.headers()["set-cookie"]).toBeDefined();
        }
        expect(emails).toHaveLength(emailCount);
        await admin.sql!("DELETE FROM login_attempts");
      });

      for (const reason of ["expired", "disabled"]) {
        /* Exercise invitation validation without failures hitting the rate limit. */
        await admin.sql!("DELETE FROM login_attempts");
        const recipient = `password-${reason}@example.com`;
        await invite(recipient);
        const invitationUrl = new URL(getEmailUrl(recipient));
        if (reason === "expired") {
          await admin.sql!(
            "UPDATE users SET registration = jsonb_set(registration, '{expires}', to_jsonb('2000-01-01T00:00:00.000Z'::text)) WHERE email = $1",
            [recipient],
          );
        } else {
          await admin.db.users!.update(
            { email: recipient },
            { status: "disabled" },
          );
        }
        const pendingUser = await getUser(recipient);
        const response = await request.post(`${endpoint}/auth/register`, {
          data: {
            username: recipient,
            invitationToken: invitationUrl.searchParams.get("invitationToken"),
            password,
          },
        });
        expect(response.status()).toBe(400);
        expect(await response.json()).toMatchObject({
          success: false,
          code:
            reason === "expired" ?
              "expired-email-confirmation-code"
            : "inactive-account",
        });
        expect(await getUser(recipient)).toEqual(pendingUser);
      }

      const concurrentRecipient = "concurrent-password@example.com";
      await invite(concurrentRecipient);
      const concurrentUrl = new URL(getEmailUrl(concurrentRecipient));
      await admin.sql!("DELETE FROM login_attempts");
      const responses = await Promise.all(
        [1, 2].map(() =>
          request.post(`${endpoint}/auth/register`, {
            data: {
              username: concurrentRecipient,
              invitationToken:
                concurrentUrl.searchParams.get("invitationToken"),
              password,
            },
          }),
        ),
      );
      expect(
        responses.filter((response) => response.status() === 200),
      ).toHaveLength(1);
      expect(
        responses.filter((response) => response.status() === 400),
      ).toHaveLength(1);
      expect((await getUser(concurrentRecipient))?.status).toBe("active");

      await test.step("public signup shares the registration page and still requires email confirmation", async () => {
        await admin.sql!(
          "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{signupMode}', '\"public\"'::jsonb) WHERE id = $1",
          [stateConfig.id],
        );
        const publicContext = await browser.newContext();
        const publicPage = await publicContext.newPage();
        const publicEmail = "public-registration@example.com";
        await publicPage.goto(`${endpoint}/auth/login`);
        await publicPage.getByTestId("Login.toggle").click();
        await expect(publicPage).toHaveURL(`${endpoint}/auth/register`);
        await expect(publicPage.locator("#new-password")).toBeVisible();
        await publicPage.locator("#username").fill(publicEmail);
        await publicPage.locator("#password").fill(password);
        await publicPage.locator("#new-password").fill(password);
        await publicPage
          .getByRole("button", { name: "Sign up", exact: true })
          .click();
        await expect(
          publicPage.locator("#email-verification-code"),
        ).toBeVisible();
        expect((await getUser(publicEmail))?.status).toBe("pending");
        await publicPage
          .getByRole("button", { name: "OK", exact: true })
          .click();
        const confirmationCode = new URL(
          getEmailUrl(publicEmail),
        ).searchParams.get("code");
        if (!confirmationCode) throw new Error("Confirmation code missing");
        await publicPage
          .locator("#email-verification-code")
          .fill(confirmationCode);
        await publicPage
          .getByRole("button", { name: "Confirm email", exact: true })
          .click();
        await expect(
          publicPage.getByTestId("AuthNotifPopup").getByTestId("Popup.content"),
        ).toHaveText("Your email has been confirmed. You can now sign in");
        await publicPage
          .getByRole("button", { name: "OK", exact: true })
          .click();
        await expect(publicPage).toHaveURL(`${endpoint}/auth/login`);
        expect((await getUser(publicEmail))?.status).toBe("active");
        await publicContext.close();
        await admin.sql!(
          "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{signupMode}', '\"invitationOnly\"'::jsonb) WHERE id = $1",
          [stateConfig.id],
        );
      });
      await admin.sql!(
        "UPDATE database_configs SET auth_providers = jsonb_set(auth_providers, '{email}', $1::jsonb) WHERE id = $2",
        [JSON.stringify(previousEmailConfig), stateConfig.id],
      );
      await admin.sql!("DELETE FROM login_attempts");
      await expect
        .poll(async () => {
          const response = await request.post(`${endpoint}/auth/login`, {
            data: { username: email },
          });
          return response.json();
        })
        .toMatchObject({ code: "magic-link-sent" });
    });

    await test.step("enabling two-factor authentication revokes previously issued email links", async () => {
      await request.post(`${endpoint}/auth/login`, {
        data: { username: email },
      });
      const signInUrl = new URL(getEmailUrl(email));
      const response = await request.post(`${endpoint}/auth/magic-link`, {
        data: {
          id: signInUrl.pathname.split("/").at(-1),
          returnToken: true,
        },
      });
      const signInResult = await response.json();
      expect(signInResult).toMatchObject({
        success: true,
        token: expect.any(String),
      });
      const { token } = signInResult as { token: string };
      await request.post(`${endpoint}/auth/login`, {
        data: { username: email },
      });
      const pendingUrl = getEmailUrl(email);
      const invitedClient = await prostgles<
        DBGeneratedSchema,
        Partial<GeneratedFunctionSchema>
      >({
        endpoint,
        token,
        socketOptions: {
          path: "/ws-api-dbs",
          transports: ["websocket"],
          reconnection: false,
        },
      });
      try {
        const setup = await invitedClient.methods?.create2FA?.();
        if (!setup || !invitedClient.methods?.enable2FA)
          throw new Error("Two-factor setup missing");
        /* Enabling 2FA closes existing web sessions, including this socket. */
        await invitedClient.methods
          .enable2FA({ token: await generate({ secret: setup.secret }) })
          .catch((error: unknown) => {
            expect(error).toMatchObject({
              message: "Socket disconnected before receiving a response",
            });
          });
        expect(
          await admin.sql!(
            `SELECT ("2fa"->>'enabled')::boolean FROM users WHERE email = $1`,
            [email],
            { returnType: "value" },
          ),
        ).toBe(true);
        await rejectLink(pendingUrl);
      } finally {
        invitedClient.socket.disconnect();
      }
    });

    await test.step("email-link sign-in respects two-factor authentication and disabled accounts", async () => {
      const user = await getUser(email);
      if (!user) throw new Error("Invited user missing");
      const secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
      const recoveryCode = "invited-user-recovery";
      await admin.sql!('UPDATE users SET "2fa" = $1 WHERE id = $2', [
        JSON.stringify({
          secret,
          enabled: true,
          recoveryCode: getPasswordHash(user, recoveryCode),
        }),
        user.id,
      ]);
      await admin.sql!("DELETE FROM login_attempts");
      const emailCount = emails.length;
      const login = async (data: {
        totp_token?: string;
        totp_recovery_code?: string;
      }) => {
        const response = await request.post(`${endpoint}/auth/login`, {
          data: { username: email, ...data },
        });
        return response.json();
      };
      expect(await login({})).toMatchObject({ code: "totp-token-missing" });
      expect(await login({ totp_token: "invalid" })).toMatchObject({
        code: "invalid-totp-code",
      });
      expect(emails).toHaveLength(emailCount);
      expect(
        await login({ totp_token: await generate({ secret }) }),
      ).toMatchObject({ code: "magic-link-sent" });
      expect(
        (await request.get(getEmailUrl(email), { maxRedirects: 0 })).status(),
      ).toBe(302);
      expect(await login({ totp_recovery_code: recoveryCode })).toMatchObject({
        code: "magic-link-sent",
      });
      const pendingLoginUrl = getEmailUrl(email);
      await admin.db.users!.update({ id: user.id }, { status: "disabled" });
      await rejectLink(pendingLoginUrl);
      expect(await login({ totp_recovery_code: recoveryCode })).toMatchObject({
        code: "inactive-account",
      });
      const context = await browser.newContext();
      const page = await context.newPage();
      await page.goto(`${endpoint}/auth/login`);
      await page.locator("#username").fill("Existing");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await page.locator("#password").fill("test-password");
      await page.getByRole("button", { name: "Continue", exact: true }).click();
      await expect(page).not.toHaveURL(`${endpoint}/auth/login`);
      await context.close();
    });

    await test.step("expired and disabled invitations cannot be accepted", async () => {
      for (const reason of ["expired", "disabled"]) {
        const recipient = `${reason}@example.com`;
        await invite(recipient);
        if (reason === "expired") {
          await admin.sql!(
            "UPDATE users SET registration = jsonb_set(registration, '{expires}', to_jsonb('2000-01-01T00:00:00.000Z'::text)) WHERE email = $1",
            [recipient],
          );
        } else {
          await admin.db.users!.update(
            { email: recipient },
            { status: "disabled" },
          );
        }
        await rejectLink(getEmailUrl(recipient));
        const user = await getUser(recipient);
        expect(await admin.db.sessions!.count({ user_id: user!.id })).toBe(0);
      }
    });

    await test.step("permission removal allows confirmation and concurrent acceptance creates one session", async () => {
      const recipient = "concurrent@example.com";
      await inviteAsOwner({
        email: recipient,
        userType: readerType,
      });
      const rule = await admin.db.access_control_user_types!.findOne({
        user_type: readerType,
      });
      if (!rule) throw new Error("Reader permission missing");
      await admin.db.access_control_user_types!.delete(rule);
      await admin.sql!("DELETE FROM login_attempts");
      const responses = await Promise.all(
        [1, 2].map(() =>
          request.get(getEmailUrl(recipient), { maxRedirects: 0 }),
        ),
      );
      expect(
        responses.filter((response) => response.status() === 302),
      ).toHaveLength(1);
      const user = await getUser(recipient);
      expect(await admin.db.sessions!.count({ user_id: user!.id })).toBe(1);
    });
  } finally {
    await deployment?.dispose();
    await smtp.close();
  }
});

const getLatestEmailUrl = (
  emails: { recipient: string; message: string }[],
  recipient: string,
) => {
  const sentEmail = emails.findLast((email) => email.recipient === recipient);
  const url = sentEmail?.message
    .replace(/=\r?\n/g, "")
    .replaceAll("=3D", "=")
    .match(/http:\/\/[^\s<>"]+/)?.[0];
  if (!url) throw new Error(`Invitation email missing for ${recipient}`);
  return url;
};
