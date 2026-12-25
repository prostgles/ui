import { envNames } from "@common/envNames";
import { initCliErrorReporting } from "./cli/cliErrorReporting";

const startCliServer = async () => {
  const dsn = process.env[envNames.sentryDsn];
  if (dsn) {
    process.setSourceMapsEnabled(true);
    await initCliErrorReporting(dsn);
  }
  await import("./index.js");
};

void startCliServer().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
