---
type: Standard
title: TypeScript Tooling
description: "TypeScript/JavaScript tooling overlay: package manager, tsconfig, formatter, and pre-commit hooks."
tags: [standards, tooling, typescript]
timestamp: 2026-06-29T00:00:00Z
resource: docs/standards/tooling-ts.md
---

# TypeScript / JavaScript — tooling overlay

**ADVISORY** — whole document, except as labelled below. Stale in places: this repo uses **pnpm** (pinned in `app/package.json`), and hooks are plain shell under `.githooks/` — `git-workflow.md` explicitly bans installing husky/lint-staged, so the husky section below is superseded (spec F3).

Package manager: **npm** (default). pnpm / yarn permitted per brief.
Node target: **Node 22 LTS** (Active LTS since October 2024).

## tsconfig (strict)

**MACHINE-ENFORCED** (`pnpm typecheck`) for `"strict": true`; the extra flags shown (`noUncheckedIndexedAccess`, `noImplicitReturns`, …) are **not** in `app/tsconfig.json` and are **ADVISORY**.

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  }
}
```

## Formatter

**MACHINE-ENFORCED** (`pnpm format:check`) — but the live config is `app/.prettierrc.json`, not the options shown below.

Prettier with `.prettierrc`:

```json
{ "semi": true, "singleQuote": true, "trailingComma": "all", "printWidth": 100 }
```

## Pre-commit (husky + lint-staged)

**ADVISORY** — superseded: this repo's hooks live in `.githooks/` (see `git-workflow.md`), and installing husky is forbidden there. Do not follow this section in this repo.

```bash
npx husky init
npm i -D husky lint-staged tsc-files
```

`.husky/pre-commit`:
```bash
npx lint-staged
```

`.husky/pre-push`:
```bash
npm test
npm audit --audit-level=high
```

`package.json`:
```json
{
  "lint-staged": {
    "*.{ts,tsx}": ["eslint --fix", "tsc-files --noEmit", "vitest related --run"]
  }
}
```

## Docstring style (TSDoc)

```ts
/**
 * Resolves the display label for a graph entity, falling back to the IRI fragment.
 *
 * @param entity   The entity node returned by the SPARQL query.
 * @param locale   BCP-47 language tag to prefer (e.g. "en").
 * @returns        The preferred label string, never empty.
 */
export function resolveLabel(entity: EntityNode, locale: string): string { /* ... */ }
```

Public APIs require a TSDoc block. Internal helpers may omit them if the
function body is self-evident.
