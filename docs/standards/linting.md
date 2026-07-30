---
type: Standard
title: Linting Standards
description: "ESLint configuration and enforcement rules for the TypeScript codebase."
tags: [standards, linting]
timestamp: 2026-06-29T00:00:00Z
resource: docs/standards/linting.md
---

# Linting Standards

## ESLint Configuration

**MACHINE-ENFORCED** (`pnpm lint`) — but the config shown below is stale: the live config is `app/eslint.config.mjs` (flat config), which pins `complexity` at **15** (not 10) and does not configure `max-lines-per-function`, `max-lines` or `no-console`.

Code quality is enforced through ESLint with the SonarJS plugin for complexity analysis.

### Required Plugins

```json
{
  "extends": [
    "next/core-web-vitals",
    "next/typescript",
    "plugin:sonarjs/recommended-legacy"
  ],
  "plugins": ["sonarjs"],
  "rules": {
    "complexity": ["error", 10],
    "sonarjs/cognitive-complexity": ["error", 15],
    "max-lines-per-function": [
      "warn",
      { "max": 50, "skipBlankLines": true, "skipComments": true }
    ],
    "max-lines": [
      "warn",
      { "max": 300, "skipBlankLines": true, "skipComments": true }
    ],
    "sonarjs/no-duplicate-string": ["warn", { "threshold": 3 }],
    "sonarjs/no-identical-functions": "error",
    "no-console": ["warn", { "allow": ["warn", "error"] }]
  }
}
```

## Complexity Thresholds

**ADVISORY** — except cyclomatic/cognitive, which `pnpm lint` enforces at 15/15. See `complexity.md` for the honest enforcement table.

| Metric                | Threshold        | What It Measures                     | Action on Violation                    |
| --------------------- | ---------------- | ------------------------------------ | -------------------------------------- |
| Cyclomatic complexity | <= 15            | Number of linearly independent paths | Error: refactor into smaller functions |
| Cognitive complexity  | <= 15            | How hard code is to understand       | Error: simplify control flow           |
| Function length       | <= 50 lines      | Size of individual functions         | Warning: consider decomposition        |
| File length           | <= 300 lines     | Size of individual files             | Warning: consider splitting            |
| Duplicate strings     | <= 3 occurrences | Repeated magic strings               | Warning: extract to constant           |

## What These Thresholds Prevent

- **Cyclomatic > 15:** Function has too many branches. Split into smaller, testable units.
- **Cognitive > 15:** Nested conditions, complex boolean logic. Flatten with early returns, extract helpers.
- **Long functions:** Doing too much. Single Responsibility Principle applies.
- **Long files:** Module is too broad. Split by concern.

## TypeScript Strict Mode

**MACHINE-ENFORCED** (`pnpm typecheck`) for `"strict": true` only — `noUncheckedIndexedAccess`, `noImplicitReturns` and `noFallthroughCasesInSwitch` are **not** set in `app/tsconfig.json`; those lines are **ADVISORY** until someone turns them on.

```json
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

## Pre-commit Checks

**ADVISORY** — describes agent behaviour, not the hooks. The real local gates are `.githooks/pre-commit` (staged-file ESLint + secret scan) and `.githooks/pre-push` (`pnpm lint && pnpm typecheck && pnpm test:unit`); see `git-workflow.md`.

The Engineer agent runs these before every commit:

1. `eslint --fix` (auto-fix what's possible)
2. `tsc --noEmit` (type check)
3. `vitest run --changed` (run affected tests)

## Handling Violations

**ADVISORY**

When the agent encounters lint errors:

1. **Auto-fixable:** Apply `--fix` automatically.
2. **Complexity violation:** Decompose the function (extract helper functions).
3. **Type error:** Fix the type — never use `as any` or `@ts-ignore` without a comment.
4. **Cannot resolve:** Document in QA failure report with recommendation.
