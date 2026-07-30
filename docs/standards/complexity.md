---
type: Standard
title: Complexity Gates
description: "Cyclomatic and cognitive complexity budgets enforced across the codebase."
tags: [standards, complexity]
timestamp: 2026-06-29T00:00:00Z
resource: docs/standards/complexity.md
---

# Complexity gates

**Complexity as a budget.** Every project in this codebase enforces the gates below.
Waivers are permitted only with a non-empty reason string logged to
`.claude/state/complexity-waivers.md` for human audit.

The goal is **human comprehension debt management.** Code a machine can parse
but a human cannot is a failure mode — large functions, deep nesting, many
parameters, long files. These gates keep the surface understandable.

## Thresholds

**ADVISORY** — except cyclomatic and cognitive complexity, which are **MACHINE-ENFORCED** (`pnpm lint`) — both at **15** in `app/eslint.config.mjs`, not the 10 shown below. Function/file length, params and nesting have no configured rule.

| Metric | Threshold | Rationale |
|---|---|---|
| Cyclomatic complexity per function | ≤ 10 | McCabe's classic boundary; above this, paths become unmanageable |
| Cognitive complexity per function | ≤ 15 | Sonar's scale; tracks *felt* difficulty, not just branches |
| Function length | ≤ 50 lines | Forces single-responsibility |
| File length | ≤ 300 lines | Forces module decomposition |
| Max function parameters | ≤ 5 | Above this, use an object / struct / record arg |
| Max nesting depth | ≤ 4 | Deeper = extract a helper |

## Enforcement (TypeScript)

**MACHINE-ENFORCED** (`pnpm lint`) for the first two rows only; the remaining four rules are not in `app/eslint.config.mjs` and are **ADVISORY**.

| Metric | Tool / rule |
|---|---|
| Cyclomatic | `eslint-plugin-sonarjs` `cyclomatic-complexity` |
| Cognitive | `eslint-plugin-sonarjs` `cognitive-complexity` |
| Fn length | `max-lines-per-function` |
| File length | `max-lines` |
| Params | `max-params` |
| Nesting | `max-depth` |

## CI enforcement

**ADVISORY** — the waiver-reason mechanic below is not machine-checked; a bare `eslint-disable` passes lint today. Downgraded from a claimed gate (spec F3).

CI fails if any metric is exceeded without a waiver comment carrying a
non-empty reason. Example waiver syntax:

```ts
// eslint-disable-next-line sonarjs/cognitive-complexity -- allow-complex reason="parser table for legacy format, unrolling hurts readability"
function parseLegacyPayload(input: string) { ... }
```

## Waiver log

**ADVISORY** — fictional as described: `.claude/state/complexity-waivers.md` does not exist and no CI step mirrors waivers. Downgraded from a claimed gate (spec F3).

Every waiver is mirrored to `.claude/state/complexity-waivers.md` during CI:

```markdown
## {{YYYY-MM-DD}} — {{commit sha}}

- `src/parser.ts:42` cognitive-complexity
  - Reason: "parser table for legacy format, unrolling hurts readability"
  - Author: {{git committer}}
```

QA reviews this log as part of Category 11 (Complexity). Patterns repeated
across multiple files are flagged for refactor in the QA report.

## Why ranges, not precise values

These are **soft floors** for human comprehension, not objective truth. A
function at cyclomatic 9 is not universally "easier" than one at 11. Use the
gates to catch 30+ cyclomatic gremlins, not to moralise about 10 vs 11. The
waiver mechanism exists precisely so honest edge cases get through with a
written justification instead of via disabled rules scattered across the repo.

---

*Tool configuration: [`tooling-ts.md`](tooling-ts.md).*
