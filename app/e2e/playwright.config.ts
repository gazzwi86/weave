import { defineConfig, devices } from "@playwright/test";

import { BASE_URL } from "./env";

/**
 * Three projects, one runner:
 *
 * - `api`     — §8 contract assertions over the live BFF. No browser.
 * - `app`     — persona-driven behavioural scenarios in Chromium.
 * - `visual`  — screenshot regression. Linux-only by construction (see visual/),
 *               because macOS and Linux hint fonts differently and a mixed
 *               baseline set produces permanent false failures.
 *
 * Baselines are keyed by platform *and* architecture: the Playwright image runs
 * arm64 on Apple silicon and amd64 on most CI runners, and those two do not
 * produce identical pixels either.
 */
export default defineConfig({
  testDir: ".",
  globalSetup: "./preflight.ts",
  fullyParallel: true,
  forbidOnly: process.env.CI !== undefined,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  snapshotPathTemplate: `{testDir}/__screenshots__/{platform}-${process.arch}/{arg}{ext}`,
  projects: [
    { name: "api", testDir: "./api" },
    {
      name: "app",
      testDir: "./specs",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
    {
      name: "visual",
      testDir: "./visual",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
    },
  ],
});
