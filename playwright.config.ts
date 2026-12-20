import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  timeout: 150_000,
  expect: { timeout: 30_000 },
  use: {
    ...devices["iPhone 13"],
    browserName: "chromium",
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx next dev --webpack --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: false,
    env: { APP_MODE: "demo", ALLOW_MAINNET_EXECUTION: "false" },
    timeout: 120_000,
  },
});
