---
type: Standard
title: TypeScript Testing Standards
description: "Vitest, Testing Library and Playwright standards: TDD, the CRAP gate, the E2E layer, and visual regression."
tags: [standards, testing, typescript]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/testing-ts.md
---

# Testing Standards: TypeScript

## Test-Driven Development (TDD)

All implementation follows the TDD cycle:

```
1. RED:    Write a failing test
2. GREEN:  Write minimal code to pass
3. REFACTOR: Clean up while tests stay green
```

## Frameworks

| Type        | Framework                | When to Use                               |
| ----------- | ------------------------ | ----------------------------------------- |
| Unit        | Vitest                   | Business logic, utilities, pure functions |
| Component   | Testing Library + Vitest | React components, user interactions       |
| Integration | Vitest                   | API routes, data flows, multi-module      |
| E2E         | Playwright               | Full user flows, browser interactions     |

## Test Quality Rules

### Every task MUST have:

- Explicit test scenarios (named, with expected behavior)
- Minimum test type counts (defined in task brief)
- AC-to-test mapping (every acceptance criterion has a test)

### Tests MUST be:

- **Deterministic** -- same input, same result, every time
- **Independent** -- no test depends on another test's state
- **Fast** -- unit tests < 100ms each
- **Readable** -- test name describes the scenario completely

### Tests MUST NOT:

- Mock business logic (only mock at system boundaries)
- Use `any` type assertions
- Have conditional logic (if/else in tests)
- Share mutable state between tests

## Naming Convention

```typescript
describe("ComponentOrFunction", () => {
  describe("methodOrBehavior", () => {
    it("should [expected behavior] when [condition]", () => {
      // Arrange: set up test data
      // Act: perform the action
      // Assert: verify the result
    });
  });
});
```

## Coverage and the CRAP gate

Coverage is not gated on its own. The v8 run (`pnpm test`) measures it, and the
**CRAP gate** consumes it: MACHINE-ENFORCED by `pnpm crap`, threshold 30, run in CI after `pnpm gate`.
CRAP is `CC² × (1 − coverage)³ + CC` per function, so an uncovered complex function fails
the build while an uncovered trivial one does not. That is the intended shape: coverage
matters where complexity is.

Scope is `src/ui` + `src/lib` + `src/app` (`app/vitest.config.ts`), so route handlers and
store logic count toward the headline number, not only components.

**The threshold is never raised.** Over the line means refactor or add tests.

Coverage floors are **MACHINE-ENFORCED** (`pnpm test`): statements 83 / branches 81 /
functions 81 / lines 85, read from `app/gate-thresholds.json` by `vitest.config.ts` and
guarded by the tripwire test. See `.SPEC.md` §11. Ratchet upward only.

## Mocking Strategy

### Always Mock:

- External HTTP APIs. No mocking library exists here. Stub the module boundary
- Time-dependent functions (`vi.useFakeTimers()`)
- Random number generation (use seeded generators)
- File system operations

### Never Mock:

- Business logic functions
- Utility/helper functions
- React component rendering
- State management internals

## E2E: the Playwright layer

Everything lives in `app/e2e/`, outside `src/`, so it never runs inside `pnpm test`
(which runs in CI with no stack). Three projects, one config
(`app/e2e/playwright.config.ts`):

| Project  | Runs                            | What it defends                                            |
| -------- | ------------------------------- | ---------------------------------------------------------- |
| `api`    | `pnpm e2e`                      | `.SPEC.md` §8 contracts that `openapi.json` cannot express |
| `app`    | `pnpm e2e`                      | persona scenarios in Chromium against the running stack    |
| `visual` | `pnpm e2e:visual` (Docker only) | screenshot regression                                      |

```bash
docker compose up -d      # the suite drives the REAL stack, never a mock
pnpm e2e                  # api + app
pnpm e2e:visual           # screenshots, inside the Linux container
pnpm e2e:update           # re-baseline screenshots, same container
E2E_BASE_URL=… pnpm e2e   # default http://localhost:3001
```

**Run against the running stack, never a mocked one.** A mocked response cannot catch
a broken query, a bad migration or an auth failure: the bugs the store swap actually
introduces. `globalSetup` (`app/e2e/preflight.ts`) fails with one sentence when the
stack is down, instead of a wall of identical timeouts.

**Chaos must be off.** `.SPEC.md` §8 forbids chaos injection during functional and
integration runs. An injected 1% 504 is indistinguishable from a real regression.
Preflight reads `GET /api/v1/health` and refuses to start the suite unless
`chaos.mode` is `off`. The preflight asserts this rather than assumes it.

### Persona helpers, not page objects

Write scenarios as the `.SPEC.md` §3 personas doing things, so a spec reads like
Given/When/Then without Cucumber's step-definition layer (which drifts from the code it
describes) and without a page-object framework:

```typescript
const architect = asArchitect(page);
await architect.opens("entities");
await architect.inspects("Order placed");
await architect.sees("Relations");
```

- Helpers live in `app/e2e/personas.ts` and **wrap** Playwright rather than hiding it.
  A scenario can drop to raw `page` at any point, and a failure points at real code.
- One `await` per line. A `.opens().inspects()` dot-chain needs a promise queue, and a
  queue puts every stack trace inside the queue runner instead of on the line that broke.
- Add a verb to the persona only when a second scenario needs it. No fixture DSL.

### Selectors

Query the way a user perceives the page: `getByRole`, `getByLabel`, `getByText`.
This app carries **no `data-testid` attributes at all** and does not need them: every
interactive element is already reachable by role and accessible name (`aria-label`
on the canvas, `Pagination` on the paging strip, the table's `aria-label`). A test
that cannot find its target by role usually reports an accessibility gap.
Fix the markup, do not add a test hook.

### Accessibility

Wired, and part of `pnpm e2e` (`app/e2e/specs/accessibility.spec.ts`): axe against every
covered surface, zero violations. Surfaces, exclusions and the rules that hold are in
[`accessibility.md`](accessibility.md). That document owns the record.

## Proving a test can fail

There is no mutation-testing tool here, so the discipline replaces it: **show the test red
before you make it green.** For a fix, that means reproducing the bug in a test first. For
a guard, delete the guard and watch the test catch it.

A test nobody has seen fail is not evidence. Three tests that could not fail shipped in
one week of this build: a tautology, a probe with reversed arguments, and a guard asserted
against its own re-implementation. Cheap mutation by hand catches exactly those.

## Visual Regression

Visual regression is the **design-token conformance** check: a drifted screenshot signals that
a component's rendered colour / type / spacing / motion no longer matches the design system in
[`design/design.md`](design/design.md) (the source compiled from `tokens.md` /
`color.md` / `typography.md` / motion). Because every component consumes
design tokens as CSS custom properties, never hard-coded values (see
[`accessibility.md`](accessibility.md)), a baseline diff is the cheapest signal of a
bypassed token or a regressed token value.

The suite captures whole product surfaces against a committed baseline
(`app/e2e/visual/surfaces.spec.ts`). Component-state coverage lives in Storybook, which
already renders every state. Duplicating it here would mean two places to update for one
design change. Surfaces get added as features land. The first set is deliberately small.

### Captures ALWAYS happen inside Linux/Docker

Locally and in CI alike:

```bash
pnpm e2e:visual    # compare against the baseline
pnpm e2e:update    # re-baseline, same container
```

Both wrap `docker run … mcr.microsoft.com/playwright:v<version>-noble`, joined to the
compose network so the app is reachable at `http://app:3000`.

- macOS and Linux hint fonts differently. A baseline captured on a Mac fails forever on
  a Linux runner, so the visual project **skips itself unless `process.platform` is
  `linux`**. A `-darwin` baseline can therefore never land by accident.
- Architecture matters too. Baselines live under
  `e2e/visual/__screenshots__/{platform}-{arch}/`, because the image runs arm64 on Apple
  silicon and amd64 on most CI runners and those do not produce identical pixels.
  Emulating amd64 on arm64 is not a fix: Chromium fails to make plain HTTP requests
  under qemu.
- The Playwright npm version and the image tag carry the same pinned version. They must
  move together.

### Determinism

- Fixed viewport, `prefers-reduced-motion`, and `mask:` over any region rendering a
  relative timestamp ("2h ago", "Yesterday"). Those rot a baseline on their own
  schedule.
- **No `maxDiffPixelRatio`.** A clean run inside the pinned container diffs to exactly
  zero pixels, so the tolerance is zero. A 1% ratio on a 1280x800 page silently tolerates
  ~10,000 changed pixels. Measured: a heading letter-spacing regression moves 965 of
  them. A tolerance that large is not a gate.
- The suite excludes surfaces whose layout is non-deterministic (the force-directed
  Explore canvas) rather than tolerating them.

### CI screenshot-diff gate

- Any unmatched baseline (new or drifted) blocks merge. Upload `test-results/**` so the
  reviewer sees before / after / diff.
- Baselines change only through an intentional `pnpm e2e:update` commit, reviewed like
  any other code change. A drifted baseline is never auto-accepted in CI.

## Performance

No performance gate exists. API benchmarks are inside the MVP arc (`.SPEC.md` §10) and
nothing measures latency, frame rate or Lighthouse scores today.

When one lands: assert a number, do not eyeball a trace, and put the threshold in a
tracked file rather than an environment variable. Until then this section makes no claim.
