import type { DBSSchema } from "./publishUtils";

export const USER_SYNC_FORBIDDEN_COLUMNS = [
  "password",
  "2fa",
  "registration",
  "auth_provider_profile",
] as const satisfies readonly (keyof DBSSchema["users"])[];

/* Keep authentication credentials and arbitrary provider profiles out of app databases. */
export const USER_SYNC_COLUMNS = [
  "id",
  "username",
  "name",
  "email",
  "type",
  "status",
  "created",
  "last_updated",
  "options",
  "auth_provider",
  "auth_provider_user_id",
  "has_2fa_enabled",
] as const satisfies readonly Exclude<
  keyof DBSSchema["users"],
  (typeof USER_SYNC_FORBIDDEN_COLUMNS)[number]
>[];

export const USER_SYNC_REQUIRED_COLUMNS = [
  "id",
  "last_updated",
  "status",
] as const satisfies readonly (typeof USER_SYNC_COLUMNS)[number][];
