---
type: Pattern
title: "CI — TypeScript / Next.js (github-actions)"
description: "Golden GitHub Actions workflow for a pnpm-managed Next.js app: pnpm install --frozen-lockfile with cache, eslint, vitest (coverage feeds the CRAP gate), OpenAPI freshness, Semgrep, real Postgres + MinIO service containers instead of skipped DB tests. One job, no deploy — add a deploy job only when a second target exists."
tags: [standards, patterns, ci, github-actions]
timestamp: 2026-07-25
resource: docs/standards/patterns/github-actions-ts-nextjs.md
topic: ci
stack: github-actions
---

# CI: TypeScript / Next.js (github-actions)

**ADVISORY**: reference pattern. No command enforces this document.

## Intent

The CI workflow for a pnpm-managed Next.js App Router app (TypeScript strict,
`packageManager`-pinned pnpm, Node 24). On every push and pull request it must
run the **same gates `.githooks/pre-push` runs locally**. CI cannot disagree
with what a developer already verified on their machine:

`pnpm gate` (format check → typecheck → lint → sast → unit tests → OpenAPI
freshness → audit), then `pnpm test` (vitest with coverage floors), `pnpm crap`
(threshold never raised) and `pnpm semgrep`. None of these need cloud credentials.
There is no deploy job
in this workflow. When a second deploy target exists, it earns its own job
with OIDC (`id-token: write`) and least-privilege scoping. Until then adding
one is speculative.

**Real service containers, not skipped tests.** If the app's DB-layer tests
`describe.skipIf(!process.env.DATABASE_URL)` past a live Postgres, CI sets
`DATABASE_URL` and runs a real database, so those tests execute instead of
silently skipping. A test suite that only proves itself against a database
nobody runs is decoration. Any dependent external (for example S3-compatible
storage for an exporter test) gets the same treatment: a real, disposable
instance in CI, not a mock that diverges from production. GitHub Actions
`services:` containers cannot override a command, so an image that needs one
(MinIO needs `server /data`) starts as a plain `docker run` step
instead. The step mirrors whatever `docker-compose.yml` does for local dev
rather than reinventing it.

**Fault injection is off in CI.** If the app has env-driven chaos/fault
injection for exercising error paths, CI sets it to its off state explicitly
(`CHAOS: "off"`, quoted, because YAML 1.1 reads a bare `off` as boolean `false`).
Systems tests must run against the real, unfaulted behaviour.

```yaml
# .github/workflows/ci.yml
name: CI

on:
  push:
  pull_request:

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  quality:
    name: Quality gates
    runs-on: ubuntu-latest
    env:
      DATABASE_URL: postgres://weave:weave@localhost:5432/weave
      CHAOS: "off"
    services:
      db:
        image: pgvector/pgvector:pg17 # matches docker-compose.yml
        env:
          POSTGRES_USER: weave
          POSTGRES_PASSWORD: weave
          POSTGRES_DB: weave
        ports: ["5432:5432"]
        options: >-
          --health-cmd="pg_isready -U weave -d weave"
          --health-interval=5s --health-timeout=5s --health-retries=20
    steps:
      - uses: actions/checkout@34e114876b0b11c390a56381ad16ebd13914f8d5 # v4.3.1

      - uses: pnpm/action-setup@0ebf47130e4866e96fce0953f49152a61190b271 # v6.0.9
        with:
          package_json_file: app/package.json # packageManager lives off repo root

      - uses: actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0
        with:
          node-version: "24"
          cache: pnpm
          cache-dependency-path: app/pnpm-lock.yaml

      - name: Install dependencies (locked)
        working-directory: app
        run: pnpm install --frozen-lockfile

      # Only needed if a test project runs real-browser tests (e.g. Storybook
      # play functions via @storybook/addon-vitest) — check, don't assume.
      - name: Install Playwright Chromium
        working-directory: app
        run: pnpm exec playwright install --with-deps chromium

      - name: Apply migrations
        working-directory: app
        run: pnpm migrate

      # DB-gated tests assert against seeded data, not an empty schema.
      - name: Seed demo data
        working-directory: app
        run: pnpm seed

      - name: Gate
        working-directory: app
        run: pnpm gate

      - name: Install Semgrep
        run: pipx install semgrep

      - name: Semgrep
        working-directory: app
        run: pnpm semgrep
```

**Why:** `pnpm install --frozen-lockfile` fails on lockfile drift instead of
mutating it. `pnpm/action-setup` must run before `actions/setup-node` so
`cache: pnpm` can find `pnpm` on `PATH` to resolve the store path. Point
`cache-dependency-path` **and** `pnpm/action-setup`'s `package_json_file` at
the app subdirectory when `package.json` does not live at the repo root. Both
default to a repo-root path and fail (or silently misread `packageManager`)
otherwise.

Coverage from `pnpm test` feeds `pnpm crap` in the same
job. They must run in that order, in the same working directory, so the
coverage JSON is on disk when CRAP reads it. `pnpm openapi:check` fails the
build on a stale committed spec instead of drifting silently. `pipx install
semgrep` is enough for `--config auto`: no separate action needed for a
gate this small.

**Anti-patterns:**

- Letting DB-gated tests skip in CI because "adding Postgres is extra work".
  That is exactly the tier of test (store/persistence logic) where a real
  database catches what mocks cannot, and a suite that always skips its
  hardest tests is a coverage gap wearing a green checkmark.
- Raising a quality threshold (CRAP, coverage, lint severity) to make CI pass.
  The threshold is the point. A rising number is a refactor signal, not a
  configuration knob.
- `pnpm install` (not `--frozen-lockfile`) in CI: non-deterministic, and it can
  silently update the lockfile.
- A GitHub Actions `services:` entry for an image that needs a custom command.
  It cannot express one. Use a `docker run` step instead.
- Adding a deploy job, a Node-version matrix, or artefact publishing before
  a real need exists. YAGNI applies to CI same as application code.
- Storing cloud credentials as static secrets for a future deploy job. When
  one arrives, it uses OIDC (`id-token: write`, scoped to that job only) and
  a least-privilege role, never long-lived keys.
