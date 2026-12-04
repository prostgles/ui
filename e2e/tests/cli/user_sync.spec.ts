import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import pgPromise from "../../../server/node_modules/pg-promise";
import {
  createTestDeployment,
  type TestDeploymentClient,
} from "../../../server/dist/server/src/testing";
import type { SchemaConfig } from "../../../server/dist/server/src/schemaConfig";
import { getConnectionPaths } from "../../../common/utils";
import { test, expect } from "../utils/fixtures";
import { createConfigTestProject } from "../utils/createConfigTestProject";

test("CLI user sync creates lookup foreign keys, syncs project roles and reapplies default columns on reload", async () => {
  const config = {
    id: "default-sync-users",
    databaseConfig: { sync_users: true },
    userTypes: { project_reader: { description: "Project reader" } },
    accessControl: [
      {
        userTypes: ["project_reader"],
        dbPermissions: { type: "All views/tables", allowAllTables: ["select"] },
      },
    ],
    jobs: { definitions: {} },
    audit: { tableName: "audit_log", tables: { records: 1 } },
    tableConfig: {
      records: {
        columns: {
          id: "integer PRIMARY KEY",
          reader_type: "text REFERENCES user_types(id) ON DELETE CASCADE",
          reviewer_type: "text REFERENCES user_types(id)",
        },
      },
    },
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(config);
  const deployment = await createTestDeployment({
    configId: config.id,
    configPath,
    logPath: test.info().outputPath("default-sync-users.log"),
    seed: async ({ projectDatabase, stateDatabase }) => {
      const { rows } = await projectDatabase.query(
        "SELECT * FROM users WHERE username = 'admin'",
      );
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        type: "admin",
        status: "active",
        has_2fa_enabled: false,
      });
      for (const secret of [
        "password",
        "2fa",
        "registration",
        "auth_provider_profile",
      ]) {
        expect(rows[0]).not.toHaveProperty(secret);
      }
      const foreignKey = await projectDatabase.query(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
         WHERE conrelid = 'prostgles_jobs'::regclass AND confrelid = 'users'::regclass`,
      );
      expect(foreignKey.rows).toEqual([
        { definition: "FOREIGN KEY (user_id) REFERENCES users(id)" },
      ]);
      const userForeignKeys = await projectDatabase.query(
        `SELECT pg_get_constraintdef(oid) AS definition FROM pg_constraint
         WHERE conrelid = 'users'::regclass AND contype = 'f' ORDER BY conname`,
      );
      expect(userForeignKeys.rows).toEqual([
        { definition: "FOREIGN KEY (status) REFERENCES user_statuses(id)" },
        { definition: "FOREIGN KEY (type) REFERENCES user_types(id)" },
      ]);
      await stateDatabase.query(
        "INSERT INTO user_statuses (id) VALUES ('archived')",
      );
      const archivedStatus = async () =>
        (
          await projectDatabase.query(
            "SELECT id FROM user_statuses WHERE id = 'archived'",
          )
        ).rows;
      await expect.poll(archivedStatus).toEqual([{ id: "archived" }]);
      await stateDatabase.query(
        "DELETE FROM user_statuses WHERE id = 'archived'",
      );
      await expect.poll(archivedStatus).toEqual([]);
      await stateDatabase.query(
        "INSERT INTO user_types (id) VALUES ('other_project')",
      );
      await stateDatabase.query(
        "UPDATE user_types SET description = 'Updated reader' WHERE id = 'project_reader'",
      );
      const projectRoles = async () =>
        (
          await projectDatabase.query(
            "SELECT id, description FROM user_types WHERE id IN ('project_reader', 'other_project') ORDER BY id",
          )
        ).rows;
      await expect
        .poll(projectRoles)
        .toEqual([{ id: "project_reader", description: "Updated reader" }]);
      await projectDatabase.query(
        `INSERT INTO records (id, reader_type, reviewer_type) VALUES
          (1, 'project_reader', NULL), (3, NULL, 'project_reader')`,
      );
      await stateDatabase.query(
        "DELETE FROM access_control_user_types WHERE user_type = 'project_reader'",
      );
      await stateDatabase.query(
        "UPDATE user_types SET description = 'Former reader' WHERE id = 'project_reader'",
      );
      await expect
        .poll(projectRoles)
        .toEqual([{ id: "project_reader", description: "Former reader" }]);
      await projectDatabase.query(
        "UPDATE records SET reviewer_type = NULL WHERE id = 3",
      );
      await stateDatabase.query(
        "DELETE FROM user_types WHERE id = 'project_reader'",
      );
      await expect.poll(projectRoles).toEqual([]);
      expect(
        (await projectDatabase.query("SELECT id FROM records")).rows,
      ).toEqual([{ id: 3 }]);
      await projectDatabase.query("ALTER TABLE users DROP COLUMN name");
    },
  });
  try {
    const initialProject = await deployment.connectProjectAs("admin");
    expectReadOnlyUsers(initialProject.db.users);
    expectReadOnlyUsers(initialProject.db.user_types);
    expectReadOnlyUsers(initialProject.db.user_statuses);
    const { project } = await deployment.syncSchema();
    expectReadOnlyUsers(project.db.users);
    expect(await project.db.users!.getColumns!()).toContainEqual(
      expect.objectContaining({ name: "name" }),
    );

    await test.step("a custom users config must declare every mandatory column", async () => {
      const incompleteConfig = {
        ...config,
        tableConfig: {
          ...config.tableConfig,
          users: { columns: { id: "uuid PRIMARY KEY" } },
        },
      } satisfies SchemaConfig;
      writeFileSync(
        join(configPath, "index.js"),
        `module.exports = ${JSON.stringify(incompleteConfig)};`,
      );
      await expect(deployment.syncSchema()).rejects.toMatchObject({
        message: expect.stringContaining("last_updated, status"),
      });
    });
  } finally {
    await deployment.dispose();
  }
});

test("the Sync users switch creates the missing users table on a running connection", async ({
  page,
}) => {
  const config = {
    id: "enable-sync-users",
    accessControl: [
      {
        userTypes: ["default"],
        dbPermissions: { type: "All views/tables", allowAllTables: ["select"] },
      },
    ],
  } satisfies SchemaConfig;
  const deployment = await createTestDeployment({
    configId: config.id,
    configPath: createConfigTestProject(config),
    logPath: test.info().outputPath("enable-sync-users.log"),
    users: [{ key: "admin", type: "admin" }, { key: "member" }],
  });
  try {
    const project = await deployment.connectProjectAs("admin");
    expect(project.db.users).toBeUndefined();
    project.disconnect();

    const state = await deployment.connectStateAs("admin");
    const connection = await state.db.connections!.findOne({ name: config.id });
    if (!connection) throw new Error("Test connection missing");
    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    await page.goto(
      deployment.endpoint +
        getConnectionPaths(connection, "access_control").config,
    );
    await page.getByTestId("config.ac").click();
    await page.getByRole("button", { name: "Sync users..." }).click();
    const columns = page.getByRole("list", { name: "User sync columns" });
    await expect(columns).toContainText("id uuid (required)");
    await expect(columns).toContainText("status text (required)");
    await expect(columns).toContainText("last_updated int8 (required)");
    await expect(columns).toContainText("username text");
    await expect(columns).not.toContainText("password");
    await page.getByRole("switch", { name: "Sync users" }).click();
    await expect
      .poll(async () => {
        const reconnected = await deployment.connectProjectAs("admin");
        try {
          return await reconnected.db.users?.findOne?.({ username: "admin" });
        } finally {
          reconnected.disconnect();
        }
      })
      .toMatchObject({ username: "admin", status: "active" });
    await test.step("access changes use the newly enabled sync setting for invitations", async () => {
      await state.db.access_control!.update(
        {
          $existsJoined: {
            access_control_connections: { connection_id: connection.id },
          },
        },
        {
          dbPermissions: {
            type: "Custom",
            customTables: [{ tableName: "users", select: { fields: ["id"] } }],
          },
        },
      );
      state.disconnect();
      await expect(async () => {
        const member = await deployment.connectProjectAs("member");
        try {
          const users = member.tableSchema?.find(
            (table) => table.name === "users",
          );
          expect(
            users?.columns
              .filter((column) => column.select)
              .map(({ name }) => name),
          ).toEqual(["id"]);
        } finally {
          member.disconnect();
        }
      }).toPass({ timeout: 10_000 });
      const admin = await deployment.connectProjectAs("admin");
      expect(admin.methods?.inviteUser).toBeDefined();
    });
  } finally {
    await deployment.dispose();
  }
});

test("CLI user sync reconciles profiles and access without copying credentials", async () => {
  const pgp = pgPromise();
  let projectDatabase!: ReturnType<typeof pgp>;
  let stateDatabase!: ReturnType<typeof pgp>;
  const config = {
    id: "user-sync-e2e",
    databaseConfig: { sync_users: true },
    jobs: { tableName: "sync_jobs", definitions: {} },
    tableConfig: {
      users: {
        columns: {
          id: "uuid PRIMARY KEY",
          username: "text UNIQUE",
          name: "text",
          last_updated: "bigint NOT NULL",
          type: "text",
          status: "text NOT NULL",
          options: "jsonb",
        },
      },
      records: {
        columns: {
          id: "serial PRIMARY KEY",
          user_id: "uuid REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED",
          previous_user_id: "uuid REFERENCES users(id) ON DELETE SET NULL",
        },
      },
    },
    accessControl: [
      {
        userTypes: ["default"],
        dbPermissions: {
          type: "Custom",
          customTables: [{ tableName: "users", select: { fields: "*" } }],
        },
      },
    ],
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(config);
  const deployment = await createTestDeployment({
    configPath,
    configId: config.id,
    logPath: test.info().outputPath("user-sync-server.log"),
    users: [
      { key: "admin", type: "admin" },
      { key: "member" },
      { key: "removed", type: "default" },
      { key: "unreferenced", type: "default" },
      { key: "later", type: "default" },
      { key: "retained", type: "default" },
      { key: "outsider", type: "public" },
    ],
    seed: async ({ projectDatabase: project, stateDatabase: state }) => {
      await test.step("seed can reference synced users immediately", async () => {
        const { rows: users } = await state.query<{ id: string }>(
          "SELECT id FROM users WHERE username IN ('admin', 'member')",
        );
        expect(users).toHaveLength(2);
        await project.query(
          "INSERT INTO records (user_id) SELECT unnest($1::uuid[])",
          [users.map(({ id }) => id)],
        );
        await project.query("DELETE FROM records");
      });
      const getConfig = ({
        host,
        port,
        user,
        password,
        database,
      }: typeof project) => ({ host, port, user, password, database });
      await state.query("INSERT INTO user_types (id) VALUES ('later_access')");
      await state.query(
        "UPDATE users SET type = 'later_access' WHERE username IN ('later', 'retained')",
      );
      projectDatabase = pgp(getConfig(project));
      stateDatabase = pgp(getConfig(state));
    },
  });
  const findProjectUser = (username: string) =>
    projectDatabase.oneOrNone("SELECT * FROM users WHERE username = $1", [
      username,
    ]);
  try {
    const admin = await deployment.connectStateAs("admin");
    await test.step("seeded users can sign in with their user type as password", async () => {
      for (const [username, password] of [
        ["admin", "admin"],
        ["member", "default"],
      ]) {
        const response = await fetch(`${deployment.endpoint}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password }),
          redirect: "manual",
        });
        expect(response.status).toBe(302);
        expect(response.headers.get("set-cookie")).toContain("sid_token=");
        const sessionCount = await stateDatabase.one<{ count: number }>(
          `SELECT count(*)::int AS count FROM sessions
           WHERE user_id = (SELECT id FROM users WHERE username = $1)`,
          [username],
        );
        expect(sessionCount.count).toBe(2);
      }
    });
    const connection = await stateDatabase.one(
      "SELECT id FROM connections WHERE name = $1",
      [config.id],
    );
    const reloadConfig = async (
      syncUsers: boolean,
      userForeignKey?: NonNullable<SchemaConfig["jobs"]>["userForeignKey"],
    ) => {
      writeFileSync(
        join(configPath, "index.js"),
        `module.exports = ${JSON.stringify({
          ...config,
          jobs: { ...config.jobs, userForeignKey },
          databaseConfig: { sync_users: syncUsers },
        })};`,
      );
      await deployment.syncSchema();
    };

    await test.step("CLI true enables user sync", async () => {
      expect(
        (
          await stateDatabase.one(
            "SELECT sync_users FROM database_configs WHERE db_name = $1",
            [deployment.projectDatabaseName],
          )
        ).sync_users,
      ).toBe(false);
      await expect
        .poll(() => findProjectUser("removed"))
        .toMatchObject({ status: "active" });
      const member = await deployment.connectProjectAs("member");
      expect(member.methods?.inviteUser).toBeUndefined();
      const projectAdmin = await deployment.connectProjectAs("admin");
      expectReadOnlyUsers(projectAdmin.db.users);
      expect(projectAdmin.methodSchema?.inviteUser).toMatchObject({
        function_options: { showInTableHeader: ["users"] },
      });
      projectAdmin.disconnect();
      const syncedUsers = member.tableSchema?.find(
        (table) => table.name === "users",
      );
      expect(syncedUsers).toMatchObject({
        label: "Users",
        icon: "Account",
        card: {
          headerColumn: "username",
          subHeaderColumns: ["name", "status"],
          summaryFields: ["email", "type", "created", "registration"],
          layoutSections: [{ items: ["id", "has_2fa_enabled"] }],
        },
        referenceDisplay: {
          columns: [{ name: "username", format: { type: "Avatar" } }],
        },
        columnConfigs: {
          type: { label: "Role" },
          last_updated: { show: false },
          options: { show: false },
        },
      });
      expect(syncedUsers?.columnConfigs).not.toHaveProperty("last_logged_in");
      expect(
        await member.db.users!.findOne!({ username: "removed" }),
      ).toMatchObject({ username: "removed", status: "active" });
      member.disconnect();
    });

    await test.step("profile edits advance last_updated", async () => {
      const before = await stateDatabase.one(
        "SELECT * FROM users WHERE username = 'member'",
      );
      await admin.db.users!.update(
        { id: before.id },
        { options: { theme: "dark" } },
      );
      await expect
        .poll(() => findProjectUser("member"))
        .toMatchObject({ options: { theme: "dark" } });
      expect(
        BigInt((await findProjectUser("member")).last_updated),
      ).toBeGreaterThan(BigInt(before.last_updated));
    });

    await test.step("a referenced user is disabled and deleted on the next sync after its reference is removed", async () => {
      await projectDatabase.none(
        "INSERT INTO records (user_id) SELECT id FROM users WHERE username = 'removed'",
      );
      await admin.db.users!.delete({
        username: { $in: ["removed", "unreferenced"] },
      });
      await expect
        .poll(() => findProjectUser("removed"))
        .toMatchObject({ status: "disabled" });
      await expect.poll(() => findProjectUser("unreferenced")).toBeNull();
      expect(
        await projectDatabase.one("SELECT count(*)::int AS count FROM records"),
      ).toEqual({ count: 1 });
      await projectDatabase.none("DELETE FROM records");
      await stateDatabase.none(
        "UPDATE users SET name = 'Sync after reference removal' WHERE username = 'member'",
      );
      await expect.poll(() => findProjectUser("removed")).toBeNull();
    });

    await test.step("equal timestamps spanning batches do not drop users or later updates", async () => {
      await stateDatabase.none(
        `INSERT INTO users (username, password, type, last_updated)
         SELECT 'bulk-' || user_number, 'test-password', 'default', $1
         FROM generate_series(1, 1001) AS user_number`,
        [Date.now() + 60_000],
      );
      await expect
        .poll(() =>
          projectDatabase.one(
            "SELECT count(*)::int AS count FROM users WHERE username LIKE 'bulk-%'",
          ),
        )
        .toEqual({ count: 1001 });
      await stateDatabase.none(
        "UPDATE users SET name = 'Updated outside the old cursor' WHERE username = 'member'",
      );
      await expect
        .poll(() => findProjectUser("member"))
        .toMatchObject({ name: "Updated outside the old cursor" });
    });

    await test.step("revoking a grant deletes or disables users and restoring it reactivates both", async () => {
      const sibling = await stateDatabase.one<{ id: string }>(
        `INSERT INTO connections (name, type, db_name, db_host, db_port, db_user, db_pass, db_conn)
         SELECT 'Other sync connection', type, db_name, db_host, db_port, db_user, db_pass, db_conn
         FROM connections WHERE id = $1 RETURNING id`,
        [connection.id],
      );
      const rule = await stateDatabase.one<{ id: number }>(
        `INSERT INTO access_control (database_id, "dbPermissions")
         SELECT database_id, "dbPermissions" FROM access_control
         WHERE id IN (SELECT access_control_id FROM access_control_connections WHERE connection_id = $1)
         LIMIT 1 RETURNING id`,
        [connection.id],
      );
      await stateDatabase.none(
        "INSERT INTO access_control_user_types VALUES ($1, 'later_access')",
        [rule.id],
      );
      await stateDatabase.none(
        "INSERT INTO access_control_connections (connection_id, access_control_id) VALUES ($1, $2)",
        [sibling.id, rule.id],
      );
      await expect
        .poll(() => findProjectUser("later"))
        .toMatchObject({ status: "active" });
      const record = await projectDatabase.one<{ id: number }>(
        "INSERT INTO records (previous_user_id) SELECT id FROM users WHERE username = 'later' RETURNING id",
      );
      await projectDatabase.none(
        "INSERT INTO records (user_id) SELECT id FROM users WHERE username = 'retained'",
      );
      await stateDatabase.none(
        "DELETE FROM access_control_connections WHERE access_control_id = $1",
        [rule.id],
      );
      await expect.poll(() => findProjectUser("later")).toBeNull();
      await expect
        .poll(() => findProjectUser("retained"))
        .toMatchObject({ status: "disabled" });
      expect(
        await projectDatabase.one(
          "SELECT previous_user_id FROM records WHERE id = $1",
          [record.id],
        ),
      ).toEqual({ previous_user_id: null });
      await stateDatabase.none(
        "INSERT INTO access_control_connections (connection_id, access_control_id) VALUES ($1, $2)",
        [sibling.id, rule.id],
      );
      await expect
        .poll(() => findProjectUser("later"))
        .toMatchObject({ status: "active" });
      await expect
        .poll(() => findProjectUser("retained"))
        .toMatchObject({ status: "active" });
    });

    await test.step("CLI false overrides persisted true, and re-enabling catches up", async () => {
      await stateDatabase.none(
        "UPDATE database_configs SET sync_users = true WHERE db_name = $1",
        [deployment.projectDatabaseName],
      );
      await reloadConfig(false);
      const unsyncedAdmin = await deployment.connectProjectAs("admin");
      expect(unsyncedAdmin.methods?.inviteUser).toBeUndefined();
      const jobUserColumn = (client: typeof unsyncedAdmin) =>
        client.tableSchema
          ?.find((table) => table.name === config.jobs.tableName)
          ?.columns.find((column) => column.name === "user_id");
      expect(jobUserColumn(unsyncedAdmin)?.udt_name).toBe("text");
      expect(jobUserColumn(unsyncedAdmin)?.references ?? []).toHaveLength(0);
      const memberId = (await findProjectUser("member")).id;
      const job = await projectDatabase.one<{ id: string }>(
        `INSERT INTO sync_jobs (id, job_name, target_row_pkey, params, max_attempts, delay_ms, backoff, user_id)
         VALUES (gen_random_uuid(), 'historical', '{}', '{}', 1, 0, 'fixed', $1)
         RETURNING id`,
        [memberId],
      );
      unsyncedAdmin.disconnect();
      await stateDatabase.none(
        "UPDATE users SET name = 'While disabled' WHERE username = 'member'",
      );
      await new Promise((resolve) => setTimeout(resolve, 2000));
      expect((await findProjectUser("member")).name).toBe(
        "Updated outside the old cursor",
      );
      const missingUserId = "00000000-0000-0000-0000-000000000000";
      const setJobUser = (userId: string) =>
        projectDatabase.none(
          "UPDATE sync_jobs SET user_id = $1 WHERE id = $2",
          [userId, job.id],
        );
      await setJobUser(missingUserId);
      await expect(reloadConfig(true)).rejects.toMatchObject({
        error: expect.stringContaining('jobs.userForeignKey to "NOT VALID"'),
      });
      expect(
        await stateDatabase.oneOrNone(
          "SELECT message FROM alerts WHERE connection_id = $1 AND title = 'Jobs reference missing users' LIMIT 1",
          [connection.id],
        ),
      ).toMatchObject({ message: expect.stringContaining(missingUserId) });
      expect(
        await projectDatabase.one(
          "SELECT user_id, pg_typeof(user_id)::text AS type FROM sync_jobs WHERE id = $1",
          [job.id],
        ),
      ).toEqual({ user_id: missingUserId, type: "text" });
      await reloadConfig(true, "NOT VALID");
      expect(
        await projectDatabase.one(
          "SELECT user_id FROM sync_jobs WHERE id = $1",
          [job.id],
        ),
      ).toEqual({ user_id: missingUserId });
      await expect(
        setJobUser("00000000-0000-0000-0000-000000000001"),
      ).rejects.toMatchObject({
        code: "23503",
      });
      await setJobUser(memberId);
      await reloadConfig(true);
      const syncedAdmin = await deployment.connectProjectAs("admin");
      expect(syncedAdmin.methods?.inviteUser).toBeDefined();
      expect(jobUserColumn(syncedAdmin)).toMatchObject({
        udt_name: "uuid",
        is_nullable: true,
        references: [
          expect.objectContaining({ ftable: "users", fcols: ["id"] }),
        ],
      });
      expect(
        await syncedAdmin.db.sync_jobs!.findOne!({ id: job.id }),
      ).toMatchObject({ user_id: memberId });
      await expect(setJobUser(missingUserId)).rejects.toMatchObject({
        code: "23503",
      });
      syncedAdmin.disconnect();
      await expect
        .poll(() => findProjectUser("member"))
        .toMatchObject({ name: "While disabled" });
    });

    await test.step("sync rejects destination secret columns and preserves their values", async () => {
      await projectDatabase.none(`
        ALTER TABLE users
          ADD COLUMN password text NOT NULL DEFAULT 'local',
          ADD COLUMN "2fa" boolean GENERATED ALWAYS AS (false) STORED,
          ADD COLUMN registration text DEFAULT 'local',
          ADD COLUMN auth_provider_profile jsonb
      `);
      await deployment.syncSchema();
      await expect
        .poll(() => readFileSync(deployment.logPath, "utf8"))
        .toContain(
          "User sync forbids these columns in the destination users table: password, 2fa, registration, auth_provider_profile",
        );
      expect(await findProjectUser("member")).toMatchObject({
        registration: "local",
      });
    });
  } finally {
    pgp.end();
    await deployment.dispose();
  }
});

const expectReadOnlyUsers = (users: TestDeploymentClient["db"]["users"]) => {
  expect(users?.findOne).toBeDefined();
  expect(users?.insert).toBeUndefined();
  expect(users?.update).toBeUndefined();
  expect(users?.delete).toBeUndefined();
};
