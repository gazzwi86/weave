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

| Type       | When                                              |
| ---------- | ------------------------------------------------- |
| `feat`     | New feature or capability                         |
| `fix`      | Bug fix                                           |
| `test`     | Adding or updating tests                          |
| `refactor` | Code change that neither fixes nor adds a feature |
| `chore`    | Build, config, tooling, housekeeping              |
| `docs`     | Documentation only                                |
| `style`    | Formatting (no logic change)                      |
| `perf`     | Performance improvement                           |
| `build`    | Build-system changes                              |
| `ci`       | CI config changes                                 |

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
   Skipping the restack is what lets children drift and conflict, especially if the
   base got fixes after they branched.
5. **Restack with `--force-with-lease`, never a bare `--force`.** Force-with-lease on
   a feature branch is safe — it aborts if the remote moved, so it cannot clobber a
   reviewer's push. A bare `--force`, and any force-push at `main`, stay banned.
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
new-user→feature flow check. Review is a human act here; no review bot is configured.

## Hooks — MACHINE-ENFORCED

Plain shell scripts in `.githooks/`, wired once per clone with
`git config core.hooksPath .githooks`. Never install a second hook manager
([`tooling-ts.md`](tooling-ts.md)).

**MACHINE-ENFORCED** (`git push`) — via `.githooks/` once `core.hooksPath` is set (`git config core.hooksPath .githooks`, once per clone; plain shell, no husky).

| Hook         | Runs                                                                    |
| ------------ | ----------------------------------------------------------------------- |
| `pre-commit` | secret scan of the staged diff, then ESLint on staged `app/**` TS files |
| `commit-msg` | Conventional Commits format                                             |
| `pre-push`   | `cd app && pnpm lint && pnpm typecheck && pnpm test:unit`               |

Pre-push is deliberately the **fast** subset. The Storybook browser project, the coverage
run CRAP needs, OpenAPI freshness, Prettier, Semgrep, e2e and the visual suite all live in
CI (`.github/workflows/ci.yml`), which runs the full `pnpm gate` plus coverage/CRAP, Semgrep plus
`pnpm e2e` and `pnpm e2e:visual` on every push. A hook slow enough to annoy gets bypassed
habitually, which is worse than a hook that checks less — **but that trade is only safe
because CI runs the rest.** If the CI workflow is ever removed, put them back in the hook.

`pnpm schema:test` runs nowhere automatic: it needs a live migrated database, which a hook
cannot assume.

**Escape hatches:** `WEAVE_SKIP_HOOKS=1` skips the slow gates;
`WEAVE_SKIP_SECRET_SCAN=1` skips the secret scan and nothing else
([`secrets-scanning.md`](secrets-scanning.md)). Local iteration only. Never
`git commit --no-verify` — it takes the secret scan with it.

## Worktree isolation

**ADVISORY** — worktree isolation is orchestrator configuration; no command asserts it after the fact.

**Every parallel agent fan-out uses `isolation: worktree`.** One agent, one worktree, so a
collision is structurally impossible rather than discouraged — five agents on one working
tree reformatted files, reverted a `package.json` edit and invalidated an idempotency proof
in this build, and every one of those looked like a bug on re-run.

The cost is real: worktrees must be merged back, and agents cannot see each other's
in-flight state. Merge one at a time and run the gate after each merge.
