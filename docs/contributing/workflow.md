---
type: Contributing
title: Workflow, from branch to merged PR
description: The change lifecycle, branches, commits, the quality gate, tests by tier, and what a reviewer expects to see.
tags: [contributing, workflow, git, testing, quality]
---

The repo optimises for one thing: **provable changes**. Every rule below
exists to make "this works" a demonstrated fact rather than a claim.

## 1. The lifecycle

1. Branch from `main`. Small branches merge fastest.
2. Make the change. Delete whatever it supersedes **in the same diff**, no
   archived copies, no commented-out blocks kept "in case".
3. Run `pnpm gate` in `app/`. Fix until it passes.
4. Open a PR and paste the gate output verbatim. The PR template asks for it.
5. A reviewer reads the diff and the evidence. Merge.

## 2. Commits

Git hooks enforce this mechanically (they install from `.githooks/`, see
[[agent-harness]] if a hook surprises you):

- **Conventional commits**: `feat(scope): …`, `fix: …`, `docs: …`,
  `chore: …`. Subject line 72 characters or fewer.
- **Prose lint runs pre-commit** on Markdown. Style rules live in
  `docs/standards/prose-style.md`: short sentences, active voice, no
  semicolons in prose. The linter tells you the line and the rule.

## 3. The gate

`pnpm gate` runs, in order: format check, prose lint, typecheck, ESLint,
Semgrep (security), unit tests with coverage, OpenAPI contract check,
dependency audit. It stops at the first failure.

Three properties make it trustworthy:

- **Thresholds only tighten.** Coverage floors and the CRAP complexity cap
  live in `app/gate-thresholds.json`. Raising one to get green is never
  acceptable: a tripwire test fails if the file changes without its test
  changing in the same diff.
- **Red before green.** For any behavioural fix, show the test failing before
  the fix and passing after. A test that never failed proves nothing.
- **Fresh builds only.** A stale container or `tsconfig.tsbuildinfo` can lie.
  Rebuild before trusting a green run.

## 4. Tests by tier

| Tier | Command | Runs where | What it covers |
| --- | --- | --- | --- |
| Unit + component | `pnpm test` | gate, CI | Logic, routes with a fake store, Storybook play tests. No network, no database required. |
| Contract | `pnpm gate` (openapi step) | gate, CI | Generated `openapi.json` matches the zod schemas. |
| End-to-end | `pnpm e2e` | CI | Playwright against the real compose stack, real Postgres, real auth, real MCP round-trip. |
| Visual | `pnpm e2e:visual` | CI (Linux only) | Screenshot baselines. Always captured inside Docker so fonts match. |
| Evals | `pnpm evals` | human-approved CI stage | Model-in-the-loop prompt checks. Non-deterministic, costs tokens, never blocks a merge. |

The split that trips people up: **deterministic AI behaviour** (error states,
the "connect a key" degraded path, MCP protocol surface) lives in unit and
e2e tests with mocked model calls. **Model-dependent behaviour** (does the
agent stage sensible triples?) lives in evals only. Never write a gate test
that calls a real model.

## 5. CI

`.github/workflows/ci.yml` runs the gate plus the e2e and visual suites on
every push, PR and a nightly cron. `evals.yml` rides the same flows as a
skippable stage: it waits for a human to approve the `evals` environment and
never blocks a merge when nobody does.

## 6. What reviewers look for

- Gate output present and green.
- The diff deletes what it replaces.
- Comments state constraints ("this cache must expire per-graph"), not
  narration ("loop over the items").
- Deliberate shortcuts carry a `ponytail:` comment naming the ceiling and the
  upgrade path.
- Code reads like the code around it.
