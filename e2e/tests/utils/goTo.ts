import type { Request } from "@playwright/test";
import { type PageWIds } from "./utils";
import { localNoAuthSetup, USERS } from "./constants";

const networkChangedError = "net::ERR_NETWORK_CHANGED";

export const goTo = async (page: PageWIds, url = "localhost:3004") => {
  const resp = await loadPage(page, url).catch((error: unknown) => {
    if (error instanceof Error && error.message.includes(networkChangedError)) {
      return loadPage(page, url);
    }
    throw error;
  });
  if (resp && resp.status() >= 400) {
    console.error(`page.goto failed:`, await resp.text());
  }
  if (!resp) {
    console.warn(`page.goto ${url}: no response`);
  }

  await page.waitForTimeout(500);
  const errorCompSelector = "div.ErrorComponent";
  if (await page.isVisible(errorCompSelector)) {
    const pageText = await page.innerText(errorCompSelector);
    if (pageText.includes("connectionError")) {
      if (localNoAuthSetup && pageText.includes("passwordless admin")) {
        throw `For local testing you must disable passwordless admin and \ncreate a prostgles admin account for user: ${USERS.test_user} with password: ${USERS.test_user}`;
      }
      throw pageText;
    }
  }
};

/*
 * When another test stops a Docker container, Chromium can cancel a startup
 * bundle with ERR_NETWORK_CHANGED. DOMContentLoaded still fires and page.goto()
 * resolves with HTTP 200. Listen for the failed asset so goTo can retry once.
 */
const loadPage = async (page: PageWIds, url: string) => {
  let interruptedAsset: string | undefined;
  const onRequestFailed = (request: Request) => {
    if (
      request.failure()?.errorText === networkChangedError &&
      ["script", "stylesheet"].includes(request.resourceType())
    ) {
      interruptedAsset = request.url();
    }
  };
  page.on("requestfailed", onRequestFailed);
  try {
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: 30e3,
    });
    if (interruptedAsset) {
      throw new Error(`${networkChangedError} loading ${interruptedAsset}`);
    }
    return response;
  } finally {
    page.off("requestfailed", onRequestFailed);
  }
};
