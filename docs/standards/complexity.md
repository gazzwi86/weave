---
type: Standard
title: Complexity Gates
description: "The complexity budgets that are enforced, what they are for, and what is only advice."
tags: [standards, complexity]
timestamp: 2026-07-30T00:00:00Z
resource: docs/standards/complexity.md
---

# Complexity gates

**Complexity as a budget.** The point is human comprehension debt: code a machine can
parse but a person cannot is a failure mode. Two budgets are enforced, one score tracks
the trend, and everything else here is advice.

## MACHINE-ENFORCED

| Budget                             | Limit | Enforced by                                  |
| ---------------------------------- | ----- | -------------------------------------------- |
| Cyclomatic complexity per function | ≤ 15  | ESLint `complexity` — `pnpm lint`            |
| Cognitive complexity per function  | ≤ 15  | `sonarjs/cognitive-complexity` — `pnpm lint` |
| CRAP score per function            | ≤ 30  | `pnpm crap`, inside `pnpm quality`           |

Configuration is `app/eslint.config.mjs`. Both ESLint budgets are errors, not warnings,
and `pnpm lint` is the first step of the gate.

CRAP is the one that tracks the trend: `CC² × (1 − coverage)³ + CC`, so complexity is only
tolerated where tests cover it. **A rising CRAP score is a complexity smell.** Refactor or
add tests. Never raise the threshold — it lives in `app/gate-thresholds.json`, the tripwire test
asserts it, and a Semgrep rule blocks reading it from the environment.

## ADVISORY

No rule enforces these. They are review guidance, and a reviewer may cite them:

- Function length ≤ 50 lines — a longer one is usually doing two things.
- File length ≤ 300 lines — a longer one is usually two modules.
- Parameters ≤ 5 — past that, pass an object.
- Nesting depth ≤ 4 — deeper wants a helper.

## Waivers

An `eslint-disable` comment must carry a reason on the same line. There is no waiver log
and no CI mirror of waivers; the diff is the record, which is why the reason has to be in
it. A disable with no reason is a review blocker.

## Why the numbers are soft

A function at 14 is not universally easier than one at 16. The budgets exist to catch the
30-plus gremlins, not to moralise about a point either side of the line.

---

_Tool configuration: [`linting.md`](linting.md), [`tooling-ts.md`](tooling-ts.md)._
