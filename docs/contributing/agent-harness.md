---
type: Contributing
title: The agent harness, how AI co-develops this repo
description: What CLAUDE.md, the .claude directory, the git hooks and the frozen thresholds are, and what a human contributor needs to know about them.
tags: [contributing, agents, tooling, claude]
---

Large parts of this codebase were written by AI agents (Claude Code) working
under human direction. That is not a footnote, it shaped the repo's tooling.
This page explains the machinery so none of it surprises you.

**ELI5**: imagine a workshop where robot apprentices do much of the building.
The workshop has unusually strict jigs and checklists, not because the
robots are bad, but because *nobody* gets to say "trust me" here. Humans use
the same jigs. The jigs are the interesting part.

## 1. Why the tooling is strict

An agent can produce plausible code faster than a human can review it. The
defence is to make every claim mechanically checkable:

- "It works" → `pnpm gate` output, pasted verbatim.
- "Tests cover it" → coverage floors that only tighten.
- "I fixed the bug" → the test shown failing first, then passing.
- "The docs are current" → superseded content deleted in the same diff.

Humans inherit these rules not as bureaucracy but because they are the same
proof a human reviewer would want from anyone.

## 2. The map

| Thing | What it is |
| --- | --- |
| `CLAUDE.md` (root) | The standing orders an agent loads every session: run the gate, never raise thresholds, delete superseded content, prove red before green. |
| `.claude/rules/` | Area rules that load only when a change touches their paths (currently migrations and SPARQL). |
| `.claude/settings.json` | Session config: enabled plugins, hooks. Per-developer machinery, not product code. |
| `.claude/worktrees/` | Agents do risky work on isolated git worktrees, then merge back through the same gate as everyone else. |
| `.SPEC.md` | The binding spec. Agents (and humans) record decisions here: docs explain, the spec decides. |
| `prototype.html` | The single-file UI prototyping surface. Mock UI ideas here first, then implement in `app/`, and keep the two in sync. |

## 3. What bites a human contributor

These run on your machine, not only on agents:

- **Pre-commit prose lint** (`app/scripts/prose-lint.mjs`): every Markdown
  file must follow `docs/standards/prose-style.md`. Short sentences, active
  voice, no semicolons in prose. READMEs and standards lint at the strict
  tier.
- **Commit-msg hook**: conventional commit types, subject 72 characters max.
- **The tripwire**: editing `app/gate-thresholds.json` without changing its
  test in the same diff fails the gate. Thresholds only tighten.
- **`nosemgrep` needs a justification comment** on the line above, and
  reviewers check it.

Hooks install from `.githooks/` via the repo's `core.hooksPath`. If a hook
blocks you and you believe the hook is wrong, fix the hook in the same PR.
Never bypass it silently.

## 4. Conventions you will see in the code

- **`ponytail:` comments** mark deliberate simplifications, naming the
  ceiling and the upgrade path. Example from the token migration: tokens have
  no expiry, the comment says so and says when to add it.
- **Comments state constraints, not narration.** A comment tells you the trap
  or the rejected alternative, never what the next line does.
- **`impl-sync` / `mock-ahead` comments in `prototype.html`** track which
  prototype surfaces mirror shipped UI and which are ideas ahead of the
  build.

## 5. Agents as product users

Weave itself serves AI agents over MCP (see [[mcp]]), and the same principle
governs both layers: **agents propose, humans decide**. In the product,
nothing an agent stages merges without a person. In the repo, nothing an
agent writes merges without the gate and a human reviewer. If you take one
idea from this page, take that symmetry.
