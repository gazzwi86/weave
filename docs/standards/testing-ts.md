---
type: Standard
title: TypeScript Testing Standards
description: "Vitest, Testing Library, and Playwright testing standards: TDD, coverage, mutation testing, visual regression, and performance budgets."
tags: [standards, testing, typescript]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/testing-ts.md
---

# Testing Standards — TypeScript

**ADVISORY** — whole document, except the sections labelled below.

## Test-Driven Development (TDD)

All implementation follows the TDD cycle:

```
1. RED:    Write a failing test
2. GREEN:  Write minimal code to pass
3. REFACTOR: Clean up while tests stay green
```

## Frameworks

| Type | Framework | When to Use |
|------|-----------|-------------|
| Unit | Vitest | Business logic, utilities, pure functions |
| Component | Testing Library + Vitest | React components, user interactions |
| Integration | Vitest | API routes, data flows, multi-module |
| E2E | Playwright | Full user flows, browser interactions |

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
describe('ComponentOrFunction', () => {
  describe('methodOrBehavior', () => {
    it('should [expected behavior] when [condition]', () => {
      // Arrange: set up test data
      // Act: perform the action
      // Assert: verify the result
    });
  });
});
```

## Coverage Thresholds

**ADVISORY** — the table below is fictional today: `pnpm test` measures coverage but `app/vitest.config.ts` configures **no thresholds**, so nothing blocks. The complexity-weighted gate that does block is CRAP (`pnpm crap`, in `pnpm quality`). Coverage floors are being frozen as part of the `pnpm gate` work; relabel when they exist. Downgraded from a claimed gate (spec F3).

| Metric | Minimum | Enforcement |
|--------|---------|-------------|
| Line | 80% | CI blocks merge |
| Branch | 75% | CI warns |
| Function | 80% | CI blocks merge |

## Mocking Strategy

### Always Mock:
- External HTTP APIs (use MSW)
- Time-dependent functions (use `vi.useFakeTimers()`)
- Random number generation (use seeded generators)
- File system operations

### Never Mock:
- Business logic functions
- Utility/helper functions
- React component rendering
- State management internals

## E2E — the Playwright layer

**MACHINE-ENFORCED** (`pnpm e2e`) — api + app projects against the real stack; visual via `pnpm e2e:visual`.

Everything lives in `app/e2e/`, outside `src/`, so it never runs inside `pnpm test`
(which runs in CI with no stack). Three projects, one config
(`app/e2e/playwright.config.ts`):

| Project | Runs | What it defends |
|---------|------|-----------------|
| `api` | `pnpm e2e` | `.SPEC.md` §8 contracts that `openapi.json` cannot express |
| `app` | `pnpm e2e` | persona scenarios in Chromium against the running stack |
| `visual` | `pnpm e2e:visual` (Docker only) | screenshot regression |

```bash
docker compose up -d      # the suite drives the REAL stack, never a mock
pnpm e2e                  # api + app
pnpm e2e:visual           # screenshots, inside the Linux container
pnpm e2e:update           # re-baseline screenshots, same container
E2E_BASE_URL=… pnpm e2e   # default http://localhost:3001
```

**Run against the running stack, never a mocked one.** A mocked response cannot catch
a broken query, a bad migration or an auth failure — the bugs the store swap actually
introduces. `globalSetup` (`app/e2e/preflight.ts`) fails with one sentence when the
stack is down, instead of a wall of identical timeouts.

**Chaos must be off.** `.SPEC.md` §8 forbids chaos injection during functional and
integration runs; an injected 1% 504 is indistinguishable from a real regression.
Preflight reads `GET /api/v1/health` and refuses to start the suite unless
`chaos.mode` is `off`. This is asserted, not assumed.

### Persona helpers, not page objects

Scenarios are written as the `.SPEC.md` §3 personas doing things, so a spec reads like
Given/When/Then without Cucumber's step-definition layer (which drifts from the code it
describes) and without a page-object framework:

```typescript
const architect = asArchitect(page);
await architect.opens("entities");
await architect.inspects("Order placed");
await architect.sees("Relations");
```

- Helpers live in `app/e2e/personas.ts` and **wrap** Playwright rather than hiding it —
  a scenario can drop to raw `page` at any point, and a failure points at real code.
- One `await` per line. A `.opens().inspects()` dot-chain needs a promise queue, and a
  queue puts every stack trace inside the queue runner instead of on the line that broke.
- Add a verb to the persona only when a second scenario needs it. No fixture DSL.

### Selectors

Query the way a user perceives the page — `getByRole`, `getByLabel`, `getByText`.
This app carries **no `data-testid` attributes at all** and does not need them: every
interactive element is already reachable by role and accessible name (`aria-label`
on the canvas, `Pagination` on the paging strip, the table's `aria-label`). A test
that cannot find its target by role is usually reporting an accessibility gap —
fix the markup, don't add a test hook.

### Accessibility

**MACHINE-ENFORCED** (`pnpm e2e`) — wired since 2026-07: `e2e/specs/accessibility.spec.ts`
asserts zero axe violations on ten surfaces. See `accessibility.md` for the gate policy.

## Mutation Testing

**ADVISORY** — fictional today: Stryker is not installed and no `stryker.config.mjs` exists. Downgraded from a claimed gate (spec F3).

Mutation testing verifies test quality, not just coverage. Mandate ≥ 60% mutation score.

**Tool:** [Stryker](https://stryker-mutator.io/) with `@stryker-mutator/vitest-runner`.

```bash
npx stryker run
```

**`stryker.config.mjs`:**

```js
export default {
  testRunner: 'vitest',
  coverageAnalysis: 'perTest',
  mutate: ['src/**/*.ts', '!src/**/*.test.ts', '!src/**/*.d.ts'],
  thresholds: { high: 80, low: 70, break: 65 },
};
```

**Principle:** A mutation that survives (is not killed by any test) reveals a test gap — either a missing assertion or a missing scenario. When Stryker surfaces a surviving mutant, add a test that catches it rather than raising the threshold.

## Visual Regression

**MACHINE-ENFORCED** (`pnpm e2e:visual`) — zero-pixel-tolerance baselines inside the pinned Linux container; re-baseline with `pnpm e2e:update`.

Visual regression is the **design-token conformance** check: a drifted screenshot signals that
a component's rendered colour / type / spacing / motion no longer matches the design system in
[`design/design.md`](design/design.md) (the source compiled from `tokens.md` /
`color.md` / `typography.md` / motion). Because every component consumes
design tokens as CSS custom properties — never hard-coded values (see
[`accessibility.md`](accessibility.md)) — a baseline diff is the cheapest signal that a token was
bypassed or a token value regressed.

Whole product surfaces are captured against a committed baseline
(`app/e2e/visual/surfaces.spec.ts`). Component-state coverage lives in Storybook, which
already renders every state; duplicating it here would mean two places to update for one
design change. Surfaces get added as features land — the first set is deliberately small.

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
  `linux`** — a `-darwin` baseline cannot be committed by accident.
- Architecture matters too. Baselines are stored under
  `e2e/visual/__screenshots__/{platform}-{arch}/`, because the image runs arm64 on Apple
  silicon and amd64 on most CI runners and those do not produce identical pixels.
  Emulating amd64 on arm64 is not a fix — Chromium fails to make plain HTTP requests
  under qemu.
- The Playwright npm version and the image tag are pinned to the same version. They must
  move together.

### Determinism

- Fixed viewport, `prefers-reduced-motion`, and `mask:` over any region rendering a
  relative timestamp ("2h ago", "Yesterday") — those rot a baseline on their own
  schedule.
- **No `maxDiffPixelRatio`.** A clean run inside the pinned container diffs to exactly
  zero pixels, so the tolerance is zero. A 1% ratio on a 1280x800 page silently tolerates
  ~10,000 changed pixels; measured, a heading letter-spacing regression moves 965 of
  them. A tolerance that large is not a gate.
- Surfaces whose layout is non-deterministic (the force-directed Explore canvas) are
  excluded rather than tolerated.

### CI screenshot-diff gate

- Any unmatched baseline (new or drifted) blocks merge. Upload `test-results/**` so the
  reviewer sees before / after / diff.
- Baselines change only through an intentional `pnpm e2e:update` commit, reviewed like
  any other code change. A drifted baseline is never auto-accepted in CI.

## Performance / Load Testing

**ADVISORY** — fictional today: no k6 scripts, no Lighthouse CI, no `lighthouserc.json`, and no perf assertions exist in the e2e suite. "A budget that is not enforced is a wish" — these are currently wishes. Downgraded from claimed gates (spec F3).

Performance budgets (p95 latency, fps, node count) are **asserted in CI**, not just
documented. A budget that is not enforced is a wish. Each budget maps to a measurement tool and
a hard threshold that blocks merge when breached.

### Budgets and their assertion mechanism

| Budget | Default target | Asserted by |
|-----------------|----------------|-------------|
| Graph canvas load @ 1k / 10k nodes | ≤ 3 s / ≤ 8 s p95 | Playwright trace |
| Node-drag frame budget | ≤ 16 ms (60 fps) @ 1k nodes | Playwright trace + `requestAnimationFrame` sampling |
| SPARQL SELECT p95 | < 500 ms | k6 threshold |
| Dashboard initial load | ≤ 2 s p95 | Lighthouse + Playwright trace |
| Lighthouse performance score | ≥ 0.8 | Lighthouse CI |

Targets are tagged *default / tunable*; the standard is: the CI threshold reads the
*current agreed* number from a single config; when a target is re-derived, the config changes
in one place and CI follows.

### Front-end interaction budgets — Playwright traces

Capture a trace, then assert on measured durations. Do not eyeball; assert numerically.

```typescript
import { expect, test } from '@playwright/test';

test('canvas loads 1k nodes within p95 budget', async ({ page }) => {
  await page.goto('/graph?fixture=1k');
  const loadMs = await page.evaluate(() => {
    const [nav] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return performance.now() - nav.startTime;
  });
  expect(loadMs).toBeLessThanOrEqual(3000);
});

test('node drag holds 60 fps (16ms frame budget)', async ({ page }) => {
  await page.goto('/graph?fixture=1k');
  const longFrames = await page.evaluate(() => {
    return new Promise<number>((resolve) => {
      let last = performance.now();
      let over = 0;
      let n = 0;
      const tick = () => {
        const now = performance.now();
        if (now - last > 16.7) over += 1;
        last = now;
        if (++n < 120) requestAnimationFrame(tick);
        else resolve(over);
      };
      requestAnimationFrame(tick);
    });
  });
  expect(longFrames).toBeLessThanOrEqual(6); // ≤5% of 120 frames may overrun
});
```

- fps sampling method, hardware, and node/edge counts follow the agreed benchmark
  definition — a perf test must declare which tier it asserts.

### Lighthouse — page-level budgets

Performance and best-practices score as `warn`; **accessibility ≥ 0.9 is an
`error`** and blocks merge. Promote the performance budget to `error` for any page with an
agreed p95 commitment rather than leaving it advisory.

**Bar for the built app — Lighthouse 100 across all four categories.** For the production app UI
(dashboard, Graph Explorer, settings, and any generated UI), the design-system QA gate is **a
Lighthouse score of 100 on every category — performance, accessibility, best-practices, AND
SEO** — not ≥ 0.9. This derives from the design system ([`design/design.md`](design/design.md)):
the rich-but-disciplined motion model (GPU-only transform/opacity, glass/glow reserved to key
surfaces, flat/fast base) exists precisely so Lighthouse-100 and WCAG-AA hold simultaneously.
Set these four as `error` assertions (`minScore: 1.0`) in the app's `lighthouserc.json`; any
category below 100 blocks merge.

### k6 — backend latency / load budgets

API and SPARQL p95 budgets are asserted with [k6](https://k6.io/) `thresholds`. A breached
threshold exits non-zero and fails the CI job.

```javascript
import http from 'k6/http';
import { check } from 'k6';

export const options = {
  vus: 20,
  duration: '1m',
  thresholds: {
    // SPARQL SELECT p95 < 500ms
    'http_req_duration{endpoint:sparql}': ['p(95)<500'],
  },
};

export default function () {
  const res = http.post(
    `${__ENV.BASE_URL}/sparql`,
    'SELECT ?s WHERE { ?s a ?t } LIMIT 10',
    { headers: { 'Content-Type': 'application/sparql-query' }, tags: { endpoint: 'sparql' } },
  );
  check(res, { 'status 200': (r) => r.status === 200 });
}
```

- Thresholds are p95, never average. A test that asserts the mean
  hides tail latency and does not satisfy the budget.
- Load-test node counts and concurrency match the agreed conditions (e.g. 5 concurrent
  users for collaborative cursor sync).
