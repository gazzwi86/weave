import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { storybookTest } from "@storybook/addon-vitest/vitest-plugin";

import { playwright } from "@vitest/browser-playwright";

const dirname =
  typeof __dirname !== "undefined"
    ? __dirname
    : path.dirname(fileURLToPath(import.meta.url));

const aliases = {
  "@ui": path.join(dirname, "src/ui"),
  "@": path.join(dirname, "src"),
};

export default defineConfig({
  test: {
    coverage: {
      provider: "v8",
      // Components only — the pipeline (and the CRAP score) measures src/ui.
      include: ["src/ui/**/*.{ts,tsx}"],
      exclude: ["src/ui/**/*.stories.tsx"],
      reporter: ["text", "json"],
      reportsDirectory: "coverage",
    },
    projects: [
      // Unit tests: jsdom + Testing Library, co-located *.test.tsx.
      {
        test: {
          name: "unit",
          globals: true,
          environment: "jsdom",
          include: ["src/**/*.test.{ts,tsx}"],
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
