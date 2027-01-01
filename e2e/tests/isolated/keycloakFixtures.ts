import { getFreePort } from "@src/utils/isPortFree";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { ROOT_DIR } from "../svgScreenshots/utils/constants";
import { expect, test as base } from "./fixtures";

export { expect };

const imageName = "mcp-keycloak";
const buildTimeout = 10 * 60_000;
const startupTimeout = 2 * 60_000;

type Keycloak = { keycloakOrigin: string; mcpOrigin: string };

export const test = base.extend<{}, { keycloak: Keycloak }>({
  keycloak: [
    async ({ playwright }, use) => {
      execFileSync(
        "docker",
        ["build", "-t", imageName, "./e2e/tests/testAskLLM/mockRemoteMcp"],
        { cwd: ROOT_DIR, stdio: "inherit", timeout: buildTimeout },
      );
      const containerName = `mcp-keycloak-e2e-${randomUUID()}`;
      const [mcpPort, keycloakPort] = await Promise.all([
        getFreePort(),
        getFreePort(),
      ]);
      const mcpOrigin = `http://localhost:${mcpPort}`;
      const keycloakOrigin = `http://localhost:${keycloakPort}`;
      execFileSync("docker", [
        "run",
        "--detach",
        "--rm",
        "--name",
        containerName,
        "-p",
        `127.0.0.1:${keycloakPort}:8080`,
        "-p",
        `127.0.0.1:${mcpPort}:3000`,
        "-e",
        `MCP_ORIGIN=${mcpOrigin}`,
        "-e",
        `KC_HOSTNAME=${keycloakOrigin}`,
        imageName,
      ]);
      try {
        const request = await playwright.request.newContext();
        try {
          await expect(async () => {
            const [mcp, keycloak] = await Promise.all([
              request.get(
                `${mcpOrigin}/.well-known/oauth-protected-resource/mcp`,
              ),
              request.get(
                `${keycloakOrigin}/.well-known/oauth-authorization-server/realms/mcp`,
              ),
            ]);
            expect(mcp.status()).toBe(200);
            expect(keycloak.status()).toBe(200);
          }).toPass({
            timeout: startupTimeout,
            intervals: [500, 1_000, 2_000],
          });
        } finally {
          await request.dispose();
        }
        await use({ mcpOrigin, keycloakOrigin });
      } finally {
        execFileSync("docker", ["rm", "-f", containerName], {
          stdio: "ignore",
        });
      }
    },
    { scope: "worker", timeout: buildTimeout + startupTimeout + 30_000 },
  ],
});
