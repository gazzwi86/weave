import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";

import { playwright } from "@vitest/browser-playwright";

import gateThresholds from "./gate-thresholds.json";

const dirname =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

// Unit tests run with NO database (`env -u DATABASE_URL pnpm test`), so the two
// modules that need one are swapped for the fixtures under test/. Exact-match
// regexes: `@/lib/store/graph` and every other real module still resolves normally.
// The SQL they stand in for is covered by `pnpm e2e` against the live stack.
const aliases = [
  { find: /^@\/lib\/store$/, replacement: path.join(dirname, "test/store-fixture.ts") },
  {
    find: /^@\/lib\/api\/idempotency$/,
    replacement: path.join(dirname, "test/idempotency-fixture.ts"),
  },
  { find: /^@\/lib\/auth$/, replacement: path.join(dirname, "test/auth-fixture.ts") },
  { find: "@ui", replacement: path.join(dirname, "src/ui") },
  { find: "@seed", replacement: path.join(dirname, "seed") },
  { find: "@", replacement: path.join(dirname, "src") },
];

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      // Components, BFF route handlers and the store/lib layer. src/lib was added
      // when the real Postgres store landed: .SPEC.md §10 flagged that scoring only
      // src/ui left route and store complexity contributing zero to the headline CRAP
      // number, which made "never raise the threshold" true but meaningless.
      include: ["src/ui/**/*.{ts,tsx}", "src/lib/**/*.ts", "src/app/**/*.ts"],
      exclude: ["src/ui/**/*.stories.tsx"],
      reporter: ["text", "json"],
      reportsDirectory: "coverage",
      // Floors frozen in gate-thresholds.json (F6) — set just under measured
      // coverage so they enforce a ratchet without failing today's build.
      thresholds: gateThresholds.coverage,
    },
    projects: [
      // Unit tests: jsdom + Testing Library, co-located *.test.tsx.
      {
        test: {
          name: "unit",
          globals: true,
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}", "test/**/*.test.{ts,tsx}"],
          // With DATABASE_URL set (CI's quality job) the DB-backed suites run too,
          // each inside its own long rolled-back transaction against ONE shared
          // database. Run in parallel, two files interning the same new terms in
          // different statements deadlock (seen in merge.test.ts in CI). One file
          // at a time is the CLAUDE.md rule for a shared database. Without a
          // database (the local default) the project stays parallel.
          fileParallelism: !process.env.DATABASE_URL,
        },
        resolve: { alias: aliases },
      },
      // Storybook stories as tests (play functions run in real Chromium).
      // See https://storybook.js.org/docs/writing-tests/integrations/vitest-addon
      {
        extends: true,
        plugins: [storybookTest({ configDir: path.join(dirname, ".storybook") })],
        test: {
          name: "storybook",
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
