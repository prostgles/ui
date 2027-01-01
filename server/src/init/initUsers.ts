import { USER_TYPES } from "@common/authTypesAndConstants";
import { envNames } from "@common/envNames";
import {
  ELECTRON_USER_AGENT,
  PASSWORDLESS_ADMIN_USERNAME,
} from "@common/OAuthUtils";
import { YEAR } from "@common/utils";
import type { DBS } from "..";
import { makeSession } from "../authConfig/sessionUtils";
import { getElectronConfig } from "../electronConfig";
import { adminPassword, adminUsername } from "../envVars";
import { getPasswordHash } from "@src/authConfig/authUtils";

export const passwordlessAdminEnabled = !adminUsername || !adminPassword;
export const activePasswordlessAdminFilter = {
  username: PASSWORDLESS_ADMIN_USERNAME,
  status: "active",
  passwordless_admin: true,
} as const;

export const getPasswordlessAdmin = async (
  db: DBS | Omit<DBS, "tx" | "sql">,
) => {
  if (passwordlessAdminEnabled) {
    return await db.users.findOne(activePasswordlessAdminFilter);
  }
  return undefined;
};

export const initUsers = async (db: DBS) => {
  if (passwordlessAdminEnabled) {
    /* Only a fresh installation can bootstrap a passwordless admin. */
    if (!(await db.users.count({ type: USER_TYPES.ADMIN }))) {
      console.warn(
        `${envNames.adminUsername} or ${envNames.adminPassword} missing. Creating a passwordless admin user: ${PASSWORDLESS_ADMIN_USERNAME}`,
      );
      await db.users.insert({
        ...activePasswordlessAdminFilter,
        password: "",
        type: USER_TYPES.ADMIN,
      });
    }
  } else {
    await initConfiguredAdmin(db);
  }

  const electron = getElectronConfig();
  if (electron?.isElectron) {
    const user = await getPasswordlessAdmin(db);
    if (!user) {
      throw `Unexpected: Electron passwordless_admin misssing`;
    }
    await db.sessions.delete({});
    await makeSession(
      user,
      {
        ip_address: "::1",
        user_agent: ELECTRON_USER_AGENT,
        type: "web",
        sid: electron.sidConfig.electronSid,
      },
      db,
      Date.now() + 10 * YEAR,
    );
  }
};

const initConfiguredAdmin = async (db: DBS) => {
  const existing = await db.users.findOne({ username: adminUsername });
  const passwordless = await db.users.findOne(activePasswordlessAdminFilter);
  if (!passwordless) {
    if (!existing) {
      await db.users.insert({
        username: adminUsername,
        password: adminPassword,
        type: USER_TYPES.ADMIN,
        passwordless_admin: false,
      });
    }
    return;
  }

  /* Preserve ownership when upgrading the legacy admin. Never overwrite an existing account. */
  await db.tx(async (tx) => {
    const filter = { id: passwordless.id };
    await tx.sessions.delete({ user_id: passwordless.id });
    if (existing && existing.id !== passwordless.id) {
      if (existing.type !== USER_TYPES.ADMIN || existing.status !== "active") {
        throw new Error(
          `${envNames.adminUsername} must identify an active admin`,
        );
      }
      await tx.users.update(filter, { status: "disabled" });
      return;
    }
    await tx.users.update(filter, {
      username: adminUsername,
      password: getPasswordHash(passwordless, adminPassword),
      passwordless_admin: false,
    });
  });
};
