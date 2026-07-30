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
  /*
   * Retries in CI only. Better Auth rate-limits sign-in to 3 requests per 10s per IP,
   * and the persona suite has tripped it under full parallel load — a real flake now
   * that e2e runs on every push. Locally a flake should be seen, not smoothed over.
   */
  retries: process.env.CI !== undefined ? 2 : 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
  },
  snapshotPathTemplate: `{testDir}/__screenshots__/{platform}-${process.arch}/{arg}{ext}`,
  /*
   * Playwright's default `threshold: 0.2` is a per-pixel colour tolerance, and it is far
   * wider than it sounds: raising --color-text-subtle from #5C6779 to #7A8598 for WCAG
   * contrast changed text on every surface and this suite did not notice, because the
   * per-pixel delta (~458) sat under the default cutoff (~1409). A visual gate that
   * cannot see a design-token change is not protecting the design.
   *
   * Zero tolerance is affordable here precisely because the screenshots are taken in a
   * pinned Linux container with reduced motion — the renders are deterministic, so there
   * is no antialiasing noise to absorb.
   */
  expect: {
    // threshold 0 = no per-pixel colour tolerance, which is what makes a token change
    // visible. maxDiffPixels 4 is an empirical noise floor, not a fudge: at 0 the
    // entities register flaked on exactly 2 pixels between identical runs. Real changes
    // are orders of magnitude larger — the token shift failed every surface, and a 3px
    // letter-spacing change measured 965 pixels — so 4 catches them and absorbs nothing
    // that matters. ponytail: if this ever needs raising, the render has become
    // nondeterministic and that is the bug to fix, not the number.
    toHaveScreenshot: { threshold: 0, maxDiffPixels: 4 },
  },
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
