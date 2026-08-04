# Contributing to Weave

Welcome. This file is the short version: the full guides live in
[docs/contributing/](docs/contributing/setup.md).

> **License note**: the project's license decision is still pending. The
> contribution flow below describes how contributions will work once it lands.
> Until then, open issues and discussion freely, we may hold PR merges.

## The golden path

1. **Set up**: [docs/contributing/setup.md](docs/contributing/setup.md), Docker stack, env, dev loop, tests. Ten minutes to a running app.
2. **Understand the ground rules**:
   [docs/contributing/workflow.md](docs/contributing/workflow.md), branches,
   commits, the quality gate, what reviewers expect.
3. **Know the harness**:
   [docs/contributing/agent-harness.md](docs/contributing/agent-harness.md), this repo co-develops with AI agents, and some of its tooling (git hooks, a
   prose linter, frozen thresholds) applies to humans too. Read this before
   your first commit surprises you.

## The three rules you will hit first

- **`pnpm gate` must pass** (run it in `app/`). Paste its output in your PR.
  No gate output, no review.
- **Never lower a threshold.** Coverage floors and complexity caps live in
  `app/gate-thresholds.json` and only ever tighten/raise.
- **Delete superseded content in the same change that supersedes it.** No
  archived copies, no "old_" files, no dead flags.

## Where decisions live

- `.SPEC.md`, the binding spec. Docs explain, the spec decides.
- `docs/standards/`, code style, testing, accessibility, prose style.
- `CLAUDE.md`, the rules AI agents follow here. Humans get the friendlier
  version in the docs above, but the rules are the same rules.

Questions? Open an issue, the templates guide you.
