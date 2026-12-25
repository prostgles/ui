import {
  createEventEnvelope,
  parseEnvelope,
  serializeEnvelope,
  type ErrorEvent,
  type StackFrame,
} from "@sentry/core";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { promisify, stripVTControlCharacters } from "node:util";
import { gzipSync } from "node:zlib";
import { envNames } from "../../../common/envNames";
import { browserErrorSources } from "../../../common/sanitizeErrorEvent";
import { API_ENDPOINTS, ROUTES } from "../../../common/utils";
import type { SchemaConfig } from "../../../server/dist/server/src/schemaConfig";
import { createTestDeployment } from "../../../server/dist/server/src/testing";
import { createConfigTestProject } from "../utils/createConfigTestProject";
import { expect, test } from "../utils/fixtures";

test("A missing startup bundle returns 404 and the page offers a delayed reload link", async ({
  page,
  request,
}) => {
  const config = {
    id: "startup-recovery",
    tableConfig: {},
  } satisfies SchemaConfig;
  const deployment = await createTestDeployment({
    configPath: createConfigTestProject(
      config,
      test.info().outputPath("config"),
    ),
    configId: config.id,
  });
  try {
    const { endpoint } = deployment;
    const missing = await request.get(`${endpoint}/js/main.old.bundle.js`, {
      maxRedirects: 0,
    });
    expect(missing.status()).toBe(404);
    expect(missing.headers()["content-type"]).toContain("text/plain");
    expect(missing.headers()["cache-control"]).toBe("no-store");

    await page.context().addCookies(deployment.storageStateAs("admin").cookies);
    const mainScript = "**/js/main.*bundle.js";
    await page.route(
      mainScript,
      (route) => route.fulfill({ response: missing }),
      { times: 1 },
    );
    const url = `${endpoint}${ROUTES.CONNECTIONS}?workspaceId=original`;
    const response = await page.goto(url);
    expect(response?.headers()["cache-control"]).toBe("no-store");

    const reload = page.getByText("Reload page", { exact: true });
    await expect(reload).toBeHidden();
    await reload.evaluate((link) => {
      link.getAnimations().forEach((animation) => animation.finish());
    });
    await expect(reload).toBeVisible();
    const [script, stylesheet] = await Promise.all([
      page.waitForResponse(mainScript),
      page.waitForResponse("**/static/css/main.*.css"),
      reload.click(),
    ]);
    for (const bundle of [script, stylesheet]) {
      expect(bundle.headers()["cache-control"]).toBe(
        "public, max-age=31536000, immutable",
      );
    }
    await expect(page.getByTestId("Connections")).toBeVisible();
    await expect(page).toHaveURL(url);
  } finally {
    await deployment.dispose();
  }
});

test("CLI error reporting keeps the DSN server-side and forwards only same-app events", async ({
  page,
  request,
}) => {
  const reports: { url: string; body: string; cookie: string | undefined }[] =
    [];
  const readEvent = ({ body }: (typeof reports)[number]) => {
    const event = parseEnvelope(body)[1].at(0)?.[1];
    if (typeof event !== "object" || !("exception" in event)) {
      throw new Error("Expected an exception in the collected report");
    }
    return event;
  };
  const collector = createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => {
      body += chunk;
    });
    req.on("end", () => {
      reports.push({ url: req.url ?? "", body, cookie: req.headers.cookie });
      res.end("{}");
    });
  });
  await new Promise<void>((resolve) =>
    collector.listen(0, "127.0.0.1", resolve),
  );
  const address = collector.address();
  if (!address || typeof address === "string") {
    throw new Error("Missing test collector port");
  }
  const config = {
    id: "error-reporting-e2e",
    tableConfig: {},
    databaseConfig: {
      login_rate_limit: { groupBy: "x-real-ip", maxAttemptsPerHour: 5 },
    },
  } satisfies SchemaConfig;
  const configPath = createConfigTestProject(config);
  const sentryDsn = `http://testkey@127.0.0.1:${address.port}/42`;
  writeFileSync(join(configPath, ".env"), `${envNames.sentryDsn}=${sentryDsn}`);
  mkdirSync(join(configPath, "src/jobs"), { recursive: true });
  const jobFilename = "src/jobs/orders.ts";
  writeFileSync(
    join(configPath, jobFilename),
    `const processOrder = (): never => {
  throw new Error("private job info");
};
export const run = (): never => {
  return processOrder();
};`,
  );
  appendFileSync(
    join(configPath, "index.js"),
    `
    require("node:assert/strict").equal(process.sourceMapsEnabled, !!process.env.${envNames.sentryDsn});
    module.exports.onMount = () => {
      throw Object.assign(new Error("private mount info"), { name: "private name" });
    };
    module.exports.jobs = { definitions: {
      failingJob: {
        trigger: { type: "manual" },
        retention: "forever",
        run: require("./src/jobs/orders").run,
      },
    } };
    module.exports.functions = { admins: { userFilter: { type: "admin" }, functions: {
      failingFunction: { run: async (_, { jobs }) => {
        await jobs.start("failingJob");
        throw new Error("private function info");
      } },
    } } };
  `,
  );
  try {
    const options = { configId: config.id, configPath };
    const disabled = await createTestDeployment(options);
    try {
      expect(existsSync(join(configPath, "build/src/jobs/orders.js.map"))).toBe(
        false,
      );
      const response = await request.post(
        disabled.endpoint + API_ENDPOINTS.ERRORS,
        { data: "disabled" },
      );
      expect(response.status()).toBe(404);
      expect(reports).toHaveLength(0);
    } finally {
      await disabled.dispose();
    }

    await test.step("CLI maps startup errors with a DSN in .env", async () => {
      const cli = require.resolve("../../../server/dist/server/src/cli/cli");
      /* Missing database settings fail before the server starts. */
      await expect(
        promisify(execFile)(process.execPath, [cli, "start"], {
          cwd: configPath,
          env: {},
        }),
      ).rejects.toMatchObject({ code: 1 });
      expect(reports.map(readEvent)).toMatchObject([
        {
          tags: { source: "startup" },
          fingerprint: [
            "{{ default }}",
            expect.stringContaining("server/src/cli/getCliDatabaseConfig.ts:"),
          ],
        },
      ]);
    });

    const tsconfig = join(configPath, "tsconfig.json");
    const baseConfig = "./tsconfig.base.json";
    renameSync(tsconfig, join(configPath, baseConfig));
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: baseConfig,
        compilerOptions: { sourceMap: true },
      }),
    );
    const deployment = await createTestDeployment({ ...options, sentryDsn });
    try {
      const tunnel = deployment.endpoint + API_ENDPOINTS.ERRORS;
      const state = await request.get(deployment.endpoint + API_ENDPOINTS.DBS);
      expect(await state.text()).not.toContain("testkey");
      const project = await deployment.connectProjectAs("admin");
      await expect(project.methods!.failingFunction!()).rejects.toBeDefined();
      await expect
        .poll(() => reports.map(readEvent))
        .toEqual(
          expect.arrayContaining([
            expect.objectContaining({ tags: { source: "onMount" } }),
            expect.objectContaining({
              tags: { source: "function", operation: "failingFunction" },
            }),
            expect.objectContaining({
              tags: { source: "job", operation: "failingJob" },
              fingerprint: ["{{ default }}", `${jobFilename}:2:9`],
            }),
          ]),
        );
      const jobEvent = reports
        .map(readEvent)
        .find((event) => event.tags?.source === "job");
      const jobFrames = jobEvent?.exception?.values?.at(-1)?.stacktrace?.frames;
      expect(jobFrames?.slice(-2)).toMatchObject([
        { filename: jobFilename, lineno: 5, colno: 10 },
        { filename: jobFilename, lineno: 2, colno: 9 },
      ] satisfies StackFrame[]);
      expect((await request.post(tunnel, { data: "invalid" })).status()).toBe(
        400,
      );
      expect(
        (
          await request.post(tunnel, {
            headers: { "sec-fetch-site": "same-site" },
            data: "invalid",
          })
        ).status(),
      ).toBe(403);
      await test.step("Log rejected browser reports without their contents", async () => {
        const privateBody = "private-report-body";
        const oversized = await request.post(tunnel, {
          data: privateBody + "x".repeat(130 * 1024),
        });
        expect(oversized.status()).toBe(413);
        const compressed = await request.post(tunnel, {
          headers: { "content-encoding": "gzip" },
          data: gzipSync(privateBody),
        });
        expect(compressed.status()).toBe(415);
        const logs = stripVTControlCharacters(
          readFileSync(deployment.logPath, "utf8"),
        );
        expect(logs).toContain("Rejected browser error report 413");
        expect(logs).toContain("Rejected browser error report 415");
        expect(logs).not.toContain(privateBody);
      });
      /* Exercise the tunnel without the SDK's browser-side redaction. */
      const makeEvent = (colno: number, filename = "/private/app.js?private") =>
        ({
          type: undefined,
          event_id: randomUUID().replaceAll("-", ""),
          tags: { source: browserErrorSources.react, operation: "private" },
          fingerprint: ["private"],
          user: { email: "private@example.com" },
          request: { url: "https://example.com/?private" },
          exception: {
            values: [
              {
                type: "private name",
                value: "private message",
                stacktrace: {
                  frames: [
                    {
                      filename,
                      function: "private method",
                      lineno: 1,
                      colno,
                    },
                  ],
                },
              },
            ],
          },
        }) satisfies ErrorEvent;
      const event = makeEvent(25);
      const postEvent = (
        error: ErrorEvent,
        headers: Record<string, string> = {},
      ) =>
        request.post(tunnel, {
          headers: { origin: deployment.endpoint, ...headers },
          data: serializeEnvelope(createEventEnvelope(error)),
        });
      expect(
        (
          await postEvent(event, { origin: "https://other.example.com" })
        ).status(),
      ).toBe(403);
      expect(
        (await postEvent({ ...event, tags: { source: "job" } })).status(),
      ).toBe(400);
      expect(
        (await postEvent({ ...event, exception: { values: [] } })).status(),
      ).toBe(400);
      expect((await postEvent(event)).status()).toBe(200);
      const forwarded = (eventId: string) => {
        const report = reports.find(({ body }) => body.includes(eventId));
        return report && readEvent(report);
      };
      expect(forwarded(event.event_id)).toMatchObject({
        tags: { source: browserErrorSources.react },
        fingerprint: ["{{ default }}", "app.js:1:25"],
        exception: {
          values: [
            { type: "Error", stacktrace: { frames: [{ filename: "app.js" }] } },
          ],
        },
      });
      const unnamedFrame = makeEvent(25, "");
      expect((await postEvent(unnamedFrame)).status()).toBe(200);
      expect(forwarded(unnamedFrame.event_id)).not.toHaveProperty(
        "fingerprint",
      );
      await test.step("HTTPS proxy preserves the host and each client's reporting quota", async () => {
        const proxy = {
          origin: deployment.endpoint.replace("http:", "https:"),
          "x-forwarded-proto": "https",
          "x-real-ip": "192.0.2.1",
        };
        expect(
          (
            await postEvent(event, {
              ...proxy,
              origin: "https://other.example.com",
            })
          ).status(),
        ).toBe(403);
        const otherLocation = makeEvent(80);
        const first = await postEvent(otherLocation, proxy);
        expect(first.status()).toBe(200);
        expect(forwarded(otherLocation.event_id)).toMatchObject({
          fingerprint: ["{{ default }}", "app.js:1:80"],
        });
        expect((await postEvent({ ...event, tags: {} }, proxy)).status()).toBe(
          400,
        );
        const second = await postEvent(makeEvent(80), proxy);
        const otherClient = await postEvent(makeEvent(25), {
          ...proxy,
          "x-real-ip": "192.0.2.2",
        });
        const remaining = "x-ratelimit-remaining";
        expect(Number(second.headers()[remaining])).toBe(
          Number(first.headers()[remaining]) - 1,
        );
        expect(otherClient.headers()[remaining]).toBe(
          first.headers()[remaining],
        );
      });
      /* Capture an error with a real production TSX caller before the SDK loads. */
      await page.addInitScript(() => {
        const getElementById = document.getElementById.bind(document);
        document.getElementById = (id) => {
          if (id === "root") {
            document.getElementById = getElementById;
            const error = new RangeError("private browser info");
            window.addEventListener("report-error", () => {
              throw error;
            });
          }
          return getElementById(id);
        };
      });
      await page.goto(deployment.endpoint);
      await page.waitForLoadState("networkidle");
      const submitted = page.waitForResponse(tunnel, { timeout: 10000 });
      await page.evaluate(() =>
        window.dispatchEvent(new Event("report-error")),
      );
      const response = await submitted;
      expect(response.status()).toBe(200);
      const envelope = response.request().postData();
      expect(envelope).not.toContain("private");
      expect(envelope).not.toContain("testkey");
      const browserReport = reports.find(({ body }) =>
        body.includes('"source":"browser"'),
      );
      const source = readFileSync(
        join(__dirname, "../../../client/src/index.tsx"),
        "utf8",
      ).split("\n");
      const line = source.findIndex((text) => text.includes("getElementById"));
      expect(browserReport && readEvent(browserReport)).toMatchObject({
        exception: {
          values: [
            {
              type: "RangeError",
              stacktrace: {
                frames: expect.arrayContaining([
                  expect.objectContaining({
                    filename: "src/index.tsx",
                    lineno: line + 1,
                    colno: source[line]!.indexOf("getElementById") + 1,
                  }),
                ]),
              },
            },
          ],
        },
      });
      for (const { url, body, cookie } of reports) {
        const target = new URL(url, sentryDsn);
        expect(target.pathname).toBe("/api/42/envelope/");
        expect(target.searchParams.get("sentry_key")).toBe("testkey");
        expect(cookie).toBeUndefined();
        expect(body).not.toContain("private");
        expect(body).not.toContain(configPath);
        expect(body).not.toContain('"dsn"');
      }
    } finally {
      await deployment.dispose();
    }
  } finally {
    collector.close();
    rmSync(configPath, { recursive: true, force: true });
  }
});
