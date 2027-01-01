import { envNames } from "../../../common/envNames";
export enum USERS {
  test_user = "test_user",
  default_user = "default_user",
  default_user1 = "default_user1",
  public_user = "public_user",
  new_user = "new_user@example.com",
  new_user1 = "new_user1@example.com",
  free_llm_user1 = "free_llm_user1@example.com",
}
export const TEST_DB_NAME = "Prostgles UI automated tests database";

export const localNoAuthSetup = !!process.env[envNames.devEnv];
export const QUERIES = {
  orders: `CREATE TABLE orders ( id SERIAL PRIMARY KEY, user_id UUID NOT NULL, status TEXT );`,
};

/**
 * TODO: move to self-hosted workers
 */
export const IS_GITHUB_WORKER = process.env.CI === "true";

/* Use Mesa EGL on Linux to keep detailed vector maps responsive in headless Chromium. */
export const vectorMapLaunchArgs =
  process.platform === "linux" ?
    ["--use-angle=gl-egl", "--ignore-gpu-blocklist"]
  : [];

export const demoRestaurantName = "sun cafe";
