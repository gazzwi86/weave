---
type: Standard
title: Git Workflow
description: "Branching, Conventional Commits, and stacked-PR conventions."
tags: [standards, git, process]
timestamp: 2026-06-29T00:00:00Z
resource: docs/standards/git-workflow.md
---

# Git Workflow

**Stack-agnostic.** The repo's git hooks (`.githooks/` via `core.hooksPath`) are the only local
hook system — never install a second hook manager (husky, lint-staged, etc.) in parallel.
Language tooling is covered in [`tooling-ts.md`](tooling-ts.md).

## Commit format — Conventional Commits

**MACHINE-ENFORCED** (`git commit`) — via `.githooks/commit-msg` (requires `git config core.hooksPath .githooks`, set once per clone). The subject-format rule is checked; body/LOC/commit-splitting rules below are **ADVISORY**.

```
<type>(<scope>)?: <description>

[optional body]

[optional footer]
```

### Types

| Type | When |
|---|---|
| `feat` | New feature or capability |
| `fix` | Bug fix |
| `test` | Adding or updating tests |
| `refactor` | Code change that neither fixes nor adds a feature |
| `chore` | Build, config, tooling, housekeeping |
| `docs` | Documentation only |
| `style` | Formatting (no logic change) |
| `perf` | Performance improvement |
| `build` | Build-system changes |
| `ci` | CI config changes |

### Rules

- **Subject:** imperative mood, max 72 chars, no period.
- **Body:** explain WHY. The diff already shows WHAT.
- **One logical change per commit.** Do not bundle unrelated changes.
- **≤ 300 LOC additions per commit** where reasonable. Deletion-only commits
  exempt. Generated-code commits (lockfiles, schema snapshots) exempt but must
  be isolated into their own commit.
- **Tests and implementation in separate commits** when possible
  (test-first TDD keeps this natural).

## Stacked PRs by construction

**ADVISORY** — no command enforces stacking. Note: `.claude/scripts/restack.sh`, cited below, does not exist in this repo (spec F3); restack manually with `git rebase --onto`.

Every run produces **stacked PRs** — multiple small commits inside
each PR, and PR N+1 branches off PR N (not `main`). This gives reviewers a
readable history they can consume piece-by-piece instead of a single
multi-thousand-line blob.

### Topology

```
main
 ├── feat/phase-1-foo
 │     ├── test: add failing tests for A
 │     ├── feat: implement A
 │     └── refactor: simplify A
 │   (PR #1, base = main)
 │
 └── feat/phase-2-bar              ← branches off feat/phase-1-foo
       ├── test: add failing tests for B
       └── feat: implement B
     (PR #2, base = feat/phase-1-foo)
```

### Rules

1. **One PR = one phase / one epic.** Multiple commits inside.
2. **PR N+1 base = PR N branch**, not `main`. Use
   `gh pr create --base <prev-branch>`.
3. **Each PR description lists:** scope summary, per-commit diff summary,
   AC checklist, explicit dependencies on prior PRs.
4. **After merge of PR N to main, restack the remaining stack** — rebase each
   still-open child onto the new `main` in stack order, then retarget its PR base.
   Run `bash .claude/scripts/restack.sh` (does the `git rebase --onto` cascade +
   `--force-with-lease` push); the `/implement` loop does this automatically at
   Step 1.0b. Skipping the restack is what lets children drift and conflict —
   especially if the base got fixes after they branched.
5. **Restack with `--force-with-lease`, never a bare `--force`.** Force-with-lease
   on a `feature/*` branch is explicitly permitted (see `.claude/rules/git-safety.md`)
   and is safe — it aborts if the remote moved, so it can't clobber a reviewer's or
   teammate's push. A bare `--force` and any force-push at `main` stay banned.
6. **Merge stack bases with a merge-commit or rebase-merge — never squash.** A
   squash rewrites the shared commits the children are built on, so every child
   then conflicts on the whole base. Merge-commit/rebase-merge preserves those
   commits, so `git rebase --onto main` cleanly drops the already-merged ones.

### When NOT to stack

- Hotfixes that must land immediately on `main` (emergency patch).
- Experiments that will be discarded — prototype in a throwaway branch.
- Single-commit changes (trivial docs fix). Stacking overhead isn't worth it.

## PR description template

**ADVISORY**

```markdown
## Scope

{{one-sentence summary}}

## Stack position

- **Base branch:** `{{prev-phase-branch | main}}`
- **Depends on:** #{{prev-pr-number}} (if applicable)
- **Next in stack:** {{next-phase-branch | none}}

## Commits

- `{{sha}}` — {{subject}}
- `{{sha}}` — {{subject}}

## Acceptance criteria

- [x] AC-1: {{criterion}}
- [x] AC-2: {{criterion}}

## Verification

- Tests: {{unit count}} / {{integration count}} / {{e2e count}}
- Coverage: {{%}}
- Lint: {{pass/fail}}
- Complexity gates: {{pass/fail, waivers?}}

## Screenshots / traces

{{if UI: before/after or Playwright trace path}}
```

## Code review

**ADVISORY** — the CI review bot (`.github/workflows/claude-review.yml`) and the `claude-review` label flow do not exist in this repo; see the note atop `code-review.md` (spec F3).

Reviews follow the single rubric in [`code-review.md`](code-review.md) — priority-ordered
checklist, blocker/major/minor/nit severity, comment discipline, security checklist, and the
new-user→feature flow check. The same rubric drives the `/qa` skill and the CI review bot
(`.github/workflows/claude-review.yml`), so human and automated review stay consistent.

On-demand automated review: add the **`claude-review`** label to a PR to run the bot. It posts
inline comments as resolvable threads; `main` requires all conversations resolved before merge,
so the bot's findings are advisory in content but merge-gating in effect.

## Pre-commit / pre-push hooks

**MACHINE-ENFORCED** (`git push`) — via `.githooks/` once `core.hooksPath` is set. Accuracy note: the actual `pre-push` runs `pnpm lint && pnpm typecheck && pnpm test:unit`, not the `pnpm quality && pnpm semgrep` described below — the slow suites moved to CI (see the hook's header).

**Essential.** Installed via `.githooks/` (`git config core.hooksPath .githooks` — set once per
clone; plain shell scripts, no husky). Language-specific configuration lives in the tooling
overlay ([`tooling-ts.md`](tooling-ts.md)).

- **`pre-commit`** (fast, seconds not minutes): ESLint on staged `.ts`/`.tsx` files under `app/`,
  plus a secrets/PII scan of the staged diff (`docs/standards/secrets-scanning.md` — SME
  interview content makes this genuinely load-bearing).
- **`commit-msg`:** enforces Conventional Commits (the format above).
- **`pre-push`:** the real gate — `cd app && pnpm quality && pnpm semgrep` (ESLint → Vitest/CRAP
  → OpenAPI freshness → Semgrep; `.SPEC.md` §8). `pnpm schema:test` is **not** run here — it
  needs a live migrated DB, which a push-time hook can't assume exists.
- **CI (push-thorough):** the full pyramid — all tests, mutation, audit, Lighthouse — runs in
  GitHub Actions on every push/PR; the engineer/QA loop also runs the full suite per task.
- **Escape hatch:** `WEAVE_SKIP_HOOKS=1 git commit|push ...` skips the local hook (matches the
  `WEAVE_SCRUB=off` convention in `secrets-scanning.md`) — for local iteration only, never for
  work that lands on `main`. CI runs the same gates regardless and is not skippable.

## Worktree isolation

**ADVISORY**

Each agent operates in its own git worktree (configured in the agent's
frontmatter, `isolation: worktree`):

- Engineer gets an isolated worktree for implementation.
- QA gets an isolated worktree for review and test extension.
- Merges back to the phase branch on approval.
