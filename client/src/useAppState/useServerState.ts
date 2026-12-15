import { usePromise } from "prostgles-client";
import { includes } from "prostgles-types";
import type { ProstglesState } from "@common/electronInitTypes";
import { API_ENDPOINTS, SPOOF_TEST_VALUE } from "@common/utils";
import type { AppState } from "../App";
import { tout } from "../utils/utils";
import { MOCK_ELECTRON_WINDOW_ATTR } from "src/Testing";
import { enableErrorReporting } from "../errorReporting";

/**
 * Check if state database is setup
 */
const fetchServerState = async () => {
  // window[MOCK_ELECTRON_WINDOW_ATTR] = true;
  const serverState: AppState["serverState"] =
    window[MOCK_ELECTRON_WINDOW_ATTR] ?
      {
        isElectron: true,
        initState: {
          state: "ok",
        },
        electronCredsProvided: false,
      }
    : await fetch(API_ENDPOINTS.DBS, {
        headers: { "x-real-ip": SPOOF_TEST_VALUE },
      }).then((r) => r.json() as Promise<AppState["serverState"]>);
  return serverState;
};

export const useServerState = () => {
  const serverState = usePromise(async () => {
    window.document.title = `Prostgles`;
    try {
      let serverState = await fetchServerState();
      if (serverState?.errorReportingEnabled) {
        enableErrorReporting();
      }
      let attemptsLeft = 3;
      while (
        attemptsLeft &&
        !includes(["error", "ok"], serverState?.initState.state)
      ) {
        attemptsLeft--;
        /** Maybe loading, try again */
        console.warn("Prostgles could not connect. Retrying in 1 second");
        await tout(1000);
        serverState = await fetchServerState();
      }

      window.document.title = `Prostgles ${serverState?.isElectron ? "Desktop" : "UI"}`;
      return serverState;
    } catch (initError) {
      console.error(initError);
      return {
        initState: {
          state: "error",
          error: initError as Error,
          errorType: "init",
        },
        isElectron: false,
      } satisfies ProstglesState;
    }
  });

  return serverState;
};
