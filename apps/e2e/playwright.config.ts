import { defineConfig, devices } from "@playwright/test";

const WEB = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const API = process.env.E2E_API_URL ?? "http://localhost:4000";

/**
 * Browser-level acceptance tests (SRS §14.2) against a running, seeded stack.
 * `pnpm db:up && pnpm db:migrate && pnpm db:seed`, build api+web, then `pnpm e2e`.
 * Already-running servers are reused; otherwise they are started from the builds.
 */
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  use: {
    baseURL: WEB,
    locale: "en-GB",
    timezoneId: "Asia/Dhaka",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] }, testIgnore: /\.mobile\.spec\.ts/ },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /\.mobile\.spec\.ts/ },
  ],
  webServer: [
    { command: "node --env-file=.env dist/main.js", cwd: "../api", url: `${API}/api/v1/health`, reuseExistingServer: true, timeout: 60_000 },
    { command: "pnpm exec next start -p 3000", cwd: "../web", url: `${WEB}/en/login`, reuseExistingServer: true, timeout: 120_000 },
  ],
});
