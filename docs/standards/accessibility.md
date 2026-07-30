---
type: Standard
title: Accessibility Standards
description: "WCAG 2.1 AA target, keyboard navigation, ARIA conventions, and the axe zero-violations CI gate for all UI surfaces."
tags: [standards, accessibility, frontend]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/accessibility.md
---

# Accessibility Standards

Every UI surface (the dashboard, the Graph Explorer, settings, search, and any AI-assisted
generated UI) targets **WCAG 2.1 Level AA**. Accessibility is not a polish pass: it is a release
gate. A pull request that introduces an axe-core violation on a gated surface does not merge.

## Conformance target

**ADVISORY**: the axe gate below machine-checks a subset (contrast, ARIA validity) on the ten gated surfaces. Reflow, zoom, target size and legends are reviewer-checked.

| Requirement | Rule                                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| Standard    | WCAG 2.1 Level AA on all production UI surfaces                                                          |
| Contrast    | Text and meaningful UI ≥ 4.5:1 (≥ 3:1 for large text ≥ 24px / 18.66px bold)                              |
| Reflow      | Usable at 320 CSS px wide without horizontal scroll (WCAG 1.4.10)                                        |
| Zoom        | No loss of content/function at 200% browser zoom (WCAG 1.4.4)                                            |
| Motion      | Honour `prefers-reduced-motion`. Force-layout animation and widget streaming transitions must respect it |
| Target size | Interactive targets ≥ 24×24 CSS px (WCAG 2.5.8)                                                          |

Colour is never the _only_ carrier of meaning. The Graph Explorer node palette and any
status/state colours must each pair colour with a text label or shape in a visible **legend**.

## Keyboard navigation

**ADVISORY**: the e2e specs exercise parts of this (e.g. the governance row tab-through), but no command asserts every rule here.

Every interactive element is reachable and operable by keyboard alone. No mouse-only paths.

### General rules

- Logical tab order follows visual/reading order. Never use positive `tabIndex`. Use `0` to
  make a non-native control focusable and `-1` only for programmatic focus targets.
- Visible focus indicator on every focusable element (WCAG 2.4.7): never `outline: none`
  without a replacement focus ring meeting 3:1 contrast.
- Modals/overlays trap focus _while open_ (focus moves in on open, returns to the trigger on
  close) and close on `Escape`.
- App shortcuts (Cmd+K prompt bar, Cmd/Ctrl+0 fit-to-screen) must `preventDefault` **only when
  their surface owns focus**. Never silently swallow a browser shortcut globally.

### Graph canvas: pan/zoom keyboard equivalents

The force-directed canvas is the one surface that need not be fully screen-reader navigable in
v1, but it **must not trap keyboard focus** and **must provide keyboard equivalents for every
pointer interaction**.

| Pointer interaction                 | Required keyboard equivalent                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------- |
| Scroll / pinch zoom                 | `+` / `-` zoom in/out while canvas focused. `Cmd/Ctrl+0` fit-to-screen                |
| Drag pan                            | Arrow keys pan the viewport while canvas focused                                      |
| Click node (spotlight + side panel) | Tab into a node list / focus a node then `Enter` to spotlight and open the side panel |
| Mouse hover label reveal            | Focus reveals the same label that hover reveals                                       |

- The canvas container is a focusable region (`tabIndex={0}`) with a `role` and an
  `aria-label` describing the graph and its node/edge count.
- Tab must be able to _leave_ the canvas (focus moves to the next surface element). The canvas
  may not capture Tab.
- The side panel, search overlay, and filter sidebar are fully keyboard-navigable and
  ARIA-labelled (not subject to the canvas v1 exemption).

## ARIA conventions

**ADVISORY**: axe catches invalid/missing ARIA on gated surfaces. The conventions themselves are reviewer-checked.

- **Prefer native semantics.** Use `<button>`, `<a href>`, `<nav>`, `<table>`, `<dialog>`
  before reaching for ARIA. ARIA supplements native elements. It does not replace them.
- **Landmarks.** One `<main>` per view. Navigation in `<nav>`. Use the `role="tablist"` /
  `role="tab"` / `aria-selected` pattern for tabs.
- **Names.** Every control has an accessible name: visible `<label>` (associated via `for`/
  `id`), `aria-label`, or `aria-labelledby`. Icon-only buttons must carry an `aria-label`.
- **Live regions.** Streamed/async content announces via `aria-live`:
  - Dashboard widget streaming → `aria-live="polite"` on the widget region, so the region
    announces the streaming header, the "data source unavailable" state and the stale-data
    badge.
  - Toasts / notifications → `aria-live="polite"`. Errors blocking an action → `role="alert"`.
- **State.** Reflect interactive state with the matching ARIA attribute: `aria-expanded`,
  `aria-selected`, `aria-pressed`, `aria-current`, `aria-busy` (during widget streaming),
  `aria-invalid` + `aria-describedby` on form fields with validation errors.
- **Hidden content.** Decorative SVG/icons get `aria-hidden="true"`. Off-screen content uses
  `display:none`/`hidden`, never just visual offset, unless it is an intentional
  visually-hidden label utility.

## CI gate: axe zero violations (policy)

**MACHINE-ENFORCED** (`pnpm e2e`). `e2e/specs/accessibility.spec.ts` runs in the `app` Playwright project against the real stack.

**Zero axe-core violations on gated surfaces is a hard release gate.** This is policy, not a
recommendation.

- **What actually runs:** `app/e2e/specs/accessibility.spec.ts`, `@axe-core/playwright`'s
  `AxeBuilder` against the real running app (no mocked DOM: axe needs real computed styles
  and a real accessibility tree), authenticated via the existing E2E persona sessions
  (`e2e/personas.ts`). There is no `vitest-axe`/`jest-axe` unit layer and no Lighthouse CI job
  in this repo. This document previously claimed both with nothing backing them. The claims
  came out rather than stay aspirational.
- **Scope: TEN surfaces.** The five authenticated §3 surfaces (overview, explore, entities,
  glossary, versions) plus `/sign-in`, the one page every persona reaches before a session
  exists. Since 2026-07-30 the gate also covers `/wiki`, `/governance?tab=rules`,
  `/interviews` and `/settings/members`. The first build of the gate measured those four but
  excluded them. They are in it now, at the same zero. The number only ever goes up: narrowing
  this list, or adding an axe exclusion to make a surface pass, is the one change this policy
  forbids outright.
- **Assertion:** each surface asserts zero violations at `serious`/`critical`/`moderate` impact
  (`results.violations.filter(...).toEqual([])`). A violation fails the job.
- **Resting state, not mid-animation.** The gate calls
  `page.emulateMedia({ reducedMotion: "reduce" })`, the same thing `e2e/visual/surfaces.spec.ts`
  does. axe samples computed style once. The auth shell's nested entrance animations (`fade-in` on
  the backdrop × `pop-in` on the card) multiply to ~0.55 effective opacity while they run, which
  reported 7 `color-contrast` nodes on `/sign-in` that do not exist a moment later. Both animations
  declare `motion-reduce:animate-none`, so this pins the _resting_ state, which is what 1.4.3 is
  about. It suppresses no real finding: the reduced-motion and default runs returned identical
  violation IDs and node counts on all five workspace surfaces.
- **Current status: GREEN** as of 2026-07-30: all **ten** surfaces at zero, measured against a
  container built from HEAD. What the four newly-gated surfaces failed on, and what fixed
  it (before → after, real axe output in the commit):
  - `nested-interactive` (serious, ×5, /governance): `RuleRow` was a `role="button"` div with
    the per-row Edit and Retire buttons **inside** it. Not cosmetic: the row announces as one
    button and its two controls are unreachable through its own semantics. The disclosure is a
    real `<button>` now and the two actions are its siblings, which also deleted the hand-rolled
    Enter/Space handler and the `stopPropagation` wrappers the nesting needed.
    `e2e/specs/accessibility.spec.ts` tabs through it: the axe rule going quiet is not on its
    own proof that a keyboard user can operate the row.
  - `landmark-one-main` / `landmark-no-duplicate-banner` / `landmark-unique` / `region`
    (moderate, ×5 across /wiki and /interviews): both templates rooted in a `<div>`, which
    left `PageHeader`'s `<header>` outside every landmark, and a `<header>` outside
    main/aside/section/article **is** a `banner`, so it collided with the Topbar's. Both now
    root in `<main>` like every other template, and `WikiTemplate`'s two `<aside>`s carry
    distinct `aria-label`s (an unnamed `complementary` landmark cannot be told from another one).
  - `color-contrast` (serious, ×9): three usages, no token changed.
    `KChip`'s `dimmed` state was `opacity-[.38]` = **1.81:1**, and opacity on text can never
    clear AA because it fades the foreground toward the background by construction. It is real
    colours now (`--color-text-subtle` on `--color-raised`, 4.67:1). `SeverityBadge`'s 12%
    danger tint was **4.4:1** → 8% = 4.59:1, the same fix `design/color.md` already records for
    the `ProposalCard` DEL chip. A kind hue used as 11.5px text on `bg-overlay` was **3.72:1**
    (`component` `#3272FB`) → the hue is an `aria-hidden` dot at the ≥3:1 non-text floor and the
    label is `--color-text-muted`. `design/color.md` only guarantees the kind ramp on the base
    navy, which is not what the chip sits on.
- What the first red run (2026-07-26) found on the original six, and what fixed it:
  - `color-contrast` (serious, 97 nodes): one root cause: `--color-text-subtle` `#5C6779` at
    3.22:1 on `--color-surface`, used as tertiary body text at 11.5-13.5px. **Token lifted to
    `#7A8598`** (4.95:1 on surface, see `design/color.md`). Residuals fixed at the usage site:
    overlay-backed pills → `--color-text-muted` (subtle is 4.25 on `overlay`). A `KChip` count at
    `opacity-60`. The `ProposalCard` DEL chip's 14% danger tint → 8%.
  - `heading-order` / `page-has-heading-one` (moderate): every `h6` section header in `src/ui`
    became an `h2` (Tailwind preflight resets heading type, so this is markup-only, zero pixels).
    `ExploreTemplate` is pure canvas with no `PageHeader`, so it carries an `sr-only` `h1`.
  - `scrollable-region-focusable` (serious): the coverage-gap lists in `GlossaryTemplate` and
    `WikiTemplate` (same shape, both fixed) took `tabIndex={0}` + `role="group"` + `aria-label`.
  - `region` (moderate): `AuthScreen`'s card is now a `<main>`, covering sign-in / sign-up /
    check-email in one place.

## Definition-of-done (per UI surface)

**ADVISORY**, except the final item, which is **MACHINE-ENFORCED** (`pnpm e2e`).

- [ ] Reachable and operable by keyboard alone. Visible focus on every control.
- [ ] All interactive elements have accessible names. State reflected via ARIA.
- [ ] Contrast ≥ 4.5:1 (3:1 large). Meaning never colour-only (legend present).
- [ ] Modals trap + restore focus and close on Escape. No global shortcut capture.
- [ ] Async/streaming regions announce via `aria-live`. Errors via `role="alert"`.
- [ ] `prefers-reduced-motion` honoured.
- [ ] `@axe-core/playwright` returns zero violations on the surface in CI.
