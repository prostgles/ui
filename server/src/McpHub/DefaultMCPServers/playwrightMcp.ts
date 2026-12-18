import type { MCPServerInfo } from "@common/mcpUtils";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { McpServerParameters } from "../AnthropicMcpHub/McpTypes";

export const PLAYWRIGHT_SERVER_NAME = "playwright";
export const playwrightMcpConfig = {
  command: "npx",
  args: ["@playwright/mcp@latest"],
  env: {
    PLAYWRIGHT_MCP_SAVE_SESSION: "false",
    PLAYWRIGHT_MCP_SAVE_TRACE: "false",
  },
} satisfies MCPServerInfo;

export const getPlaywrightOutputDirectory = async ({
  server_name,
  args,
  env,
}: Extract<McpServerParameters, { type: "stdio" }>) => {
  if (server_name !== PLAYWRIGHT_SERVER_NAME) return;
  /* Let Playwright own the output when the caller configures it or saves a session. */
  if (
    env?.PLAYWRIGHT_MCP_OUTPUT_DIR ||
    env?.PLAYWRIGHT_MCP_CONFIG ||
    args?.includes("--save-session") ||
    args?.some((arg) => {
      const [option] = arg.split("=", 1);
      return option === "--output-dir" || option === "--config";
    })
  )
    return;

  const outputDir = await mkdtemp(join(tmpdir(), "prostgles-playwright-"));
  let removal: Promise<void> | undefined;
  return {
    env: { PLAYWRIGHT_MCP_OUTPUT_DIR: outputDir },
    remove: () =>
      (removal ??= rm(outputDir, { recursive: true, force: true }).catch(
        (error) => {
          console.error(
            `Failed to remove Playwright output directory ${outputDir}`,
            error,
          );
        },
      )),
  };
};
