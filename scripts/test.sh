#!/bin/bash

set -e

test_console_log="$PWD/e2e/.test-artifacts/latest-test-console.log"
mkdir -p "$(dirname "$test_console_log")"
if [ -t 1 ] && [ -z "${NO_COLOR+x}" ] && [ -z "${FORCE_COLOR+x}" ]; then
  export FORCE_COLOR=1
fi
exec > >(tee "$test_console_log") 2>&1
echo "Test output saved to $test_console_log"

node ./scripts/check-prostgles-types.mjs

npm ci --no-audit

# Compile TS to Ensure any errors are caught
cd client
npm ci
npm run tsc
npm run lint

cd ../server
rm -rf ./dist

npm i 
npm run compile
npm run lint
npm run test:compiled

cd ../e2e
npm ci
npm run test:check

# Test cli
cd ../client 
npm run build
node ../server/scripts/preparePackage.mjs
cd ../e2e
npm run test:cli

export PRGL_TEST=true
export PROSTGLES_WORKFLOW_INPUT_ROOT="$(cd .. && pwd)"
export PRGL_TEST_LOG_PATH="$PWD/.test-artifacts/latest-app-logs.log"
rm -f "$PRGL_TEST_LOG_PATH"

cd ../client
npm ci --no-audit
npm run build:dev

# Playwright workers load this same build, so keep dist stable throughout the tests.
cd ../server
NODE_ENV=development node dist/server/src/index.js &
test_server_pid=$!
trap 'kill "$test_server_pid" 2>/dev/null || true
      wait "$test_server_pid" 2>/dev/null || true' EXIT
startup_deadline=$((SECONDS + 60))
until node --input-type=module -e '
  const state = await fetch("http://127.0.0.1:3004/dbs", { signal: AbortSignal.timeout(2000) })
    .then(response => response.json()).catch(() => undefined);
  process.exitCode = state?.initState?.state === "ok" ? 0 : 1;
'; do
  if ! kill -0 "$test_server_pid" 2>/dev/null || (( SECONDS >= startup_deadline )); then
    echo "Test server failed to initialize" >&2
    exit 1
  fi
  sleep 1
done

cd ../e2e
npm test
