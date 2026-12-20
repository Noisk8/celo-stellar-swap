import { defineConfig, devices } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  timeout: 60_000,
  expect: { timeout: 20_000 },
  use: {
    ...devices["iPhone 13"],
    browserName: "chromium",
    baseURL,
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      "npx next dev --webpack --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    env: { APP_MODE: "demo", ALLOW_MAINNET_EXECUTION: "false" },
    timeout: 120_000,
  },
});
