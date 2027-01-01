import { DEFAULT_WEB_FETCH_TIMEOUT_MS } from "@common/mcp/web.mcp.schema";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { MCP_CLIENT_INFO } from "@src/McpHub/AnthropicMcpHub/McpTypes";
import { playwrightMcpConfig } from "@src/McpHub/DefaultMCPServers/playwrightMcp";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ProstglesMcpServerTool } from "../../../ProstglesMCPServerTypes";
import type { WebMcpDefinition } from "../Web.mcp";
import { parseWebUrl } from "../checkConfigAccess";
import { fetchWithAccessCheck } from "../fetchWithAccessCheck";
import { getWebContentSlicer } from "../getWebContentSlicer";
import {
  isTextContentType,
  MAX_WEB_RESPONSE_MIB,
  readSnapshotDownload,
} from "../readWebResponse";
import { startWebProxy } from "../startWebProxy";
import { getWebDocumentText } from "./getDocumentText.tool";

const MAX_ACTIVE_SNAPSHOT_BROWSERS = 2;
const BROWSER_SNAPSHOT_TIMEOUT_MS = 30_000;
let activeSnapshotBrowsers = 0;
const snapshotBrowserSlotWaiters = new Set<() => void>();

export const getSnapshotTool = (async (
  { url, ...sliceOptions },
  _: unknown,
  config,
) => {
  const target = parseWebUrl(url);
  const sliceContent = getWebContentSlicer("get_snapshot", sliceOptions);
  const snapshot = await captureBrowserSnapshot(target, config);
  if (snapshot !== undefined) return sliceContent(snapshot);

  /* Attachments can leave Chromium on about:blank. Use the download's own media type. */
  const content = await fetchWithAccessCheck(url, config, readSnapshotDownload);
  return sliceContent(
    typeof content === "string" ? content : await getWebDocumentText(content),
  );
}) satisfies ProstglesMcpServerTool<WebMcpDefinition, "get_snapshot">;

const withTempDir = async () => {
  const outputDir = await mkdtemp(join(tmpdir(), "prostgles-web-snapshot-"));

  return {
    outputDir,
    [Symbol.asyncDispose]: async () => {
      await rm(outputDir, { recursive: true, force: true });
    },
  };
};

const captureBrowserSnapshot = async (
  target: URL,
  config: Parameters<typeof startWebProxy>[0],
) => {
  using _slot = await acquireSnapshotBrowserSlot();
  await using proxy = await startWebProxy(config);
  await using tempDir = await withTempDir();
  const signal = AbortSignal.timeout(BROWSER_SNAPSHOT_TIMEOUT_MS);
  const { outputDir } = tempDir;
  try {
    const configPath = join(outputDir, "playwright.json");
    await writeFile(
      configPath,
      JSON.stringify({
        browser: {
          isolated: true,
          launchOptions: {
            headless: true,
            chromiumSandbox: true,
            args: [
              "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
              "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
              "--disable-http2",
              "--disable-quic",
            ],
          },
          contextOptions: { acceptDownloads: false, serviceWorkers: "block" },
        },
        outputDir,
      }),
      { signal },
    );
    const client = new Client(MCP_CLIENT_INFO);
    const transport = new StdioClientTransport({
      ...playwrightMcpConfig,
      args: [
        "-y",
        ...playwrightMcpConfig.args,
        "--config",
        configPath,
        "--proxy-server",
        proxy.url,
        "--proxy-bypass",
        "<-loopback>",
        "--timeout-navigation",
        String(DEFAULT_WEB_FETCH_TIMEOUT_MS),
      ],
      stderr: "ignore",
    });
    /* The SDK also starts closing the transport if initialization fails. */
    const closeTransport = transport.close.bind(transport);
    let closing: Promise<void> | undefined;
    transport.close = () => (closing ??= closeTransport());
    await using _browser = { [Symbol.asyncDispose]: () => transport.close() };

    const callBrowserTool = async (
      name: string,
      args?: Record<string, unknown>,
    ) => {
      const result = await client
        .request(
          { method: "tools/call", params: { name, arguments: args } },
          CallToolResultSchema,
          { signal },
        )
        .finally(() => {
          if (proxy.responseLimitExceeded) {
            throw new Error(
              `Web MCP snapshot exceeds ${MAX_WEB_RESPONSE_MIB} MiB`,
            );
          }
        });
      const text = result.content
        .flatMap((item) => (item.type === "text" ? [item.text] : []))
        .join("\n");
      if (result.isError) throw new Error(`Failed to get snapshot: ${text}`);
      return text;
    };
    await client.connect(transport, { signal });
    await callBrowserTool("browser_navigate", { url: target.href });
    const jsonResult = await callBrowserTool("browser_evaluate", {
      function:
        "() => location.href === 'about:blank' ? '' : document.contentType",
      format: "json",
    });
    const contentType = readBrowserContentType(jsonResult);
    if (isTextContentType(contentType)) {
      return await callBrowserTool("browser_snapshot");
    }
  } catch (error) {
    if (signal.aborted && !proxy.responseLimitExceeded) {
      throw new Error(
        `Web MCP browser snapshot timed out after ${BROWSER_SNAPSHOT_TIMEOUT_MS / 1000}s`,
        { cause: error },
      );
    }
    throw error;
  }
};

const acquireSnapshotBrowserSlot = async () => {
  if (activeSnapshotBrowsers < MAX_ACTIVE_SNAPSHOT_BROWSERS) {
    activeSnapshotBrowsers++;
  } else {
    await new Promise<void>((resume, reject) => {
      const resumeWithSlot = () => {
        clearTimeout(waitTimeout);
        resume();
      };
      const waitTimeout = setTimeout(() => {
        snapshotBrowserSlotWaiters.delete(resumeWithSlot);
        reject(
          new Error(
            `Web MCP snapshot timed out waiting ${BROWSER_SNAPSHOT_TIMEOUT_MS / 1000}s for a browser slot`,
          ),
        );
      }, BROWSER_SNAPSHOT_TIMEOUT_MS);
      snapshotBrowserSlotWaiters.add(resumeWithSlot);
    });
  }
  return {
    [Symbol.dispose]: () => {
      const [nextSnapshot] = snapshotBrowserSlotWaiters;
      if (!nextSnapshot) {
        activeSnapshotBrowsers--;
        return;
      }
      /* Hand the slot directly to the oldest waiting call. */
      snapshotBrowserSlotWaiters.delete(nextSnapshot);
      nextSnapshot();
    },
  };
};

const readBrowserContentType = (evaluateResult: string) => {
  const section = evaluateResult
    .split("### Result")[1]
    ?.split(/\n### /)[0]
    ?.trim();
  try {
    const contentType: unknown = JSON.parse(section ?? evaluateResult);
    if (typeof contentType !== "string") {
      throw new Error("Expected a JSON string");
    }
    return contentType.trim().toLowerCase();
  } catch (error) {
    throw new Error("Failed to read content type from Playwright MCP", {
      cause: error,
    });
  }
};
