// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import storybook from "eslint-plugin-storybook";

import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import tseslint from "typescript-eslint";
import sonarjs from "eslint-plugin-sonarjs";
import prettier from "eslint-config-prettier/flat";

const eslintConfig = defineConfig([
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "storybook-static/**",
    "coverage/**",
  ]),
  ...nextVitals,
  ...nextTs,
  ...storybook.configs["flat/recommended"],
  sonarjs.configs.recommended,

  // typescript-eslint strict-type-checked, scoped to source (not config files).
  ...tseslint.configs.strictTypeChecked.map((c) => ({
    ...c,
    files: ["src/**/*.{ts,tsx}", "e2e/**/*.ts"],
  })),
  {
    files: ["src/**/*.{ts,tsx}", "e2e/**/*.ts"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Complexity budgets (quality gate).
      complexity: ["error", 15],
      "sonarjs/cognitive-complexity": ["error", 15],
      // React components legitimately return JSX from arrow props etc.
      "@typescript-eslint/no-confusing-void-expression": [
        "error",
        { ignoreArrowShorthand: true },
      ],
    },
  },

  // ── ARCHITECTURE GUARDRAIL ──────────────────────────────────────────────
  // src/app routes are CONTAINERS ONLY: they may import templates/pages from
  // @ui, plus data/lib — never atoms, molecules, or organisms directly.
  {
    files: ["src/app/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@ui/atoms",
                "@ui/atoms/*",
                "@ui/molecules",
                "@ui/molecules/*",
                "@ui/organisms",
                "@ui/organisms/*",
              ],
              message:
                "App routes are thin containers — compose UI in @ui/templates or @ui/pages and import that instead.",
            },
          ],
        },
      ],
    },
  },

  // Tests & stories: relax rules that fight testing idioms.
  {
    files: ["src/**/*.{test,stories}.{ts,tsx}"],
    rules: {
      "@typescript-eslint/no-floating-promises": "off",
      "sonarjs/no-duplicate-string": "off",
    },
  },

  // Prettier last — drops stylistic rules that would conflict.
  prettier,
]);

export default eslintConfig;
