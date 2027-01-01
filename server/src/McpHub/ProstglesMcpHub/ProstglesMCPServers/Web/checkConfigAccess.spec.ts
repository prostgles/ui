import { DEFAULT_WEB_FETCH_MAX_LENGTH } from "@common/mcp/web.mcp.schema";
import { strict } from "node:assert";
import type { LookupAddress } from "node:dns";
import dns from "node:dns/promises";
import { once } from "node:events";
import { createServer, request, type RequestListener } from "node:http";
import { test, type TestContext } from "node:test";
import serviceManagerModule = require("@src/ServiceManager/getServiceManager");
import type { RunningServiceInstance } from "@src/ServiceManager/ServiceManagerTypes";
import type { documentsService } from "@src/ServiceManager/services/documents/documents.service";
import { createWebAccessPolicy, parseWebUrl } from "./checkConfigAccess";
import { fetchWithAccessCheck } from "./fetchWithAccessCheck";
import {
  MAX_WEB_RESPONSE_BYTES,
  readSnapshotDownload,
} from "./readWebResponse";
import { startWebProxy } from "./startWebProxy";
import { fetchTool } from "./tools/fetch.tool";
import { getDocumentTextTool } from "./tools/getDocumentText.tool";

type WebConfig = Parameters<typeof createWebAccessPolicy>[0];
const unrestricted = {
  access: { mode: "unrestricted", urls: [] },
} satisfies WebConfig;

void test("Web access matches schemes, host boundaries and ports independently of the path", async ({
  mock,
}) => {
  mock.method(dns, "lookup", () =>
    Promise.resolve([{ address: "8.8.8.8", family: 4 }]),
  );
  const checkAccess = createWebAccessPolicy({
    access: {
      mode: "allow",
      urls: ["https://*.example.test:8443", "localhost:8080"],
    },
  });
  const check = (url: string) => checkAccess(parseWebUrl(url));
  await check("https://example.test:8443/path");
  await check("https://docs.example.test:8443/another-path");
  await check("http://localhost:8080/");
  await strict.rejects(check("http://docs.example.test:8443/"), /not allowed/);
  await strict.rejects(check("https://docs.example.test/"), /not allowed/);
  await strict.rejects(
    check("https://example.test.another.test:8443/"),
    /not allowed/,
  );
});

void test("Web access rejects active path patterns and malformed rules", () => {
  for (const pattern of [
    "https://example.test/path",
    "https://example.test/?q=1",
    "example.test:bad",
  ]) {
    strict.throws(
      () =>
        createWebAccessPolicy({
          access: { mode: "deny", urls: ["*", pattern] },
        }),
      /Invalid Web MCP URL pattern/,
    );
  }
});

void test("Web access blocks unresolved and internal DNS answers, including IPv6 translation addresses", async ({
  mock,
}) => {
  const resolve = mock.method(dns, "lookup", (): Promise<LookupAddress[]> =>
    Promise.resolve([]),
  );
  const checkAccess = createWebAccessPolicy({
    access: { mode: "deny", urls: [] },
  });
  const target = parseWebUrl("https://example.test");
  await strict.rejects(checkAccess(target), /No IP addresses/);
  resolve.mock.mockImplementation(() =>
    Promise.reject(new Error("DNS unavailable")),
  );
  await strict.rejects(checkAccess(target), /DNS unavailable/);
  for (const address of [
    "::ffff:127.0.0.2",
    "64:ff9b::192.168.0.1",
    "64:ff9b:1::",
    "2002:a00:1::",
    "2001:0:808:808:0:0:3f57:fffe",
    "2001:0:a00:1:0:0:f7f7:f7f7",
    "fec0::1",
  ]) {
    resolve.mock.mockImplementation(() =>
      Promise.resolve([
        { address: "8.8.8.8", family: 4 },
        { address, family: 6 },
      ]),
    );
    await strict.rejects(
      checkAccess(target),
      /blocked by MCP server configuration/,
      address,
    );
  }
  resolve.mock.mockImplementation(() =>
    Promise.resolve([{ address: "64:ff9b::8.8.8.8", family: 6 }]),
  );
  await checkAccess(target);
  const checkCustomSubnet = createWebAccessPolicy({
    access: {
      mode: "deny",
      urls: [],
      blockInternalSubnets: false,
      internalSubnets: ["::ffff:8.8.8.0/120"],
    },
  });
  await strict.rejects(
    checkCustomSubnet(target),
    /blocked by MCP server configuration/,
  );
});

void test("Web MCP raw fetch connects to the validated DNS address and preserves Host", async (context) => {
  const origin = await startFixture(context, (req, res) =>
    res.end(req.headers.host),
  );
  const { port } = new URL(origin);
  const resolve = context.mock.method(dns, "lookup", (hostname: string) => {
    strict.equal(hostname, "docs.example.test");
    return Promise.resolve([{ address: "127.0.0.1", family: 4 }]);
  });
  strict.equal(
    await fetchTool(
      { url: `http://docs.example.test:${port}/` },
      undefined,
      unrestricted,
    ),
    `docs.example.test:${port}`,
  );
  strict.equal(resolve.mock.callCount(), 1);
});

void test("Web MCP raw fetch enforces destination policy on redirects", async (context) => {
  let requests = 0;
  const deniedOrigin = await startFixture(context, (_req, res) => {
    requests++;
    res.end();
  });
  const origin = await startFixture(context, (_req, res) => {
    res.writeHead(302, { location: deniedOrigin + "/document" }).end();
  });
  await strict.rejects(
    fetchTool({ url: origin }, undefined, {
      access: { mode: "allow", urls: [origin], blockInternalSubnets: false },
    }),
    /not allowed by MCP server configuration/,
  );
  strict.equal(requests, 0);
});

void test("Web MCP proxy checks HTTPS CONNECT destinations before opening tunnels", async (context) => {
  const origin = await startFixture(context, (_req, res) => res.end());
  const { host, port } = new URL(origin);
  await using proxy = await startWebProxy({
    access: {
      mode: "allow",
      urls: [`https://${host}`],
      blockInternalSubnets: false,
    },
  });
  const connect = (authority: string) =>
    new Promise<number | undefined>((resolve, reject) => {
      const req = request(proxy.url, { method: "CONNECT", path: authority });
      req.on("connect", (response, socket) => {
        socket.destroy();
        resolve(response.statusCode);
      });
      req.on("error", reject);
      req.end();
    });
  strict.equal(await connect(host), 200);
  strict.equal(await connect(`127.0.0.2:${port}`), 403);
});

void test("Web MCP raw fetch preserves the POST body for same-origin 307 redirects", async (context) => {
  const origin = await startFixture(context, (req, res) => {
    if (req.url === "/start") {
      req.resume();
      res.writeHead(307, { location: "/next" }).end();
      return;
    }
    strict.equal(req.method, "POST");
    req.pipe(res);
  });
  strict.equal(
    await fetchTool(
      { url: origin + "/start", method: "POST", body: "example content" },
      undefined,
      unrestricted,
    ),
    "example content",
  );
});

void test("Web MCP raw fetch drops caller headers on cross-origin redirects", async (context) => {
  const destination = await startFixture(context, (req, res) => {
    res.end(
      JSON.stringify({
        method: req.method,
        authorization: req.headers.authorization,
        key: req.headers["x-api-key"],
      }),
    );
  });
  const origin = await startFixture(context, (req, res) => {
    req.resume();
    res
      .writeHead(req.url === "/preserve" ? 307 : 303, { location: destination })
      .end();
  });
  const options = {
    method: "POST",
    body: "content",
    headers: { Authorization: "Bearer example", "X-API-Key": "example" },
  } as const;
  strict.deepEqual(
    JSON.parse(
      await fetchTool({ url: origin, ...options }, undefined, unrestricted),
    ),
    { method: "GET" },
  );
  await strict.rejects(
    fetchTool(
      { url: origin + "/preserve", ...options },
      undefined,
      unrestricted,
    ),
    /blocks cross-origin redirects for non-GET requests/,
  );
});

void test("Web MCP raw fetch pages text, preserves empty responses and bounds downloads", async (context) => {
  const text = "a".repeat(DEFAULT_WEB_FETCH_MAX_LENGTH);
  const origin = await startFixture(context, (req, res) => {
    if (req.url === "/too-big") {
      res.end(Buffer.alloc(MAX_WEB_RESPONSE_BYTES + 1));
    } else {
      res.end(req.url === "/empty" ? "" : text + "bc");
    }
  });
  strict.equal(
    await fetchTool({ url: origin }, undefined, unrestricted),
    text +
      `\n\n<error>Content truncated. Call the fetch tool with a start_index of ${DEFAULT_WEB_FETCH_MAX_LENGTH} to get more content.</error>`,
  );
  strict.equal(
    await fetchTool(
      { url: origin, start_index: DEFAULT_WEB_FETCH_MAX_LENGTH },
      undefined,
      unrestricted,
    ),
    "bc",
  );
  strict.equal(
    await fetchTool({ url: origin + "/empty" }, undefined, unrestricted),
    "",
  );
  await strict.rejects(
    fetchTool(
      { url: origin + "/too-big", max_length: 1 },
      undefined,
      unrestricted,
    ),
    /exceeds 50 MiB/,
  );
});

void test("Web MCP sends PDF attachments to Docling and distinguishes PDF and CSV snapshot downloads", async (context) => {
  const origin = await startFixture(context, (req, res) => {
    res.setHeader("content-disposition", "attachment");
    if (req.url === "/report.csv") {
      res
        .writeHead(200, { "content-type": "text/csv; charset=utf-8" })
        .end("year,total\n2025,10");
      return;
    }
    res
      .writeHead(200, { "content-type": "application/pdf" })
      .end("PDF fixture");
  });
  type ConvertFile = RunningServiceInstance<
    typeof documentsService
  >["endpoints"]["/v1/convert/file"];
  const convertFile = context.mock.fn<ConvertFile>(
    async ({ files: [file], do_ocr }) => {
      strict.ok(file instanceof File);
      strict.equal(file.name, "report.pdf");
      strict.equal(file.type, "application/pdf");
      strict.equal(await file.text(), "PDF fixture");
      strict.equal(do_ocr, false);
      return {
        document: {
          filename: file.name,
          md_content: "report text",
          html_content: null,
          text_content: null,
          doctags_content: null,
          json_content: null,
        },
        status: "success",
        errors: [],
        processing_time: 0,
        timings: {},
      };
    },
  );
  context.mock.method(serviceManagerModule, "getServiceManager", () => ({
    getServiceWithRetries: (service: string) => {
      strict.equal(service, "documents");
      return Promise.resolve({
        endpoints: { "/v1/convert/file": convertFile },
      });
    },
  }));
  strict.match(
    await getDocumentTextTool(
      { url: origin + "/report.pdf", max_length: 6, do_ocr: false },
      undefined,
      unrestricted,
    ),
    /^report\n\n<error>.*get_document_text.*start_index of 6/,
  );
  const download = (path: string) =>
    fetchWithAccessCheck(origin + path, unrestricted, readSnapshotDownload);
  const pdf = await download("/report.pdf");
  strict.ok(pdf instanceof File);
  strict.equal(await pdf.text(), "PDF fixture");
  strict.equal(await download("/report.csv"), "year,total\n2025,10");
});

const startFixture = async (
  context: TestContext,
  listener: RequestListener,
) => {
  const server = createServer(listener).listen(0, "127.0.0.1");
  context.after(() => server[Symbol.asyncDispose]());
  await once(server, "listening");
  const address = server.address();
  strict.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}`;
};
