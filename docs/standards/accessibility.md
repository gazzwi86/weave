---
type: Standard
title: Accessibility Standards
description: "WCAG 2.1 AA target, keyboard navigation, ARIA conventions, and the axe zero-violations CI gate for all UI surfaces."
tags: [standards, accessibility, frontend]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/accessibility.md
---

# Accessibility Standards

Every UI surface — the dashboard, the Graph Explorer, settings, search, and any AI-assisted
generated UI — targets **WCAG 2.1 Level AA**. Accessibility is not a polish pass: it is a release
gate. A pull request that introduces an axe-core violation on a gated surface does not merge.

## Conformance target

| Requirement | Rule |
|---|---|
| Standard | WCAG 2.1 Level AA on all production UI surfaces |
| Contrast | Text and meaningful UI ≥ 4.5:1 (≥ 3:1 for large text ≥ 24px / 18.66px bold) |
| Reflow | Usable at 320 CSS px wide without horizontal scroll (WCAG 1.4.10) |
| Zoom | No loss of content/function at 200% browser zoom (WCAG 1.4.4) |
| Motion | Honour `prefers-reduced-motion`; force-layout animation and widget streaming transitions must respect it |
| Target size | Interactive targets ≥ 24×24 CSS px (WCAG 2.5.8) |

Colour is never the *only* carrier of meaning. The Graph Explorer node palette and any
status/state colours must each pair colour with a text label or shape in a visible **legend**.

## Keyboard navigation

Every interactive element is reachable and operable by keyboard alone. No mouse-only paths.

### General rules

- Logical tab order follows visual/reading order; never use positive `tabIndex`. Use `0` to
  make a non-native control focusable and `-1` only for programmatic focus targets.
- Visible focus indicator on every focusable element (WCAG 2.4.7) — never `outline: none`
  without a replacement focus ring meeting 3:1 contrast.
- Modals/overlays trap focus *while open* (focus moves in on open, returns to the trigger on
  close) and close on `Escape`.
- App shortcuts (Cmd+K prompt bar, Cmd/Ctrl+0 fit-to-screen) must `preventDefault` **only when
  their surface owns focus** — never silently swallow a browser shortcut globally.

### Graph canvas — pan/zoom keyboard equivalents

The force-directed canvas is the one surface that need not be fully screen-reader navigable in
v1, but it **must not trap keyboard focus** and **must provide keyboard equivalents for every
pointer interaction**.

| Pointer interaction | Required keyboard equivalent |
|---|---|
| Scroll / pinch zoom | `+` / `-` zoom in/out while canvas focused; `Cmd/Ctrl+0` fit-to-screen |
| Drag pan | Arrow keys pan the viewport while canvas focused |
| Click node (spotlight + side panel) | Tab into a node list / focus a node then `Enter` to spotlight and open the side panel |
| Mouse hover label reveal | Focus reveals the same label that hover reveals |

- The canvas container is a focusable region (`tabIndex={0}`) with a `role` and an
  `aria-label` describing the graph and its node/edge count.
- Tab must be able to *leave* the canvas (focus moves to the next surface element); the canvas
  may not capture Tab.
- The side panel, search overlay, and filter sidebar are fully keyboard-navigable and
  ARIA-labelled (not subject to the canvas v1 exemption).

## ARIA conventions

- **Prefer native semantics.** Use `<button>`, `<a href>`, `<nav>`, `<table>`, `<dialog>`
  before reaching for ARIA. ARIA supplements native elements; it does not replace them.
- **Landmarks.** One `<main>` per view; navigation in `<nav>`; use the `role="tablist"` /
  `role="tab"` / `aria-selected` pattern for tabs.
- **Names.** Every control has an accessible name — visible `<label>` (associated via `for`/
  `id`), `aria-label`, or `aria-labelledby`. Icon-only buttons must carry an `aria-label`.
- **Live regions.** Streamed/async content announces via `aria-live`:
  - Dashboard widget streaming → `aria-live="polite"` on the widget region so the streaming
    header / "data source unavailable" state / stale-data badge are announced.
  - Toasts / notifications → `aria-live="polite"`; errors blocking an action → `role="alert"`.
- **State.** Reflect interactive state with the matching ARIA attribute: `aria-expanded`,
  `aria-selected`, `aria-pressed`, `aria-current`, `aria-busy` (during widget streaming),
  `aria-invalid` + `aria-describedby` on form fields with validation errors.
- **Hidden content.** Decorative SVG/icons get `aria-hidden="true"`; off-screen content uses
  `display:none`/`hidden`, never just visual offset, unless it is an intentional
  visually-hidden label utility.

## CI gate — axe zero violations (policy)

**Zero axe-core violations on gated surfaces is a hard release gate.** This is policy, not a
recommendation.

- **What actually runs:** `app/e2e/specs/accessibility.spec.ts`, `@axe-core/playwright`'s
  `AxeBuilder` against the real running app (no mocked DOM — axe needs real computed styles
  and a real accessibility tree), authenticated via the existing E2E persona sessions
  (`e2e/personas.ts`). There is no `vitest-axe`/`jest-axe` unit layer and no Lighthouse CI job
  in this repo — both were previously claimed here with nothing backing them; deleted rather
  than left aspirational.
- **Scope:** the five authenticated §3 surfaces (overview, explore, entities, glossary,
  versions) plus `/sign-in`, the one page every persona reaches before a session exists.
- **Assertion:** each surface asserts zero violations at `serious`/`critical`/`moderate` impact
  (`results.violations.filter(...).toEqual([])`). A violation fails the job.
- **Current status: RED.** All six surfaces fail as of 2026-07-26 — the gate reports real,
  reproducible findings rather than being tuned to pass:
  - `color-contrast` (serious) — every surface (7–33 nodes each), design-token contrast, not a
    graph-canvas or E2E-harness issue.
  - `heading-order` / `page-has-heading-one` (moderate) — every surface, an `h6` used without
    the intervening levels, or no `h1` present.
  - `scrollable-region-focusable` (serious) — glossary only, a scrollable region with no
    keyboard access.
  - `region` (moderate) — sign-in only, page content not contained by a landmark.
  These are template/markup-level fixes (headings, landmarks, colour tokens), not one-line
  changes and not files this gate's author owns — left failing and reported, per policy: an
  honest red gate beats one narrowed until it's green.

## Definition of done (per UI surface)

- [ ] Reachable and operable by keyboard alone; visible focus on every control.
- [ ] All interactive elements have accessible names; state reflected via ARIA.
- [ ] Contrast ≥ 4.5:1 (3:1 large); meaning never colour-only (legend present).
- [ ] Modals trap + restore focus and close on Escape; no global shortcut capture.
- [ ] Async/streaming regions announce via `aria-live`; errors via `role="alert"`.
- [ ] `prefers-reduced-motion` honoured.
- [ ] `@axe-core/playwright` returns zero violations on the surface in CI.
