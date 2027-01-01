import prostgles from "../../../server/node_modules/prostgles-client";
import { getFreePort } from "@src/utils/isPortFree";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import type { SchemaConfig } from "../../../server/dist/server/src/schemaConfig";
import {
  chatMcpToolKey,
  WEBDEV_SERVER_NAME,
  type McpToolGrant,
} from "../../../common/mcp/mcpToolAccess";
import type { webdevMcpSchema } from "../../../common/mcp/webdev.mcp.schema";
import type { DBSSchema } from "../../../common/publishUtils";
import { getAggFuncs } from "../../../common/ColumnConfig/FUNCTIONS";
import { getConnectionApiPaths } from "../../../common/utils";
import { test, expect } from "../utils/fixtures";
import type { JSONB } from "prostgles-types";
import { getProstglesMCPFullToolName } from "../../../common/mcpUtils";
import type { uiMcpSchema } from "../../../common/mcp/ui.mcp.schema";
import { startMockLLMProvider } from "../testAskLLM/startMockLLMProvider";
import { makeToolUse } from "../testAskLLM/utils";
import { createConfigTestProject } from "../utils/createConfigTestProject";

type UserType = DBSSchema["user_types"]["id"];
const readerType = "app_reader" as UserType;
const editorType = "app_editor" as UserType;
const customType = "support" as UserType;

for (const projectRole of ["owner", "superuser"] as const) {
  test(`Run SQL rejects the state database and a project ${projectRole} on its cluster`, async () => {
    const config = {
      id: "sql-grant-policy",
      tableConfig: { records: { columns: { id: "serial PRIMARY KEY" } } },
      accessControl: [
        {
          userTypes: ["default"],
          dbPermissions: {
            type: "All views/tables",
            allowAllTables: ["select"],
          },
        },
      ],
    } satisfies SchemaConfig;
    const configPath = createConfigTestProject(
      config,
      test.info().outputPath("app"),
    );
    const deployment = await createTestDeployment({
      configId: config.id,
      configPath,
      projectRole,
      users: [
        { key: "admin", type: "admin" },
        { key: "reader", type: "default" },
      ],
    });
    try {
      const admin = await deployment.connectStateAs("admin");
      const rules = admin.db.access_control!;
      const [rule] = await rules.find();
      if (!rule) {
        throw new Error("Missing configured access rule");
      }
      const dbPermissions = {
        type: "Run SQL",
        allowSQL: true,
      } satisfies DBSSchema["access_control"]["dbPermissions"];
      const denied = {
        message: expect.stringContaining("Cannot grant Run SQL"),
      };
      await expect(
        rules.update({ id: rule.id }, { dbPermissions }),
      ).rejects.toMatchObject(denied);
      for (const connection of await admin.db.connections!.find()) {
        await expect(
          rules.insert({
            database_id: rule.database_id,
            access_control_connections: [{ connection_id: connection.id }],
            dbPermissions,
          }),
        ).rejects.toMatchObject(denied);
      }
      expect(await rules.find()).toEqual([rule]);
      const reader = await deployment.connectProjectAs("reader");
      expect(reader.sql).toBeUndefined();
      expect(await reader.db.records!.find!()).toEqual([]);

      const invalidConfig = {
        ...config,
        /* Reject unsafe grants before executing initialization SQL. */
        onInitSQL: "SELECT 1 / 0",
        accessControl: [{ userTypes: ["default"], dbPermissions }],
      } satisfies SchemaConfig;
      writeFileSync(
        join(configPath, "index.js"),
        `module.exports = ${JSON.stringify(invalidConfig)};`,
      );
      await expect(deployment.syncSchema()).rejects.toMatchObject(denied);
      expect(await rules.find()).toEqual([rule]);

      /* Simulate a saved grant from before cluster checks were enforced. */
      await admin.sql!(
        'UPDATE access_control SET "dbPermissions" = $1 WHERE id = $2',
        [dbPermissions, rule.id],
      );
      await expect.poll(() => reader.socket.connected).toBe(false);
      const reconnected = await deployment.connectProjectAs("reader");
      expect(reconnected.sql).toBeUndefined();
      expect(reconnected.db.records).toBeUndefined();
      const projectAdmin = await deployment.connectProjectAs("admin");
      expect(
        await projectAdmin.sql!("SELECT 42", {}, { returnType: "value" }),
      ).toBe(42);
    } finally {
      await deployment.dispose();
    }
  });
}

for (const dedicatedPort of [false, true]) {
  test(`business IP allowlists apply on the ${dedicatedPort ? "dedicated" : "shared"} port`, async () => {
    const userTypes = ["default", "public"] as const;
    const config = {
      id: "business-allowlist",
      databaseConfig: { rest_api_enabled: true },
      tableConfig: { records: { columns: { id: "serial PRIMARY KEY" } } },
      accessControl: userTypes.map((type) => ({
        userTypes: [type],
        dbPermissions: { type: "All views/tables", allowAllTables: ["select"] },
      })),
    } satisfies SchemaConfig;
    const configPath = createConfigTestProject(config);
    const cleanupStarted = test.info().outputPath("cleanup-started");
    const restartProbe = test.info().outputPath("restart-probe");
    if (!dedicatedPort) {
      /* Pause teardown after the restart has read its initial database configs. */
      appendFileSync(
        join(configPath, "index.js"),
        `
const fs = require("node:fs");
const probe = ${JSON.stringify(restartProbe)};
module.exports.onMount = () => async () => {
  fs.writeFileSync(${JSON.stringify(cleanupStarted)}, "");
  while (!fs.existsSync(probe)) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
};
/* Probe the reused REST guard before access rule sync triggers another reload. */
module.exports.tableConfig.records.onMount = async () => {
  if (!fs.existsSync(probe)) { return; }
  const response = await fetch(fs.readFileSync(probe, "utf8"), { method: "POST", redirect: "manual" });
  if (response.status !== 403) {
    throw new Error("Expected IP rejection during restart, got " + response.status);
  }
};`,
      );
    }
    const deployment = await createTestDeployment({
      configId: config.id,
      configPath,
      users: [
        { key: "admin", type: "admin" },
        ...userTypes.map((type) => ({ key: type, type })),
      ],
      logPath: test.info().outputPath("business-allowlist.log"),
    });
    try {
      const admin = await deployment.connectStateAs("admin");
      const connection = await admin.db.connections!.findOne({
        db_name: deployment.projectDatabaseName,
      });
      if (!connection) {
        throw new Error("Missing project connection");
      }
      const endpoint = new URL(deployment.endpoint);
      const port = dedicatedPort ? await getFreePort() : null;
      if (port) {
        /* A disconnected project with a missing config must not block state reloads. */
        await admin.methods!.disconnect!({ conId: connection.id });
        const manifest = join(configPath, "package.json");
        renameSync(manifest, `${manifest}.bak`);
        const frameSrc = "https://frames.example.test";
        await admin.db.database_configs!.update(
          { db_name: deployment.stateDatabaseName },
          { csp: { frameSrc: [frameSrc] } },
        );
        await expect
          .poll(async () => {
            const response = await fetch(endpoint, { redirect: "manual" });
            return response.headers.get("content-security-policy");
          })
          .toContain(frameSrc);
        renameSync(`${manifest}.bak`, manifest);
        await admin.db.connections!.update({ id: connection.id }, { port });
        endpoint.port = String(port);
      }
      const { ws, rest } = getConnectionApiPaths({ ...connection, port });
      const recordsURL = new URL(`${rest}/db/records/find`, endpoint);
      const checkAccess = async (allowed: boolean) => {
        for (const type of userTypes) {
          const [session] = deployment.storageStateAs(type).cookies;
          if (!session) {
            throw new Error(`Missing ${type} session`);
          }
          /* Connect directly so a state login cannot mask a missing business check. */
          const readRecords = prostgles({
            endpoint: endpoint.origin,
            token: session.value,
            socketOptions: { path: ws, transports: ["websocket"] },
          }).then(async (client) => {
            try {
              return await client.db.records!.find!();
            } finally {
              client.socket.disconnect();
            }
          });
          if (allowed) {
            await expect(readRecords).resolves.toEqual([]);
          } else {
            await expect(readRecords).rejects.toMatchObject({
              error: "Your IP is not allowed",
            });
          }
          const response = await fetch(recordsURL, {
            method: "POST",
            headers: { Cookie: `${session.name}=${session.value}` },
          });
          expect(response.status).toBe(allowed ? 200 : 403);
        }
      };

      /* The test admin and clients share an IP, so set the exclusions in SQL. */
      const exclude = async (databaseName: string) => {
        const existingClient = await deployment.connectProjectAs("default");
        const excludeIP = async () => {
          await admin.sql!(
            "UPDATE database_configs SET allowed_ips_enabled = TRUE, allowed_ips = ARRAY['203.0.113.0/24'::cidr] WHERE db_name = $1",
            [databaseName],
          );
          await expect.poll(() => existingClient.socket.connected).toBe(false);
        };
        /* A shared HTTP config change must not prevent subsequent IP reloads. */
        if (!dedicatedPort && databaseName === deployment.projectDatabaseName) {
          await admin.db.database_configs!.update(
            { db_name: databaseName },
            { trust_proxy: true },
          );
          await Promise.all([
            admin.methods!.syncSchema!({
              connectionId: connection.id,
              configPath,
            }),
            expect
              .poll(() => existsSync(cleanupStarted), { timeout: 15_000 })
              .toBe(true)
              .then(excludeIP)
              .finally(() => writeFileSync(restartProbe, recordsURL.href)),
          ]);
        } else {
          await excludeIP();
        }
        await checkAccess(false);
      };
      await expect(() => checkAccess(true)).toPass({ timeout: 10_000 });
      await exclude(deployment.projectDatabaseName);
      expect(admin.socket.connected).toBe(true);
      const { ip } = await admin.methods!.getMyIP!();
      if (!ip) {
        throw new Error("Missing test IP");
      }
      await admin.db.database_configs!.update(
        {},
        {
          allowed_ips_enabled: true,
          allowed_ips: [ip],
        },
      );
      await expect(() => checkAccess(true)).toPass({ timeout: 10_000 });
      await exclude(deployment.stateDatabaseName);
      await expect.poll(() => admin.socket.connected).toBe(false);
    } finally {
      await deployment.dispose();
    }
  });
}

test("MCP grants restrict regular users to the selected tool and configuration", async ({
  browser,
}) => {
  const deployment = await createBusinessAccessDeployment();
  try {
    const admin = await deployment.connectStateAs("admin");
    const owner = await deployment.connectStateAs("owner");
    const reader = await deployment.connectStateAs("reader");
    const [connection] = await owner.db.connections!.find();
    const readerRule = await owner.db.access_control!.findOne({
      $existsJoined: { access_control_user_types: { user_type: readerType } },
    });
    const ownerRule = await admin.db.access_control!.findOne({
      $existsJoined: {
        access_control_user_types: { user_type: "connection_admin" },
      },
    });
    const user_id = admin.auth.user?.id;
    if (!connection || !readerRule || !ownerRule || !user_id) {
      throw new Error("Missing MCP grant fixtures");
    }

    /* Give both users the same model, credential and prompt for their chats. */
    const [credential] = await admin.sql!(
      `INSERT INTO llm_credentials (provider_id, name, api_key, user_id)
       VALUES ('OpenRouter', 'MCP test', 'test-key', $1) RETURNING id`,
      [user_id],
      { returnType: "rows" },
    );
    if (!credential) {
      throw new Error("Missing credential fixture");
    }
    const model = await admin.db.llm_models!.insert(
      {
        provider_id: "OpenRouter",
        name: "mcp-test-model",
        mcp_tool_support: true,
        pricing_info: { input: 0, output: 0 },
      },
      { returning: { id: 1 } },
    );
    const prompt = await admin.db.llm_prompts!.insert(
      { name: "MCP test" },
      { returning: { id: 1 } },
    );
    const ruleIds = [ownerRule.id, readerRule.id];
    await admin.db.access_control_llm_credentials!.insertMany(
      ruleIds.map((access_control_id) => ({
        access_control_id,
        credential_id: credential.id,
      })),
    );
    await admin.db.access_control_llm_prompts!.insertMany(
      ruleIds.map((access_control_id) => ({
        access_control_id,
        prompt_id: prompt.id,
      })),
    );

    /* Test two configurations for the same tool on the same server. */
    const webConfig = await admin.db.mcp_server_configs!.findOne({
      server_name: "web",
    });
    const secondConfig = await admin.db.mcp_server_configs!.insert(
      {
        server_name: "web",
        config: {
          type: "local",
          value: { access: { mode: "allow", urls: ["example.test"] } },
        },
      },
      { returning: { id: 1 } },
    );
    if (!webConfig) {
      throw new Error("Missing Web MCP configuration");
    }
    const grant = {
      server_name: webConfig.server_name,
      tool_name: "fetch",
      server_config_id: webConfig.id,
    } satisfies McpToolGrant;
    const snapshotGrant = { ...grant, tool_name: "get_snapshot" };
    const fetchTool = { server_name: grant.server_name, name: grant.tool_name };
    await admin.db.mcp_servers!.update(
      {
        name: { $in: ["prostgles-ui", grant.server_name, WEBDEV_SERVER_NAME] },
      },
      { enabled: true },
    );
    const connectionId = connection.id;
    await test.step("WebDev rejects linked files and directories before writing any files", async () => {
      const webApp = test.info().outputPath("web-app");
      const outsideDir = test.info().outputPath("outside");
      mkdirSync(outsideDir);
      const outside = join(outsideDir, "outside.txt");
      await admin.sql!(
        "UPDATE connections SET web_app_directory = $1, web_app_templated = TRUE WHERE id = $2",
        [webApp, connectionId],
      );
      expect(owner.methods!.writeWebAppFiles).toBeUndefined();
      const relativePath = "client/src/app.ts";
      const methods = admin.methods!;
      await methods.writeWebAppFiles!({
        connectionId,
        files: { [relativePath]: "original" },
      });
      writeFileSync(outside, "unchanged");
      symlinkSync(outside, join(webApp, "client/src/link.ts"));
      symlinkSync(outsideDir, join(webApp, "client/src/linked-dir"), "dir");
      const missing = join(outsideDir, "missing.ts");
      symlinkSync(missing, join(webApp, "client/src/dangling.ts"));
      const denied = {
        message: expect.stringContaining("Symbolic links are not allowed"),
      };
      for (const fileName of [
        "client/src/link.ts",
        "client/src/linked-dir/missing.ts",
        "client/src/dangling.ts",
      ]) {
        await expect(
          methods.getWebAppFile!({ connectionId, relativePath: fileName }),
        ).rejects.toMatchObject(denied);
        await expect(
          methods.writeWebAppFiles!({
            connectionId,
            files: { [relativePath]: "partial", [fileName]: "blocked" },
          }),
        ).rejects.toMatchObject(denied);
      }
      expect(await methods.getWebAppFile!({ connectionId, relativePath })).toBe(
        "original",
      );
      expect(readFileSync(outside, "utf8")).toBe("unchanged");
      expect(existsSync(missing)).toBe(false);
    });
    const readerRuleKey = { access_control_id: readerRule.id };
    const ruleGrants = owner.db.access_control_mcp_tools!;
    const newChat = {
      connection_id: connectionId,
      llm_prompt_id: prompt.id,
      model: model.id,
    };
    const adminChat = await admin.db.llm_chats!.insert(
      { ...newChat, user_id },
      { returning: { id: 1 } },
    );
    await test.step("assigning the default configuration preserves explicit auto-approval", async () => {
      const adminTools = admin.db.llm_chats_allowed_mcp_tools!;
      const adminGrant = { ...grant, chat_id: adminChat.id };
      await adminTools.insert({
        ...adminGrant,
        server_config_id: null,
        auto_approve: true,
      });
      expect(await adminTools.findOne(adminGrant)).toMatchObject({
        auto_approve: true,
      });
    });
    const readerId = reader.auth.user?.id;
    const ownerId = owner.auth.user?.id;
    if (!readerId || !ownerId) {
      throw new Error("Missing chat users");
    }
    const readerChat = await reader.db.llm_chats!.insert(
      { ...newChat, user_id: readerId },
      { returning: { id: 1 } },
    );
    const ownerChat = await owner.db.llm_chats!.insert(
      { ...newChat, user_id: ownerId },
      { returning: { id: 1 } },
    );
    const chatGrant = { ...grant, chat_id: readerChat.id };
    const tool = {
      chat_id: readerChat.id,
      server_name: grant.server_name,
      tool_name: grant.tool_name,
    };
    const chatTools = reader.db.llm_chats_allowed_mcp_tools!;
    const upsertGrants = (grants: Parameters<typeof chatTools.insertMany>[0]) =>
      chatTools.insertMany(grants, {
        onConflict: {
          action: "DoUpdate",
          conflictColumns: chatMcpToolKey,
        },
      });
    const accessDenied = {
      message: expect.stringContaining(
        "MCP tool and configuration are not allowed",
      ),
    };

    /* The owner can use configurations without seeing their settings.
     * The reader needs an explicit grant for the same tool. */
    expect(owner.db.mcp_server_configs).toBeUndefined();
    expect(owner.db.mcp_servers).not.toHaveProperty("update");
    expect(await owner.methods!.getMcpToolOptions!({ connectionId })).toEqual(
      expect.arrayContaining([grant]),
    );
    await owner.db.llm_chats_allowed_mcp_tools!.insert({
      ...chatGrant,
      chat_id: ownerChat.id,
    });
    expect(await reader.methods!.getMcpToolOptions!({ connectionId })).toEqual(
      [],
    );
    await expect(chatTools.insert(chatGrant)).rejects.toMatchObject(
      accessDenied,
    );

    /* Simulate a grant created before access rules were required. */
    await admin.sql!(
      `INSERT INTO llm_chats_allowed_mcp_tools (chat_id, tool_name, server_name, server_config_id)
       VALUES ($1, $2, $3, $4)`,
      [
        chatGrant.chat_id,
        chatGrant.tool_name,
        chatGrant.server_name,
        chatGrant.server_config_id,
      ],
    );
    const getChatTools = () =>
      reader.methods!.getLLMAllowedChatTools!({ chatId: readerChat.id });
    const readerProject = await deployment.connectProjectAs("reader");
    const callProxy = ({ server_name, tool_name }: McpToolGrant = grant) =>
      readerProject.methods!.checkMcpProxyGrant!({
        chatId: readerChat.id,
        server_name,
        tool_name,
      });
    const pendingApprovals = { chat_id: readerChat.id, response: null };
    const expectProxyDenial = async (requested: McpToolGrant = grant) => {
      const response = await callProxy(requested);
      expect(response).toEqual({
        status: 401,
        body: {
          error: `Tool ${requested.server_name}/${requested.tool_name} is not allowed`,
        },
      });
      expect(
        await reader.db.mcp_tool_approval_requests!.find(pendingApprovals),
      ).toEqual([]);
    };
    expect(await getChatTools()).toEqual([]);
    await expectProxyDenial();

    await test.step("only instance admins can use WebDev, even with saved grants", async () => {
      const webDev = {
        server_name: WEBDEV_SERVER_NAME,
        tool_name: "read_files" satisfies keyof typeof webdevMcpSchema,
        server_config_id: null,
      } satisfies McpToolGrant;
      expect(
        await admin.methods!.getMcpToolOptions!({ connectionId }),
      ).toContainEqual(webDev);
      await admin.db.llm_chats_allowed_mcp_tools!.insert({
        ...webDev,
        chat_id: adminChat.id,
      });
      expect(
        await admin.methods!.getLLMAllowedChatTools!({ chatId: adminChat.id }),
      ).toContainEqual(expect.objectContaining(webDev));
      const ownerTools = owner.db.llm_chats_allowed_mcp_tools!;
      const ownerGrant = { ...webDev, chat_id: ownerChat.id };
      const readerGrant = { ...readerRuleKey, ...webDev };
      await expect(ownerTools.insert(ownerGrant)).rejects.toMatchObject(
        accessDenied,
      );
      await expect(ruleGrants.insert(readerGrant)).rejects.toMatchObject({
        message: expect.stringContaining("WebDev requires an admin"),
      });

      /* Restore pre-existing grants without running the new grant checks. */
      await admin.sql!(
        `INSERT INTO access_control_mcp_tools (access_control_id, server_name, tool_name)
         VALUES ($1, $2, $3)`,
        [readerRule.id, webDev.server_name, webDev.tool_name],
      );
      await admin.sql!(
        `INSERT INTO llm_chats_allowed_mcp_tools (chat_id, server_name, tool_name, auto_approve)
         VALUES ($1, $3, $4, true), ($2, $3, $4, true)`,
        [ownerChat.id, readerChat.id, webDev.server_name, webDev.tool_name],
      );
      for (const user of [owner, reader]) {
        expect(
          await user.methods!.getMcpToolOptions!({ connectionId }),
        ).not.toContainEqual(webDev);
        expect(
          await user.db.mcp_server_tools!.find({
            server_name: webDev.server_name,
          }),
        ).toEqual([]);
      }
      const allowedOwnerTools = await owner.methods!.getLLMAllowedChatTools!({
        chatId: ownerChat.id,
      });
      expect(allowedOwnerTools).toContainEqual(expect.objectContaining(grant));
      expect(allowedOwnerTools).not.toContainEqual(
        expect.objectContaining(webDev),
      );
      const ownerProject = await deployment.connectProjectAs("owner");
      const workflowSdk = await ownerProject.methods!.getWorkflowSdk!({
        connectionId,
      });
      expect(workflowSdk).toContain(JSON.stringify(grant.server_name));
      expect(workflowSdk).not.toContain(JSON.stringify(webDev.server_name));
      expect(
        await ownerProject.methods!.checkMcpProxyGrant!({
          chatId: ownerChat.id,
          server_name: webDev.server_name,
          tool_name: webDev.tool_name,
        }),
      ).toMatchObject({ status: 401 });
      expect(await getChatTools()).toEqual([]);
      await expectProxyDenial(webDev);
      await ownerTools.delete(ownerGrant);
      await chatTools.delete({ ...webDev, chat_id: readerChat.id });
      await ruleGrants.delete(readerGrant);
    });

    /* The matching rule activates the existing chat grant. */
    const visibleTools = () =>
      reader.db.mcp_server_tools!.find(
        {},
        { select: { server_name: 1, name: 1 } },
      );
    expect(await visibleTools()).toEqual([]);
    await ruleGrants.insert({ ...readerRuleKey, ...grant });
    expect(await visibleTools()).toEqual([fetchTool]);
    await test.step("disabling a server hides granted tools until it is enabled again", async () => {
      const server = { name: grant.server_name };
      await admin.db.mcp_servers!.update(server, { enabled: false });
      expect(await visibleTools()).toEqual([]);
      expect(await getChatTools()).toEqual([]);
      expect(
        await reader.methods!.getMcpToolOptions!({ connectionId }),
      ).toEqual([]);
      await expectProxyDenial();
      await expect(
        chatTools.update(chatGrant, { auto_approve: true }),
      ).rejects.toMatchObject(accessDenied);
      await admin.db.mcp_servers!.update(server, { enabled: true });
    });
    const databaseTool = { server_name: "db", tool_name: "find" };
    await test.step("chat grants must match both the tool and configuration server", async () => {
      await expect(
        chatTools.insert({
          ...chatGrant,
          tool_name: snapshotGrant.tool_name,
          server_name: databaseTool.server_name,
          server_config_id: null,
        }),
      ).rejects.toMatchObject({ code: "23503" });
      await expect(
        chatTools.insert({
          ...chatGrant,
          ...databaseTool,
        }),
      ).rejects.toMatchObject({ code: "23503" });
    });
    await test.step("an invalid grant rolls back all changes to the rule", async () => {
      const before = await owner.db.access_control!.findOne({
        id: readerRule.id,
      });
      await expect(
        owner.methods!.updateAccessRule!({
          accessControlId: readerRule.id,
          rule: { name: "Must roll back" },
          userTypes: { add: [], remove: [{ user_type: readerType }] },
          mcpTools: {
            remove: [grant],
            add: [{ ...grant, ...databaseTool }],
          },
        }),
      ).rejects.toMatchObject({ code: "23503" });
      expect(
        await owner.db.access_control!.findOne({ id: readerRule.id }),
      ).toEqual(before);
      expect(await ruleGrants.find(readerRuleKey)).toEqual([
        { ...readerRuleKey, ...grant },
      ]);
      expect(await visibleTools()).toEqual([fetchTool]);
    });
    expect(await reader.methods!.getMcpToolOptions!({ connectionId })).toEqual([
      grant,
    ]);
    expect(await getChatTools()).toEqual([expect.objectContaining(grant)]);
    await expect(
      chatTools.update(tool, { server_config_id: secondConfig.id }),
    ).rejects.toMatchObject(accessDenied);
    await expect(
      chatTools.insert({ ...chatGrant, ...snapshotGrant }),
    ).rejects.toMatchObject(accessDenied);
    await chatTools.delete(tool);
    await test.step("same-named tools on different servers have independent grants", async () => {
      const web = { ...grant, tool_name: "get_document_text" };
      const documents = {
        server_name: "documents",
        tool_name: web.tool_name,
        server_config_id: null,
      } satisfies McpToolGrant;
      const webGrant = { ...web, chat_id: readerChat.id };
      const documentsGrant = { ...documents, chat_id: readerChat.id };
      await admin.db.mcp_servers!.update(
        { name: documents.server_name },
        { enabled: true },
      );
      await ruleGrants.insert({ ...readerRuleKey, ...web });
      await expect(chatTools.insert(documentsGrant)).rejects.toMatchObject(
        accessDenied,
      );
      await ruleGrants.insert({ ...readerRuleKey, ...documents });
      await upsertGrants([webGrant, documentsGrant]);
      expect(await getChatTools()).toHaveLength(2);
      await ruleGrants.delete({ ...readerRuleKey, ...web });
      expect(await getChatTools()).toEqual([
        expect.objectContaining(documents),
      ]);
      await chatTools.delete(webGrant);
      expect(await chatTools.findOne(documentsGrant)).toMatchObject(documents);
      await chatTools.delete(documentsGrant);
      await ruleGrants.delete({ ...readerRuleKey, ...documents });
    });
    await upsertGrants([chatGrant]);

    await test.step("switching configurations denies pending approvals and resets auto-approval", async () => {
      const alternateGrant = { ...grant, server_config_id: secondConfig.id };
      await ruleGrants.insert({ ...readerRuleKey, ...alternateGrant });
      await chatTools.update(tool, { auto_approve: true });
      await chatTools.update(tool, { server_config_id: webConfig.id });
      expect(await chatTools.findOne(tool)).toMatchObject({
        auto_approve: true,
      });
      await chatTools.update(tool, { server_config_id: secondConfig.id });
      expect(await chatTools.findOne(tool)).toMatchObject({
        ...alternateGrant,
        auto_approve: false,
      });
      await chatTools.update(tool, { server_config_id: webConfig.id });
      const context = await browser.newContext({
        storageState: deployment.storageStateAs("reader"),
      });
      try {
        const page = await context.newPage();
        await page.goto(deployment.dashboardUrl);
        await page.getByTestId("AskLLM").click();
        await page.getByTestId("LLMChatOptions.MCPTools").click();
        const alternateOption = page.getByRole("option").filter({
          hasText: `Configuration #${secondConfig.id}`,
        });
        await expect(alternateOption).toBeVisible();
        const approvals = reader.db.mcp_tool_approval_requests!;
        const switchConfiguration = async () => {
          await expect.poll(() => approvals.count(pendingApprovals)).toBe(1);
          const request = await approvals.findOne(pendingApprovals);
          if (!request) {
            throw new Error("Missing pending approval");
          }
          expect(request.server_config_id).toBe(webConfig.id);
          await expect(
            page.getByTestId("AskLLMToolApprover.Deny"),
          ).toBeVisible();
          await page.keyboard.press("Escape");
          await chatTools.update(tool, { auto_approve: true });
          await alternateOption.click();
          return request;
        };
        /* Switch configs while the proxy waits for approval. */
        const [response, request] = await Promise.all([
          callProxy(),
          switchConfiguration(),
        ]);
        expect(response).toMatchObject({ status: 401 });
        expect(await approvals.findOne({ id: request.id })).toMatchObject({
          response: "deny",
        });
        await expect(
          reader.methods!.approveToolUse!({
            id: request.id,
            response: "auto-approve",
            schema: "",
          }),
        ).rejects.toBeTruthy();
        await expect
          .poll(() => chatTools.find(tool))
          .toEqual([{ ...chatGrant, ...alternateGrant, auto_approve: false }]);
        await expect(alternateOption.getByRole("checkbox")).toBeChecked();
        await alternateOption.click();
        await expect.poll(getChatTools).toEqual([]);
        await expect(alternateOption.getByRole("checkbox")).not.toBeChecked();
        await alternateOption.click();
        await expect
          .poll(getChatTools)
          .toEqual([expect.objectContaining(alternateGrant)]);
      } finally {
        await context.close();
      }
    });

    await test.step("a reader can approve the latest permitted configuration per requested tool", async () => {
      const requestGrant = {
        tool_name: "request_tool_access",
        server_name: "prostgles-ui",
        server_config_id: null,
      } satisfies McpToolGrant;
      await ruleGrants.insertMany([
        { ...readerRuleKey, ...snapshotGrant },
        { ...readerRuleKey, ...requestGrant },
      ]);
      /* An explicit new approval on a configuration switch survives a mixed upsert. */
      await upsertGrants([
        { ...requestGrant, chat_id: readerChat.id, auto_approve: false },
        { ...chatGrant, auto_approve: true },
      ]);
      expect(await chatTools.findOne(chatGrant)).toMatchObject({
        auto_approve: true,
      });
      await chatTools.delete({ chat_id: readerChat.id, server_name: "web" });
      /* Only fetch has access to the newer configuration. */
      const provider = await startMockLLMProvider([
        {
          tool: [
            makeToolUse(requestGrant.server_name, requestGrant.tool_name, {
              mcpServerTools: { web: { fetch: 1, get_snapshot: 1 } },
            } satisfies JSONB.GetType<
              typeof uiMcpSchema.request_tool_access.schema
            >),
          ],
        },
      ]);
      const context = await browser.newContext({
        storageState: deployment.storageStateAs("reader"),
      });
      try {
        await admin.db.llm_providers!.update(
          { id: "OpenRouter" },
          { api_url: provider.apiUrl },
        );
        await reader.methods!.askLLM!({
          connectionId,
          chatId: readerChat.id,
          type: "new-message",
          schema: "",
          userMessage: [{ type: "text", text: "Request web tools" }],
        });
        const page = await context.newPage();
        await page.goto(deployment.dashboardUrl);
        await page.getByTestId("AskLLM").click();
        await page.getByTestId("RequestToolAccess.Approve").click();
        await expect(page.getByTestId("RequestToolAccess")).toContainText(
          "Added tool access",
        );
        expect(
          await chatTools.find({ chat_id: readerChat.id, server_name: "web" }),
        ).toEqual(
          expect.arrayContaining([
            {
              ...chatGrant,
              server_config_id: secondConfig.id,
              auto_approve: false,
            },
            { ...chatGrant, ...snapshotGrant, auto_approve: false },
          ]),
        );

        await test.step("old access requests remain readable and cannot be approved", async () => {
          const legacyResult = {
            validatedTools: [
              { server_name: "web", id: 42, config_id: webConfig.id },
            ],
          };
          await admin.sql!(
            `UPDATE llm_messages
             SET message = jsonb_set(message, '{0,content,0,text}', to_jsonb($2::text))
             WHERE chat_id = $1 AND message->0->>'type' = 'tool_result'
               AND message->0->>'tool_name' = $3`,
            [
              readerChat.id,
              JSON.stringify(legacyResult),
              getProstglesMCPFullToolName(
                "prostgles-ui",
                "request_tool_access",
              ),
            ],
          );
          await expect(page.getByTestId("RequestToolAccess")).toContainText(
            "This request has expired",
          );
          await expect(
            page.getByTestId("RequestToolAccess.Approve"),
          ).toHaveCount(0);
        });
      } finally {
        await context.close();
        await provider.close();
      }
    });

    /* Revoke the rule while leaving the chat selections in place. */
    await ruleGrants.delete(readerRuleKey);
    expect(await visibleTools()).toEqual([]);
    expect(await getChatTools()).toEqual([]);
    await expectProxyDenial();

    await test.step("deleting a configuration removes its grant and leaves the rule editable", async () => {
      await ruleGrants.insert({ ...readerRuleKey, ...grant });
      await admin.db.mcp_server_configs!.delete({ id: webConfig.id });
      expect(await ruleGrants.find(readerRuleKey)).toEqual([]);
      expect(
        await reader.methods!.getMcpToolOptions!({ connectionId }),
      ).toEqual([]);
      const context = await browser.newContext({
        storageState: deployment.storageStateAs("owner"),
      });
      try {
        const page = await context.newPage();
        await page.goto(
          `${deployment.endpoint}/connection-config/${connection.url_path}?section=access_control`,
        );
        await page.getByTestId("config.ac").click();
        await page
          .locator(".ExistingAccessRules_Item")
          .filter({ hasText: readerType })
          .click();
        await page.getByTestId("AskLLMAccessControl").click();
        await page.getByTestId("AskLLMAccessControl.McpTools").click();
        await expect(
          page.getByRole("option").filter({
            hasText: `Configuration #${webConfig.id}`,
          }),
        ).toHaveCount(0);
        await page
          .getByRole("option")
          .filter({ hasText: "web / fetch" })
          .filter({
            hasText: `Configuration #${secondConfig.id}`,
          })
          .click();
        await page.keyboard.press("Escape");
        await page.getByRole("button", { name: "Done", exact: true }).click();
        await page.getByTestId("config.ac.save").click();
        await expect
          .poll(() => ruleGrants.find(readerRuleKey))
          .toEqual([
            { ...readerRuleKey, ...grant, server_config_id: secondConfig.id },
          ]);
      } finally {
        await context.close();
      }
    });

    await test.step("unconfigured tools are visible for setup and cannot be granted", async () => {
      await admin.db.mcp_server_configs!.delete({ server_name: "web" });
      const unconfiguredGrant = { ...grant, server_config_id: null };
      expect(
        await owner.methods!.getMcpToolOptions!({ connectionId }),
      ).toContainEqual({
        ...unconfiguredGrant,
        requiresConfiguration: true,
      });
      await expect(
        ruleGrants.insert({ ...readerRuleKey, ...unconfiguredGrant }),
      ).rejects.toMatchObject({
        message: expect.stringContaining("unavailable"),
      });
      expect(
        await reader.methods!.getMcpToolOptions!({ connectionId }),
      ).toEqual([]);
    });

    await test.step("deleting a credential or prompt removes every rule grant for it", async () => {
      await admin.db.llm_credentials!.delete({ id: credential.id });
      await admin.db.llm_prompts!.delete({ id: prompt.id });
      expect(
        await admin.db.access_control_llm_credentials!.find({
          credential_id: credential.id,
        }),
      ).toEqual([]);
      expect(
        await admin.db.access_control_llm_prompts!.find({
          prompt_id: prompt.id,
        }),
      ).toEqual([]);
    });
  } finally {
    await deployment.dispose();
  }
});

test("business admins manage global users, types and rules without state administration", async ({
  browser,
}) => {
  const deployment = await createBusinessAccessDeployment({
    separateProjectCluster: true,
  });
  try {
    const admin = await deployment.connectStateAs("admin");
    const owner = await deployment.connectStateAs("owner");
    const outsider = await deployment.connectStateAs("outsider");
    const readerState = await deployment.connectStateAs("reader");
    const connection = (await owner.db.connections!.find())[0]!;
    const stateConnection = (await admin.db.connections!.findOne({
      is_state_db: true,
    }))!;
    const readerId = (await owner.db.users!.findOne({ username: "reader" }))!
      .id;
    const ownerId = (await owner.db.users!.findOne({ username: "owner" }))!.id;
    const readerRule = (await owner.db.access_control!.findOne({
      $existsJoined: { access_control_user_types: { user_type: readerType } },
    }))!;
    const stateConfig = (await admin.db.database_configs!.findOne({
      $existsJoined: { connections: { id: stateConnection.id } },
    }))!;
    const ownerRule = (await admin.db.access_control!.findOne({
      $existsJoined: {
        access_control_user_types: { user_type: "connection_admin" },
      },
    }))!;
    const [allowedCredential, restrictedCredential] = await admin.sql!(
      `INSERT INTO llm_credentials (provider_id, name, api_key, user_id)
       VALUES ('OpenAI', 'Delegable key', 'test-secret', $1),
              ('OpenAI', 'Restricted key', 'test-secret', $1) RETURNING id`,
      [admin.auth.user!.id],
      { returnType: "rows" },
    );
    const [allowedPrompt, restrictedPrompt] = await admin.sql!(
      `INSERT INTO llm_prompts (name) VALUES ('Delegable prompt'), ('Restricted prompt') RETURNING id`,
      {},
      { returnType: "rows" },
    );
    if (
      !allowedCredential ||
      !restrictedCredential ||
      !allowedPrompt ||
      !restrictedPrompt
    )
      throw new Error("AI delegation fixtures missing");
    const readRuleWithLlmGrants = (id: number) =>
      admin.db.access_control!.findOne(
        { id },
        {
          select: {
            "*": 1,
            access_control_llm_credentials: { credential_id: 1 },
            access_control_llm_prompts: { prompt_id: 1 },
          },
        },
      );
    const allowedLlmGrants = {
      access_control_llm_credentials: [{ credential_id: allowedCredential.id }],
      access_control_llm_prompts: [{ prompt_id: allowedPrompt.id }],
    };
    const updateLlmGrants = (
      client: typeof owner,
      accessControlId: number,
      action: "add" | "remove",
    ) =>
      client.methods!.updateAccessRule!({
        accessControlId,
        credentials: {
          add: [],
          remove: [],
          [action]: allowedLlmGrants.access_control_llm_credentials,
        },
        prompts: {
          add: [],
          remove: [],
          [action]: allowedLlmGrants.access_control_llm_prompts,
        },
      });
    await updateLlmGrants(admin, ownerRule.id, "add");

    await test.step("REST and WebSocket clients can use the project UUID and the state WebSocket path", async () => {
      const [session] = deployment.storageStateAs("reader").cookies;
      if (!session) throw new Error("Reader session missing");
      const response = await fetch(
        `${deployment.endpoint}/rest-api/${connection.id}/db/records/find`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: `${session.name}=${session.value}`,
          },
          body: JSON.stringify([{}, { limit: 0 }]),
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual([]);
      const projectClient = await prostgles({
        endpoint: deployment.endpoint,
        token: session.value,
        socketOptions: {
          path: `/ws-api/${connection.id}`,
          transports: ["websocket"],
          reconnection: false,
        },
      });
      try {
        expect(await projectClient.db.records!.find!({}, { limit: 0 })).toEqual(
          [],
        );
      } finally {
        projectClient.socket.disconnect();
      }
      const stateClient = await prostgles({
        endpoint: deployment.endpoint,
        token: session.value,
        socketOptions: {
          path: getConnectionApiPaths(stateConnection).ws,
          transports: ["websocket"],
          reconnection: false,
        },
      });
      try {
        expect(await stateClient.db.connections!.count!()).toBe(1);
      } finally {
        stateClient.socket.disconnect();
      }
    });

    await test.step("only authorized business connections are available", async () => {
      expect(await owner.db.connections!.count()).toBe(1);
      expect(await readerState.db.connections!.count()).toBe(1);
      expect(await outsider.db.connections!.count()).toBe(0);
      await expect(
        outsider.methods!.startConnection!({ connectionId: connection.id }),
      ).rejects.toBeTruthy();
      await expect(
        owner.methods!.startConnection!({ connectionId: stateConnection.id }),
      ).rejects.toBeTruthy();
      expect(owner.sql).toBeUndefined();
      expect(owner.methods!.runSql).toBeUndefined();
      expect(owner.methods!.createConnection).toBeUndefined();
      expect(owner.db.database_configs).not.toHaveProperty("update");
      expect(owner.db.connections).not.toHaveProperty("update");
      expect(owner.db).not.toHaveProperty("connection_members");
      expect(await owner.db.users!.find({ type: "admin" })).toEqual([]);
      expect(outsider.db.users).not.toHaveProperty("insert");
      expect(outsider.db.user_types).not.toHaveProperty("insert");
      expect(outsider.db.access_control ?? {}).not.toHaveProperty("insert");
    });

    await test.step("custom types are global and managed types remain immutable", async () => {
      await owner.db.user_types!.insert({
        id: customType,
        description: "Support staff",
      });
      await owner.db.user_types!.update(
        { id: customType },
        { description: "Support team" },
      );
      expect(
        (await admin.db.user_types!.findOne({ id: customType }))!.description,
      ).toBe("Support team");
      for (const managedType of [
        "admin",
        "public",
        "default",
        "connection_admin",
      ] as const) {
        await expect(
          owner.db.user_types!.insert({ id: managedType }),
        ).rejects.toBeTruthy();

        const originalType = await admin.db.user_types!.findOne({
          id: managedType,
        });
        await owner.db
          .user_types!.insert(
            { id: managedType, description: "Overwritten" },
            { onConflict: { action: "DoUpdate", conflictColumns: ["id"] } },
          )
          .catch(() => undefined);
        expect(await admin.db.user_types!.findOne({ id: managedType })).toEqual(
          originalType,
        );
        expect(
          await owner.db.user_types!.update(
            { id: managedType },
            { description: "Changed" },
            { returning: "*" },
          ),
        ).toEqual([]);
        expect(
          await owner.db.user_types!.delete(
            { id: managedType },
            { returning: "*" },
          ),
        ).toEqual([]);
        expect(await admin.db.user_types!.count({ id: managedType })).toBe(1);
      }
      await expect(
        owner.db.user_types!.update({ id: customType }, { id: "admin" }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.user_types!.delete({ id: readerType }),
      ).rejects.toBeTruthy();
    });

    await test.step("business users can be created and delegated without becoming instance admins", async () => {
      const created = await owner.db.users!.insert(
        {
          username: "created",
          password: "a-valid-password",
          type: customType,
        },
        { returning: "*" },
      );
      expect(created).toMatchObject({ type: customType, status: "active" });
      expect(created).not.toHaveProperty("password");
      const [stored] = await admin.sql!(
        "SELECT password FROM users WHERE id = $1",
        [created.id],
        { returnType: "rows" },
      );
      if (!stored) throw new Error("Created user not found");
      expect(stored.password).not.toBe("a-valid-password");
      await expect(
        owner.db.user_types!.delete({ id: customType }),
      ).rejects.toBeTruthy();
      for (const type of ["admin", "public"] as const) {
        await expect(
          owner.db.users!.insert({
            username: `forged-${type}`,
            password: "a-valid-password",
            type,
          }),
        ).rejects.toBeTruthy();
        await expect(
          owner.db.users!.update({ id: created.id }, { type }),
        ).rejects.toBeTruthy();
      }
      await expect(
        owner.db.users!.update({ id: created.id }, { password: "forged" }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.users!.insert({
          username: "forged",
          password: "a-valid-password",
          passwordless_admin: true,
        }),
      ).rejects.toBeTruthy();
      expect(
        await owner.db.users!.update(
          { type: "admin" },
          { type: "default" },
          { returning: "*" },
        ),
      ).toEqual([]);
      expect(
        await owner.db.users!.delete({ type: "admin" }, { returning: "*" }),
      ).toEqual([]);
      const originalAdmin = await admin.db.users!.findOne({
        id: admin.auth.user!.id,
      });
      await owner.db
        .users!.insert(
          {
            username: "admin",
            password: "a-valid-password",
            type: "connection_admin",
          },
          { onConflict: { action: "DoUpdate", conflictColumns: ["username"] } },
        )
        .catch(() => undefined);
      expect(
        await admin.db.users!.findOne({ id: admin.auth.user!.id }),
      ).toEqual(originalAdmin);
      await owner.db.users!.update(
        { id: created.id },
        { type: "connection_admin" },
      );
      expect((await admin.db.users!.findOne({ id: created.id }))!.type).toBe(
        "connection_admin",
      );
      await owner.db.users!.update({ id: created.id }, { type: customType });
      await owner.db.users!.delete({ id: created.id });
      await owner.db.user_types!.delete({ id: customType });
    });

    await test.step("rule creation is scoped and connection links cannot be changed directly", async () => {
      const readonlyAccessRule = {
        database_id: readerRule.database_id,
        name: "Support access",
        dbPermissions: {
          type: "All views/tables",
          allowAllTables: ["select"],
        },
      } satisfies Pick<
        DBSSchema["access_control"],
        "database_id" | "name" | "dbPermissions"
      >;
      const connectionLink = { connection_id: connection.id };
      const rule = await owner.db.access_control!.insert(
        { ...readonlyAccessRule, access_control_connections: [connectionLink] },
        { returning: "*" },
      );
      await owner.db.user_types!.insert({ id: customType });
      await owner.db.access_control_user_types!.insert({
        access_control_id: rule.id,
        user_type: customType,
      });
      await expect(
        owner.db.user_types!.delete({ id: customType }),
      ).rejects.toBeTruthy();
      await owner.db.access_control!.update(
        { id: rule.id },
        { name: "Renamed" },
      );
      expect(
        (await admin.db.access_control!.findOne({ id: rule.id }))!.name,
      ).toBe("Renamed");
      await expect(
        owner.db.access_control!.insert(readonlyAccessRule),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.access_control!.insert({
          ...readonlyAccessRule,
          access_control_connections: [],
        }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.access_control!.insert({
          ...readonlyAccessRule,
          access_control_connections: [connectionLink, connectionLink],
        }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.access_control_connections!.insert({
          connection_id: stateConnection.id,
          access_control_id: rule.id,
        }),
      ).rejects.toBeTruthy();
      expect(owner.db.access_control_connections).not.toHaveProperty("update");
      expect(owner.db.access_control_connections).not.toHaveProperty("delete");
      await expect(
        owner.db.access_control!.update(
          { id: rule.id },
          { database_id: stateConfig.id },
        ),
      ).rejects.toBeTruthy();
      const rulesBeforeRejectedInserts = await admin.db.access_control!.count();
      const linksBeforeRejectedInserts =
        await admin.db.access_control_connections!.count();
      for (const [database_id, connection_id] of [
        [stateConfig.id, stateConnection.id],
        [stateConfig.id, connection.id],
        [readerRule.database_id, stateConnection.id],
      ] as const) {
        await expect(
          owner.db.access_control!.insert({
            ...readonlyAccessRule,
            database_id,
            access_control_connections: [{ connection_id }],
          }),
        ).rejects.toBeTruthy();
      }
      expect(await admin.db.access_control!.count()).toBe(
        rulesBeforeRejectedInserts,
      );
      expect(await admin.db.access_control_connections!.count()).toBe(
        linksBeforeRejectedInserts,
      );
      await owner.db.access_control!.delete({ id: rule.id });
      await owner.db.user_types!.delete({ id: customType });
    });

    await test.step("only admins and connection admins can create workflows", async () => {
      for (const allowedUser of [admin, owner]) {
        const workflow = await allowedUser.db.agentic_workflows!.insert(
          {
            connection_id: connection.id,
            user_id: readerId,
            name: "Role-restricted workflow",
            definition: "export {}",
            definition_data: { containerConfiguration: { timeout: 60_000 } },
          },
          { returning: "*" },
        );
        expect(workflow.user_id).toBe(allowedUser.auth.user!.id);
      }
      for (const ordinaryUser of [readerState, outsider]) {
        expect(ordinaryUser.db.agentic_workflows).not.toHaveProperty("insert");
      }
    });

    await test.step("business admins delegate only granted AI resources", async () => {
      expect(await owner.db.llm_credentials!.find()).toEqual([
        {
          id: allowedCredential.id,
          name: "Delegable key",
          provider_id: "OpenAI",
        },
      ]);
      expect(await owner.db.llm_prompts!.find()).toEqual([
        { id: allowedPrompt.id, name: "Delegable prompt" },
      ]);
      for (const table of [owner.db.llm_credentials, owner.db.llm_prompts]) {
        for (const method of ["insert", "update", "delete"]) {
          expect(table).not.toHaveProperty(method);
        }
      }
      expect(owner.db.llm_providers).toBeUndefined();
      expect(outsider.db.access_control).toBeUndefined();
      for (const id of [readerRule.id, ownerRule.id]) {
        await expect(
          owner.db.access_control_llm_credentials!.insert({
            access_control_id: id,
            credential_id: restrictedCredential.id,
          }),
        ).rejects.toBeTruthy();
        await expect(
          owner.db.access_control_llm_prompts!.insert({
            access_control_id: id,
            prompt_id: restrictedPrompt.id,
          }),
        ).rejects.toBeTruthy();
      }
      await updateLlmGrants(owner, readerRule.id, "add");
      expect(await readerState.db.llm_credentials!.count()).toBe(1);
      await updateLlmGrants(owner, readerRule.id, "remove");
      expect(await readerState.db.llm_credentials!.count()).toBe(0);
      await updateLlmGrants(admin, ownerRule.id, "remove");
      await expect(
        updateLlmGrants(owner, ownerRule.id, "add"),
      ).rejects.toBeTruthy();
      await updateLlmGrants(admin, ownerRule.id, "add");
    });

    await test.step("only instance admins can grant SQL through rules or user types", async () => {
      const sqlType = "sql_operator" as UserType;
      await admin.db.user_types!.insert({ id: sqlType });
      const sqlRule = await admin.db.access_control!.insert(
        {
          database_id: readerRule.database_id,
          access_control_connections: [{ connection_id: connection.id }],
          dbPermissions: { type: "Run SQL", allowSQL: true },
        },
        { returning: "*" },
      );
      await admin.db.access_control_user_types!.insert({
        access_control_id: sqlRule.id,
        user_type: sqlType,
      });
      const sqlUser = await admin.db.users!.insert(
        {
          username: "sql-operator",
          password: "a-valid-password",
          type: sqlType,
          status: "disabled",
        },
        { returning: "*" },
      );
      await expect(
        owner.db.access_control!.insert({
          database_id: readerRule.database_id,
          access_control_connections: [{ connection_id: connection.id }],
          dbPermissions: { type: "Run SQL", allowSQL: true },
        }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.access_control!.update(
          { id: readerRule.id },
          { dbPermissions: { type: "Run SQL", allowSQL: true } },
        ),
      ).rejects.toBeTruthy();
      expect(
        (await admin.db.access_control!.findOne({ id: readerRule.id }))!
          .dbPermissions,
      ).toEqual(readerRule.dbPermissions);
      expect(
        await owner.db.access_control!.update(
          { id: sqlRule.id },
          { name: "Changed" },
          { returning: "*" },
        ),
      ).toEqual([]);
      await expect(
        owner.db.access_control_user_types!.insert({
          access_control_id: sqlRule.id,
          user_type: "default",
        }),
      ).rejects.toBeTruthy();
      expect(
        await owner.db.access_control_user_types!.delete(
          { access_control_id: sqlRule.id },
          { returning: "*" },
        ),
      ).toEqual([]);
      expect(
        await owner.db.access_control!.delete(
          { id: sqlRule.id },
          { returning: "*" },
        ),
      ).toEqual([]);
      expect(await owner.db.user_types!.count({ id: sqlType })).toEqual(1);
      await expect(
        owner.db.users!.insert({
          username: "forged-sql",
          password: "a-valid-password",
          type: sqlType,
        }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.users!.update({ id: readerId }, { type: sqlType }),
      ).rejects.toBeTruthy();
      expect(
        await owner.db.users!.update(
          { id: sqlUser.id },
          { status: "active" },
          { returning: "*" },
        ),
      ).toEqual([]);
      const originalSqlUser = await admin.db.users!.findOne({
        id: sqlUser.id,
      });
      await owner.db
        .users!.insert(
          {
            username: "sql-operator",
            password: "forged-password",
            type: "connection_admin",
          },
          { onConflict: { action: "DoUpdate", conflictColumns: ["username"] } },
        )
        .catch(() => undefined);
      expect(await admin.db.users!.findOne({ id: sqlUser.id })).toEqual(
        originalSqlUser,
      );
      await admin.db.users!.delete({ id: sqlUser.id });
      await admin.db.access_control!.delete({ id: sqlRule.id });
      await admin.db.user_types!.delete({ id: sqlType });
    });

    await test.step("state aliases and rules shared with state cannot be managed", async () => {
      const [alias] = await admin.sql!(
        `
        INSERT INTO connections (name, type, db_name, db_host, db_port, db_user, db_pass, db_conn)
        SELECT 'State alias', type, db_name, db_host, db_port, db_user, db_pass, db_conn FROM connections WHERE id = $1
        RETURNING id
      `,
        [stateConnection.id],
        { returnType: "rows" },
      );
      if (!alias) throw new Error("State alias not created");
      expect(await owner.db.connections!.find({ id: alias.id })).toEqual([]);
      await expect(
        owner.methods!.startConnection!({ connectionId: alias.id }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.access_control!.insert({
          database_id: stateConfig.id,
          access_control_connections: [{ connection_id: alias.id }],
          dbPermissions: {
            type: "All views/tables",
            allowAllTables: ["select"],
          },
        }),
      ).rejects.toBeTruthy();
      await admin.db.access_control_connections!.insert({
        connection_id: alias.id,
        access_control_id: readerRule.id,
      });
      await expect(
        updateLlmGrants(owner, readerRule.id, "add"),
      ).rejects.toBeTruthy();
      expect(
        await owner.db.access_control!.find({ id: readerRule.id }),
      ).toEqual([]);
      expect(
        await owner.db.access_control!.update(
          { id: readerRule.id },
          { name: "Changed" },
          { returning: "*" },
        ),
      ).toEqual([]);
      expect(
        await owner.db.access_control!.delete(
          { id: readerRule.id },
          { returning: "*" },
        ),
      ).toEqual([]);
      expect(
        await owner.db.access_control_user_types!.delete(
          { access_control_id: readerRule.id },
          { returning: "*" },
        ),
      ).toEqual([]);
      await expect(
        owner.db.access_control_user_types!.insert({
          access_control_id: readerRule.id,
          user_type: "default",
        }),
      ).rejects.toBeTruthy();
      await admin.db.access_control_connections!.delete({
        connection_id: alias.id,
      });
      await admin.sql!("DELETE FROM connections WHERE id = $1", [alias.id]);
    });

    await test.step("workspace grants cannot reference the state database", async () => {
      const workspace = await admin.db.workspaces!.insert(
        {
          name: "State dashboard",
          connection_id: stateConnection.id,
          user_id: admin.auth.user!.id,
          published: true,
        },
        { returning: "*" },
      );
      const ruleCount = await admin.db.access_control!.count();
      const linkCount = await admin.db.access_control_connections!.count();
      await expect(
        owner.db.access_control!.update(
          { id: readerRule.id },
          {
            dbsPermissions: {
              viewPublishedWorkspaces: { workspaceIds: [workspace.id] },
            },
          },
        ),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.access_control!.insert({
          database_id: readerRule.database_id,
          access_control_connections: [{ connection_id: connection.id }],
          dbPermissions: {
            type: "All views/tables",
            allowAllTables: ["select"],
          },
          dbsPermissions: {
            viewPublishedWorkspaces: { workspaceIds: [workspace.id] },
          },
        }),
      ).rejects.toBeTruthy();
      expect(await admin.db.access_control!.count()).toBe(ruleCount);
      expect(await admin.db.access_control_connections!.count()).toBe(
        linkCount,
      );
      const businessWorkspace = await owner.db.workspaces!.insert(
        {
          connection_id: connection.id,
          name: "Business dashboard",
          user_id: ownerId,
          published: true,
        },
        { returning: "*" },
      );
      const workspaceRule = await owner.db.access_control!.insert(
        {
          database_id: readerRule.database_id,
          access_control_connections: [{ connection_id: connection.id }],
          dbPermissions: {
            type: "All views/tables",
            allowAllTables: ["select"],
          },
          dbsPermissions: {
            viewPublishedWorkspaces: { workspaceIds: [businessWorkspace.id] },
          },
        },
        { returning: "*" },
      );
      expect(workspaceRule.dbsPermissions).toEqual({
        viewPublishedWorkspaces: { workspaceIds: [businessWorkspace.id] },
      });
      await owner.db.access_control!.delete({ id: workspaceRule.id });
      const businessWindow = await owner.db.windows!.insert(
        {
          workspace_id: businessWorkspace.id,
          user_id: ownerId,
          type: "table",
          table_name: "records",
        },
        { returning: "*" },
      );
      expect(
        await owner.db.windows!.update(
          { id: businessWindow.id },
          { name: "Updated business table" },
          { returning: "*" },
        ),
      ).toHaveLength(1);
      await expect(
        owner.db.workspaces!.insert({
          connection_id: stateConnection.id,
          name: "Forged state dashboard",
          user_id: ownerId,
        }),
      ).rejects.toBeTruthy();
      await expect(
        owner.db.workspaces!.update(
          { id: businessWorkspace.id },
          { connection_id: stateConnection.id },
        ),
      ).rejects.toBeTruthy();
      await owner.db
        .windows!.update(
          { id: businessWindow.id },
          { workspace_id: workspace.id },
        )
        .catch(() => undefined);
      expect(
        await admin.sql!(
          "SELECT workspace_id FROM windows WHERE id = $1",
          [businessWindow.id],
          { returnType: "value" },
        ),
      ).toBe(businessWorkspace.id);
      await owner.db.windows!.delete({ id: businessWindow.id });
      await owner.db.workspaces!.delete({ id: businessWorkspace.id });
      await admin.db.workspaces!.delete({ id: workspace.id });
    });

    await test.step("signup cannot assign managed administrative identities", async () => {
      for (const type of ["admin", "public", "connection_admin"] as const) {
        await expect(
          admin.db.database_configs!.update(
            { id: stateConfig.id },
            { auth_created_user_type: type },
          ),
        ).rejects.toBeTruthy();
      }
    });

    await test.step("one connection opens directly and business admins can edit users and rules", async () => {
      const context = await browser.newContext({
        storageState: deployment.storageStateAs("owner"),
      });
      const page = await context.newPage();
      await page.goto(`${deployment.endpoint}/connections`);
      await expect(page).toHaveURL(deployment.dashboardUrl);
      await page.goto(
        `${deployment.endpoint}/connection-config/${connection.url_path}?section=access_control`,
      );
      await page.getByTestId("config.ac").click();
      await expect(page.getByTestId("config.ac.create")).toBeVisible();
      await owner.db.user_types!.insert({ id: customType });
      await page.getByTestId("config.ac.create").click();
      await page.getByTestId("config.ac.edit.user").click();
      await page
        .getByRole("option")
        .getByText(customType, { exact: true })
        .click();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page
        .getByTestId("config.ac.edit.type")
        .getByRole("button", { name: "All views/tables", exact: true })
        .click();
      await page.getByTestId("selectRule").click();
      await page.getByTestId("AskLLMAccessControl").click();
      await page.getByTestId("AskLLMAccessControl.AllowAll").click();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByTestId("config.ac.save").click();
      await expect(page.getByTestId("config.ac.edit.user")).toBeHidden();
      const createdRule = await owner.db.access_control!.findOne({
        $existsJoined: { access_control_user_types: { user_type: customType } },
      });
      expect(createdRule?.dbPermissions).toEqual({
        type: "All views/tables",
        allowAllTables: ["select"],
      });
      expect(await readRuleWithLlmGrants(createdRule!.id)).toMatchObject(
        allowedLlmGrants,
      );
      await owner.db.access_control!.delete({ id: createdRule!.id });
      await owner.db.user_types!.delete({ id: customType });
      await page
        .locator(".ExistingAccessRules_Item")
        .filter({ hasText: "app_reader" })
        .click();
      await expect(page.getByTestId("config.ac.edit.user")).toBeVisible();
      await expect(
        page.getByTestId("config.ac.edit.type").getByText("Run SQL"),
      ).toHaveCount(0);
      await page.getByTestId("AskLLMAccessControl").click();
      await page.getByTestId("AskLLMAccessControl.AllowAll").click();
      await page
        .getByTestId("AskLLMAccessControl.budgetUsd")
        .locator("input")
        .fill("3");
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByTestId("config.ac.save").click();
      await expect
        .poll(() => readRuleWithLlmGrants(readerRule.id))
        .toMatchObject({
          ...allowedLlmGrants,
          llm_budget: { amount_usd: 3, interval: "1 day" },
        });
      await expect(page.getByTestId("config.ac.edit.user")).toBeHidden();
      await page
        .locator(".ExistingAccessRules_Item")
        .filter({ hasText: "app_reader" })
        .click();
      await page.getByTestId("AskLLMAccessControl").click();
      await page.getByRole("button", { name: "Disable", exact: true }).click();
      await page.getByRole("button", { name: "Done", exact: true }).click();
      await page.getByTestId("config.ac.save").click();
      await expect
        .poll(() => readRuleWithLlmGrants(readerRule.id))
        .toMatchObject({
          access_control_llm_credentials: [],
          access_control_llm_prompts: [],
        });
      await expect(page.getByTestId("config.ac.edit.user")).toBeHidden();
      await page
        .locator(".ExistingAccessRules_Item")
        .filter({ hasText: "app_editor" })
        .click();
      await test.step("reordering user types does not enable Save", async () => {
        await page.getByTestId("config.ac.edit.user").click();
        const editor = page
          .getByRole("option")
          .getByText(editorType, { exact: true });
        await editor.click();
        await editor.click();
        await page.getByTestId("SmartSelect.Done").click();
        await expect(page.getByTestId("config.ac.save")).toHaveAttribute(
          "title",
          "Nothing to update",
        );
      });
      await page.getByTestId("AskLLMAccessControl").click();
      await page
        .getByTestId("AskLLMAccessControl.budgetUsd")
        .locator("input")
        .fill("4");
      await page.getByRole("button", { name: "Done", exact: true }).click();
      /* A budget edit in an open tab must preserve a grant revocation. */
      await updateLlmGrants(admin, ownerRule.id, "remove");
      await page.getByTestId("config.ac.save").click();
      await expect
        .poll(() => readRuleWithLlmGrants(ownerRule.id))
        .toMatchObject({
          access_control_llm_credentials: [],
          access_control_llm_prompts: [],
          llm_budget: { amount_usd: 4, interval: "1 day" },
        });
      await updateLlmGrants(admin, ownerRule.id, "add");
      await page.goto(`${deployment.endpoint}/users`);
      await expect(
        page.getByText("owner", { exact: true }).first(),
      ).toBeVisible();
      await context.close();

      const readerContext = await browser.newContext({
        storageState: deployment.storageStateAs("reader"),
      });
      const readerPage = await readerContext.newPage();
      await readerPage.goto(`${deployment.endpoint}/connections`);
      await expect(readerPage).toHaveURL(deployment.dashboardUrl);
      await readerContext.close();
    });

    await test.step("type changes revoke cached access and preserve function filter semantics", async () => {
      const reader = await deployment.connectProjectAs("reader");
      expect(reader.auth.user!.type).toBe(readerType);
      expect(reader.methods?.addRecord).toBeUndefined();
      await owner.db.users!.update({ id: readerId }, { type: editorType });
      await expect
        .poll(
          () =>
            reader.db.records?.count?.().then(
              () => true,
              () => false,
            ) ?? false,
        )
        .toBe(false);
      const editor = await deployment.connectProjectAs("reader");
      expect(editor.auth.user!.type).toBe(editorType);
      expect(
        await editor.methods!.addRecord!({ value: "Written by editor" }),
      ).toBe(editorType);
      const updatedState = await deployment.connectStateAs("reader");
      expect(updatedState.auth.user!.type).toBe(editorType);
      await owner.db.users!.update({ id: readerId }, { type: "default" });
      await expect
        .poll(
          () =>
            editor.db.records?.count?.().then(
              () => true,
              () => false,
            ) ?? false,
        )
        .toBe(false);
      const revoked = await deployment.connectStateAs("reader");
      expect(await revoked.db.connections!.count()).toBe(0);
      await expect(
        revoked.methods!.startConnection!({ connectionId: connection.id }),
      ).rejects.toBeTruthy();
    });

    await test.step("removing a type's rule revokes its live connections", async () => {
      const reader = await deployment.connectProjectAs("rule-reader");
      const state = await deployment.connectStateAs("rule-reader");
      const removedGrants = await owner.db.access_control_user_types!.delete(
        { access_control_id: readerRule.id, user_type: readerType },
        { returning: "*" },
      );
      expect(removedGrants).toHaveLength(1);
      await expect
        .poll(
          () =>
            reader.db.records?.count?.().then(
              () => true,
              () => false,
            ) ?? false,
        )
        .toBe(false);
      await expect
        .poll(() => state.db.connections!.count().catch(() => 0))
        .toBe(0);
      const revoked = await deployment.connectStateAs("rule-reader");
      expect(await revoked.db.connections!.count()).toBe(0);
      await expect(
        revoked.methods!.startConnection!({ connectionId: connection.id }),
      ).rejects.toBeTruthy();
    });

    await test.step("delegated authority is revoked when an admin becomes an ordinary user", async () => {
      await owner.db
        .users!.update({ id: ownerId }, { type: "default" })
        .catch(() => undefined);
      await expect
        .poll(
          async () => (await admin.db.users!.findOne({ id: ownerId }))!.type,
        )
        .toBe("default");
      await expect
        .poll(() => owner.db.user_types!.count().catch(() => 0))
        .toBeLessThanOrEqual(1);
      const demoted = await deployment.connectStateAs("owner");
      expect(demoted.db.user_types).not.toHaveProperty("insert");
      expect(demoted.db.users).not.toHaveProperty("insert");
      expect(demoted.db.access_control ?? {}).not.toHaveProperty("insert");
      expect(demoted.db.agentic_workflows).not.toHaveProperty("insert");
    });
  } finally {
    await deployment.dispose();
  }
});

test("business admins can manage a second connection and choose between connections", async ({
  browser,
}) => {
  const deployment = await createBusinessAccessDeployment();
  try {
    const admin = await deployment.connectStateAs("admin");
    const owner = await deployment.connectStateAs("owner");
    const connection = (await owner.db.connections!.findOne({}))!;
    const databaseConfig = (await admin.db.database_configs!.findOne({
      $existsJoined: { connections: { id: connection.id } },
    }))!;
    const secondName = "Sales / Q1? #50% & %2F";
    const [secondConnection] = await admin.sql!(
      `INSERT INTO connections (name, type, db_name, db_host, db_port, db_user, db_pass, db_conn)
       SELECT $2, type, db_name, db_host, db_port, db_user, db_pass, db_conn
       FROM connections WHERE id = $1 RETURNING id, url_path`,
      [connection.id, secondName],
      { returnType: "rows" },
    );
    if (!secondConnection) throw new Error("Business connection not created");
    expect(await owner.db.connections!.count()).toBe(2);
    const secondRule = await owner.db.access_control!.insert(
      {
        database_id: databaseConfig.id,
        access_control_connections: [{ connection_id: secondConnection.id }],
        dbPermissions: {
          type: "All views/tables",
          allowAllTables: ["select"],
        },
      },
      { returning: "*" },
    );
    await expect(
      owner.db.access_control_connections!.insert({
        connection_id: connection.id,
        access_control_id: secondRule.id,
      }),
    ).rejects.toBeTruthy();
    const context = await browser.newContext({
      storageState: deployment.storageStateAs("owner"),
    });
    const page = await context.newPage();
    await page.goto(`${deployment.endpoint}/connections`);
    await expect(page.getByTestId("Connections")).toBeVisible();
    await expect(page).toHaveURL(`${deployment.endpoint}/connections`);
    const secondLink = page.getByRole("link", { name: secondName });
    expect(secondConnection.url_path).toBe("sales-q1-50-2f");
    const secondPath = `/connections/${secondConnection.url_path}`;
    await expect(secondLink).toHaveAttribute("href", secondPath);
    await secondLink.click();
    await expect(page).toHaveURL(deployment.endpoint + secondPath);
    await page.reload();
    await expect(page.getByTestId("dashboard.menu")).toBeVisible();
    await expect(
      admin.db.connections!.update(
        { id: secondConnection.id },
        { name: connection.name },
      ),
    ).rejects.toMatchObject({ code: "23505" });

    await test.step("user types and published workspace tables are scoped to this connection", async () => {
      const ownerId = owner.auth.user?.id;
      if (!ownerId) {
        throw new Error("Missing workspace owner");
      }
      /* Both connections start with the same CLI rules. Free the reader on just this one. */
      const secondConnectionFilter = {
        $existsJoined: {
          path: ["access_control", "access_control_connections"],
          filter: { connection_id: secondConnection.id },
        },
      };
      await owner.db.access_control_user_types!.delete({
        ...secondConnectionFilter,
        user_type: readerType,
      });
      const workspace = await owner.db.workspaces!.insert(
        {
          connection_id: secondConnection.id,
          user_id: ownerId,
          published: true,
          name: "Records overview",
        },
        { returning: "*" },
      );
      /* Both windows should grant the aggregate's source field only once. */
      const count = getAggFuncs().find(({ key }) => key === "$count");
      if (!count) {
        throw new Error("Missing COUNT aggregate");
      }
      await owner.db.windows!.insertMany(
        ["First", "Second"].map((name) => ({
          workspace_id: workspace.id,
          user_id: ownerId,
          type: "table" as const,
          table_name: "records",
          name,
          columns: [
            {
              name: "Total",
              show: true,
              computedConfig: {
                funcDef: count,
                column: "value",
                udt_name: "int8",
                tsDataType: "string" as const,
              },
            },
          ],
        })),
      );
      await page.goto(
        `${deployment.endpoint}/connection-config/${secondConnection.url_path}?section=access_control`,
      );
      await page.getByTestId("config.ac").click();
      await page.getByTestId("config.ac.create").click();
      await page.getByTestId("config.ac.edit.user").click();
      await expect(
        page.getByRole("listitem").filter({ hasText: editorType }),
      ).toHaveAttribute("aria-disabled", "true");
      await page
        .getByRole("option")
        .getByText(readerType, { exact: true })
        .click();
      await page.getByTestId("SmartSelect.Done").click();
      await page
        .getByTestId("config.ac.edit.type")
        .getByText("Custom", { exact: true })
        .click();
      await page.getByTestId("config.ac.edit.publishedWorkspaces").click();
      await page.getByRole("option").getByText(workspace.name).click();
      await page.keyboard.press("Escape");
      await page.getByTestId("config.ac.save").click();
      await expect
        .poll(() =>
          owner.db.access_control!.findOne({
            $and: [
              {
                $existsJoined: {
                  access_control_connections: {
                    connection_id: secondConnection.id,
                  },
                },
              },
              {
                $existsJoined: {
                  access_control_user_types: { user_type: readerType },
                },
              },
            ],
          }),
        )
        .toEqual(
          expect.objectContaining({
            dbsPermissions: expect.objectContaining({
              viewPublishedWorkspaces: { workspaceIds: [workspace.id] },
            }),
            dbPermissions: {
              type: "Custom",
              customTables: [
                {
                  tableName: "records",
                  select: { fields: ["value"], filterFields: ["value"] },
                },
              ],
            },
          }),
        );
      await page.goto(deployment.endpoint + secondPath);
    });

    const adminContext = await browser.newContext({
      storageState: deployment.storageStateAs("admin"),
    });
    const editPage = await adminContext.newPage();
    await editPage.goto(
      `${deployment.endpoint}/edit-connection/${secondConnection.id}?from=bookmark#details`,
    );
    await expect(editPage).toHaveURL(
      `${deployment.endpoint}/edit-connection/${secondConnection.url_path}?from=bookmark#details`,
    );
    const nameInput = editPage
      .getByTestId("NewConnectionForm.connectionName")
      .getByRole("textbox");
    await expect(nameInput).toHaveValue(secondName);
    await nameInput.fill("..");
    await editPage.getByTestId("Connection.edit.updateOrCreateConfirm").click();
    await expect(editPage).toHaveURL(deployment.endpoint + secondPath);
    await expect(editPage.getByTestId("dashboard.menu")).toBeVisible();
    const configPage = (slug: string) =>
      `${deployment.endpoint}/connection-config/${slug}?section=API`;
    await editPage.goto(configPage(secondConnection.url_path));
    const slugInput = editPage.locator("input#url_path");
    await slugInput.fill("custom-sales");
    await expect(editPage).toHaveURL(configPage("custom-sales"));
    await expect(slugInput).toHaveValue("custom-sales");
    await expect(page).toHaveURL(
      `${deployment.endpoint}/connections/custom-sales`,
    );
    await expect(page.getByTestId("dashboard.menu")).toBeVisible();
    await slugInput.fill("");
    await expect(editPage).toHaveURL(configPage("connection"));
    await expect(slugInput).toHaveValue("connection");
    await context.close();

    await editPage.goto(`${deployment.endpoint}/edit-connection/connection`);
    await editPage.getByRole("button", { name: "Clone", exact: true }).click();
    await nameInput.fill("Sales copy");
    await editPage.getByTestId("Connection.edit.updateOrCreateConfirm").click();
    await expect(editPage).toHaveURL(
      `${deployment.endpoint}/connections/sales-copy`,
    );
    await expect(editPage.getByTestId("dashboard.menu")).toBeVisible();
    const regenerateSlug = (name: string) =>
      admin.db.connections!.update(
        { id: secondConnection.id },
        { name, url_path: "" },
        { multi: false, returning: { url_path: 1 } },
      );
    expect(await regenerateSlug(connection.name.toUpperCase())).toEqual({
      url_path: `${connection.url_path}-2`,
    });
    expect(await regenerateSlug("東京")).toEqual({ url_path: "connection" });
    const slugWithUuid = `sales-${connection.id}`;
    expect(await regenerateSlug(slugWithUuid)).toEqual({
      url_path: slugWithUuid,
    });
    await expect(
      admin.db.connections!.update(
        { id: secondConnection.id },
        { url_path: connection.id },
      ),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await regenerateSlug(connection.id)).toEqual({
      url_path: `${connection.id}-2`,
    });
    expect(await regenerateSlug(secondConnection.id)).toEqual({
      url_path: secondConnection.id,
    });
    await editPage.goto(configPage(secondConnection.id));
    await expect(slugInput).toHaveValue(secondConnection.id);
    await expect(editPage).toHaveURL(configPage(secondConnection.id));
    await adminContext.close();
  } finally {
    await deployment.dispose();
  }
});

const createBusinessAccessDeployment = ({
  separateProjectCluster = false,
} = {}) => {
  const config = {
    id: "business-access",
    databaseConfig: { rest_api_enabled: true },
    userTypes: {
      app_reader: { description: "Read records" },
      app_editor: { description: "Edit records" },
    },
    tableConfig: {
      records: { columns: { id: "serial PRIMARY KEY", value: "text" } },
    },
    accessControl: [
      {
        userTypes: [readerType],
        dbPermissions: {
          type: "Custom",
          customTables: [{ tableName: "records", select: { fields: "*" } }],
        },
        dbsPermissions: { createWorkspaces: true },
      },
      {
        userTypes: [editorType, "connection_admin"],
        dbPermissions: {
          type: "All views/tables",
          allowAllTables: ["select", "insert", "update", "delete"],
        },
        dbsPermissions: { createWorkspaces: true },
      },
    ],
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(config);
  const serverPath = resolve(__dirname, "../../../server/dist/server/src");
  const workflowPath = join(
    serverPath,
    "McpHub/ProstglesMcpHub/ProstglesMCPServers/Prostgles/agenticWorkflow",
  );
  /* Call the real proxy without starting a container. */
  const proxyPath = join(
    serverPath,
    "McpHub/DockerSandbox/dockerMCPServerProxy",
  );
  appendFileSync(
    join(configPath, "index.js"),
    `
    const { randomUUID } = require("node:crypto");
    const state = require(${JSON.stringify(join(serverPath, "init/startProstgles"))});
    const { getOrCreateDockerMCPServerProxy } = require(${JSON.stringify(join(proxyPath, "dockerMCPServerProxy"))});
    const { dockerContainerAuthRegistry } = require(${JSON.stringify(join(proxyPath, "dockerContainerAuthRegistry"))});
    const getWorkflowSdk = {
      inputSchema: { connectionId: "string" },
      run: async ({ connectionId }, { user }) => {
        const { getOrchestrationContainerFiles } = require(${JSON.stringify(join(workflowPath, "runtimeSetup/getOrchestrationContainerFiles"))});
        const { WORKFLOW_SDK_FILE_NAME } = require(${JSON.stringify(join(workflowPath, "runtimeSdk/workflowConstants"))});
        const files = await getOrchestrationContainerFiles({
          dbs: state.statePrgl.db, userId: user.id, connection_id: connectionId,
          workflowTs: "", tableSchemaOpts: { type: "generic" }, package_dependencies: undefined,
        });
        return files[WORKFLOW_SDK_FILE_NAME];
      },
    };
    module.exports.functions = {
      editors: {
        userFilter: { type: "app_editor" },
        functions: { addRecord: {
          inputSchema: { value: "string" },
          run: async ({ value }, { dbo, user }) => {
            await dbo.records.insert({ value });
            return user.type;
          }
        } }
      },
      proxyUsers: {
        userFilter: { type: { $in: [${JSON.stringify(readerType)}, "connection_admin"] } },
        functions: { getWorkflowSdk, checkMcpProxyGrant: {
          inputSchema: { chatId: "integer", server_name: "string", tool_name: "string" },
          run: async ({ chatId, server_name, tool_name }, { user }) => {
            const chat = await state.statePrgl.db.llm_chats.findOne({ id: chatId, user_id: user.id });
            if (!chat) {
              throw new Error("Missing proxy test chat");
            }
            const proxy = await getOrCreateDockerMCPServerProxy();
            const secret = randomUUID();
            return dockerContainerAuthRegistry.runContainerWithAuth({
              user, secret, sid_token: "test", timestamp: new Date(), jobRunId: undefined,
              mcpToolsScope: { chat, messageId: undefined },
            }, async () => {
              const route = [secret, server_name, tool_name].map(encodeURIComponent).join("/");
              const response = await fetch(proxy.getBaseUrl("bridge") + "/mcp-proxy/" + route, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(server_name === ${JSON.stringify(WEBDEV_SERVER_NAME)} ? { filePaths: [] } : { url: "https://example.test" }),
                signal: AbortSignal.timeout(10000),
              });
              return { status: response.status, body: await response.json() };
            });
          },
        } }
      },
    };
  `,
  );
  return createTestDeployment({
    projectRole: "owner",
    separateProjectCluster,
    configPath,
    configId: config.id,
    users: [
      { key: "admin", type: "admin" },
      { key: "owner", type: "connection_admin" },
      { key: "reader", type: readerType },
      { key: "rule-reader", type: readerType },
      { key: "outsider" },
    ],
    logPath: test.info().outputPath("business-access.log"),
  });
};
