---
type: DesignStandard
title: Components — Coding Standard
description: "The visual and interaction layer for Weave's UI: the shell/interaction primitives this design system owns (button, input, card, badge, nav/tabs, modal, popover, toast, side-panel/inspector, FAB, and the first-class Cmd-K command palette) with per-component state tables, size variants, glass-vs-flat elevation usage, and focus rings — all expressed as design tokens. Also covers the visual treatment of data-display widgets and their streaming states."
tags: [standards, design, components, command-palette, frontend, accessibility]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/design/components.md
---

# Components

**ADVISORY**: design guidance. No command enforces this document. Drift on captured surfaces shows in `pnpm e2e:visual` diffs, but that gate asserts pixels, not these rules.

This file owns the **visual and interaction contract** for Weave's components: their states, sizes,
elevation, and focus treatment. It is dark-first and graph-native. Flat-fast surfaces form the base.
Glass and glow stay reserved for key surfaces (graph canvas, overlays, modals, the Cmd-K command
palette) and brand moments, so Lighthouse-100 and WCAG-AA hold.

Every value below is a **token reference**, never a literal. `--color-*` from [`color.md`](color.md),
type from [`typography.md`](typography.md), and `--space-*` / `--radius-*` / `--shadow-*` /
`--duration-*` / `--ease-*` / `--z-*` / `--ring-focus` from [`tokens.md`](tokens.md). The standard
does not permit raw hex/px values. "Concrete" means an exhaustive token per state cell, not a literal.

## Two vocabularies: what this file owns

Weave has two distinct component vocabularies. Keeping them separate is the whole point of this file.

1. **Data-display widgets**: `KpiCard`, `LineChart` / `AreaChart`, `BarChart`, `RankedList`,
   `DataTable`, `ActivityFeed`, `PieChart` / `DonutChart`, `Heatmap`, `AlertBanner`. This file owns
   their _visual treatment_: elevation and the visual tokens for each state (see
   [Data-widget states](#data-widget-states-visual-layer-for-data-display-widgets) below). Chart
   styling and the graph itself live in [`data-viz.md`](data-viz.md).
2. **Shell & interaction primitives**: button, input/select, card, badge/chip, nav/tabs,
   modal/dialog, popover/tooltip, toast, side-panel/inspector, FAB, and the **command palette**.
   These compose the application shell that hosts the data-display widgets.

## Shared interaction rules

These hold for every interactive primitive below. The per-component tables note only deviations.

- **States are a closed set:** `default`, `hover`, `active` (pressed), `focus-visible`, `disabled`,
  plus `loading` / `selected` / `error` where the component supports them.
- **Focus is non-negotiable.** Every interactive element renders `--ring-focus` on `:focus-visible`.
  `--ring-focus` is the one always-on elevation primitive. It is an accessibility primitive
  (WCAG 2.4.7), exempt from the flat-base and reduced-motion rules. Never `outline: none` without it.
- **Target size** ≥ 24×24 CSS px (WCAG 2.5.8, see [`accessibility.md`](../accessibility.md)). The
  comfortable hit area uses `--space-*` padding even when the visual glyph is smaller.
- **Motion** uses `--duration-fast` + `--ease-standard` for hover/press echoes, and `--duration-base`
  for enter/exit. Only `transform`/`opacity` animate. Every transition has a `prefers-reduced-motion:
reduce` no-op (cross-ref [`accessibility.md`](../accessibility.md) Motion row).
- **Glass vs flat:** the base is **flat** (`--color-surface` family, no blur). Glass (a translucent
  fill + `backdrop-filter` blur + `--shadow-overlay`) may appear **only** on modal/dialog,
  popover, the command palette, and graph-canvas overlays. Cards, buttons, inputs, nav, badges, and
  toasts are flat.
- **Tokens only:** colour/type/space/radius from tokens. `aria-*` state mirrors visual state
  (`aria-pressed`, `aria-expanded`, `aria-selected`, `aria-disabled`, `aria-busy`).

## Button

Variants: `primary`, `secondary`, `ghost`, `danger`. Flat in all states (no glass).

| State             | Surface / fill                                                | Text                                          | Border                   | Notes                                                          |
| ----------------- | ------------------------------------------------------------- | --------------------------------------------- | ------------------------ | -------------------------------------------------------------- |
| default (primary) | `--color-accent-soft` fill, `--color-accent-primary` edge     | `--color-text-default`                        | `--color-accent-primary` | `--radius-base`, `--text-body` weight `--font-weight-semibold` |
| hover (primary)   | `--color-accent-soft` → raise via `--color-accent-hover` edge | `--color-text-default`                        | `--color-accent-hover`   | `--duration-fast`                                              |
| active/pressed    | scale `0.98` (transform)                                      | no change                                     | no change                | `--duration-instant`                                           |
| focus-visible     | unchanged fill                                                | no change                                     | no change                | `--ring-focus`                                                 |
| disabled          | `--color-surface`                                             | `--color-text-subtle`                         | `--color-border`         | `aria-disabled`, no pointer                                    |
| loading           | fill held                                                     | spinner + label                               | no change                | `aria-busy`, label stays for layout stability                  |
| secondary         | `--color-surface`                                             | `--color-text-default`                        | `--color-border-strong`  | none                                                           |
| ghost             | transparent → `--color-hover` on hover                        | `--color-text-muted` → `--color-text-default` | none                     | none                                                           |
| danger            | `--color-danger` soft bg                                      | `--color-danger`                              | `--color-danger`         | confirm-destructive only                                       |

Sizes: `sm` (`--space-2` y / `--space-3` x, `--text-body-sm`), `md` (`--space-3` / `--space-4`,
`--text-body`, default), `lg` (`--space-4` / `--space-5`, `--text-body-lg`). Icon-only buttons carry
an `aria-label` and keep the ≥24px target. The **primary CTA may take a `--gradient-accent` sheen**
as a brand moment: reserved, not the default button.

## Input, textarea, select

Flat. `--radius-sm`, `--color-surface` fill, `--text-body`.

| State         | Border                  | Fill              | Text                   | Notes                                                             |
| ------------- | ----------------------- | ----------------- | ---------------------- | ----------------------------------------------------------------- |
| default       | `--color-border`        | `--color-surface` | `--color-text-default` | placeholder `--color-text-subtle`                                 |
| hover         | `--color-border-strong` | no change         | no change              | none                                                              |
| focus-visible | `--color-border-strong` | no change         | no change              | `--ring-focus`. Label stays visible                               |
| disabled      | `--color-border-soft`   | `--color-bg`      | `--color-text-subtle`  | `aria-disabled`                                                   |
| error/invalid | `--color-danger`        | no change         | no change              | `aria-invalid` + `aria-describedby` → message in `--color-danger` |

Every field has an associated visible `<label>` (cross-ref `accessibility.md`). Mono fields (IRIs,
IDs, SPARQL) use `--font-mono` per [`typography.md`](typography.md).

## Card / container

The default flat surface. `--color-surface`, `--color-border`, `--radius-base`, `--space-5` padding,
`--shadow-1` only when raised above a sibling. Interactive cards add `--color-hover` on hover and
`--ring-focus` on focus. A selected card uses `--color-raised-strong` + `--color-border-strong`, never
colour alone: pair it with a check glyph or `aria-selected`. **Brand cards** (hero, empty-state) may use
`--radius-xl` and `--gradient-brand`: a brand moment, not a default.

## Badge / chip

`--radius-sm` (chip) / `--radius-full` (pill), `--text-caption`, `--space-1` inner gap. A **status
badge** uses the semantic soft-bg pairs from `color.md` (`--color-success`/`-warn`/`-danger`/`-info`
on their soft bg) and is **always icon + text**, never colour alone. A **kind badge** pairs the
`--color-kind-*` fill with its `--shape-kind-*` glyph and label (see `color.md`, satisfies SC 1.4.1).
Removable chips carry a labelled close button (`aria-label`).

## Navigation & tabs

Topnav (`--z-sticky`, `--color-raised`, `--shadow-1` on scroll) and subnav. Tabs use the prototype's
`role="tablist"`/`role="tab"`/`aria-selected` pattern (`accessibility.md`).

| State         | Indicator                          | Text                   | Notes                           |
| ------------- | ---------------------------------- | ---------------------- | ------------------------------- |
| default tab   | none                               | `--color-text-muted`   | none                            |
| hover         | underline `--color-border-strong`  | `--color-text-default` | `--duration-fast`               |
| selected      | underline `--color-accent-primary` | `--color-text-default` | `aria-selected`, `aria-current` |
| focus-visible | no change                          | no change              | `--ring-focus`                  |

The active indicator slides with `transform` (`--duration-base`, `--ease-standard`). Reduced-motion
snaps it.

## Modal / dialog

**Glass surface.** `--z-modal`, `--color-overlay` fill at translucency + `backdrop-filter` blur,
`--shadow-overlay`, `--radius-lg`, `--space-6` padding. A scrim (`--z-overlay`, dimmed) sits behind.

- Reveal: `fadeIn` scrim + `slideInPanel`/scale-in dialog over `--duration-slow` `--ease-out`.
  Reduced-motion → instant.
- **Focus trap on open, restore to trigger on close, close on `Escape`** (cross-ref `accessibility.md`:
  trap + restore is mandatory, beyond the prototype's close-on-Escape baseline).
- Native `<dialog>` semantics preferred. Title via `aria-labelledby`.

## Popover / tooltip

**Glass**, lighter than modal. `--z-overlay`+ (above content, below modal), `--color-overlay`,
`--shadow-overlay`, `--radius-base`. Tooltip text `--text-body-sm`. It opens on hover **and** focus
(focus reveals what hover reveals, `accessibility.md`), at `--duration-fast`. Tooltips are
non-interactive and `aria-describedby`-linked. Popovers may trap focus if interactive.

## Toast / notification

**Flat** (not glass: it overlays content but must stay instantly legible). `--z-toast`,
`--color-raised`, `--shadow-overlay`, `--radius-base`. Severity uses the semantic soft-bg pairs +
icon + text. Streamed/async toasts announce via `aria-live="polite"`. Action-blocking errors use
`role="alert"` (cross-ref `accessibility.md`). Enter `slideInPanel`, auto-dismiss is pausable on hover/focus.

## Side panel / inspector

The spotlight/detail surface (Graph Explorer side panel, the prototype `Inspector`). `--z-panel`,
`--color-surface`, `--shadow-panel` (left edge), `--space-5` padding, full-height. Slides in with
`slideInPanel` (`--duration-base`, `--ease-standard`). Reduced-motion → instant.

Fully keyboard-navigable and ARIA-labelled (not subject to the canvas v1 exemption). Icon-only actions
(e.g. "Delete connection") carry `aria-label`. Honours the model-hiding contract: raw IRIs only under
an "Advanced / technical details" disclosure (Explorer E1-S3).

## Floating action button (FAB)

`--radius-full`, `--color-accent-soft` fill + `--color-accent-primary` edge, `--shadow-overlay`,
fixed within `--z-canvas-overlay` on the graph canvas. ≥44px target. May carry `--glow-brand` when it
is the primary canvas action (brand moment). `aria-label` mandatory (icon-only). Hover lifts via
`transform` only.

## Command palette (Cmd-K): `first-class` surface

The command palette is a **`first-class` component**, not a modal variant. It is the keyboard-first
entry point to every action and to canvas search (Explorer E1-S4).

**Surface & elevation**

- `--z-command`: **above modals** (a user can summon it over any surface, including an open dialog).
- **Glass:** `--color-overlay` translucent fill + `backdrop-filter` blur + `--shadow-overlay`,
  `--radius-lg`, centred, max-width capped, `--space-5` padding.
- **Brand moment:** a `--gradient-accent` top edge / focus ring is the palette's signature accent.
  This is the one place the gradient meets a daily-driver surface. Reserved to the palette and CTA.
- Reveal: scale-in + `fadeIn` over `--duration-slow` `--ease-out`. **Reduced-motion → instant** (no
  scale, opacity-only crossfade).

**Anatomy**

| Part             | Treatment                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| input row        | `--font-sans` `--text-body-lg`, no border (the palette edge is the frame), placeholder `--color-text-subtle` |
| result list      | rows at `--text-body`. Active row `--color-hover` fill + `--color-accent-primary` leading edge               |
| group headers    | `--text-overline` (all-caps eyebrow), `--color-text-muted`                                                   |
| kbd hints        | `--font-mono` `--text-caption` chips (`Cmd+K`, `↵`, `Esc`), mono per `typography.md`                        |
| icons            | kind glyphs use `--shape-kind-*` (search results that are graph nodes), tinted `--color-kind-*`              |
| empty / no-match | defined empty-state row, never blank                                                                         |

**Behaviour & a11y**

- **Focus trap** on open, **restore** to the prior focus on close, **`Escape`** closes
  (`accessibility.md`).
- The `Cmd/Ctrl+K` binding `preventDefault`s **only when its surface (or the app) owns focus**. It
  never silently swallows the browser shortcut globally (Explorer E1-S2 / `accessibility.md`). The
  sidebar search field is the always-available fallback entry.
- Results region is `aria-live="polite"`. The input is a combobox (`role="combobox"`,
  `aria-expanded`, `aria-activedescendant` on the active row). Arrow keys move the active row, `Enter`
  invokes.
- All actions are keyboard-achievable through it (Platform PRD §Accessibility).

## Data-widget states: visual layer for data-display widgets

A visual token for each behavioural state a data-display widget can be in.
[`data-viz.md`](data-viz.md) styles chart interiors.

| Behavioural state                           | Visual treatment (owned here)                                                                                                                     |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| streaming header + skeleton (≤ default 1 s) | `shimmer` skeleton over `--color-raised`. Header row `--text-overline` + `aria-busy`. Reduced-motion → static `--color-raised` block (no shimmer) |
| offline (LLM 503)                           | inline `AlertBanner`-style row, `--color-danger` soft bg + icon + retry. Prompt stays retryable. `role="alert"`                                   |
| data source unavailable                     | `--color-warn` soft-bg tile + named reason + retry. Never blank                                                                                   |
| stale data                                  | `--color-text-muted` "stale" badge + timestamp (`--font-mono`). Content dimmed to convey staleness, not hidden                                    |
| budget-capped                               | partial widget rolled back. Cap message in `--color-warn`. No partial render persists                                                             |
| footer data-source label                    | `--text-caption` `--color-text-muted`, mono contract id                                                                                           |

Each widget tile is a flat **card** (above): `--color-surface`, `--color-border`, `--radius-base`,
`--space-5`. Bento-grid placement and column span are layout concerns (sibling `layout-grid.md`).

## Done definition (component)

- [ ] Every colour/type/space/radius/shadow/motion value is a `var(--token)`. **Zero literal
      hex/px**: the standard does not permit raw hex/px values.
- [ ] Full state table implemented: default / hover / active / `focus-visible` / disabled (+ loading /
      selected / error where applicable). `--ring-focus` on every focusable element.
- [ ] Glass + `--shadow-overlay` used **only** on modal, popover, command palette, canvas overlay.
      Everything else flat.
- [ ] Meaning never colour-alone: status/kind/selected states pair an icon/glyph/label or ARIA
      (`accessibility.md`).
- [ ] Overlays (modal, command palette) trap + restore focus and close on `Escape`. No global shortcut
      capture. `Cmd+K` only `preventDefault`s when its surface owns focus.
- [ ] All motion is `transform`/`opacity` with a `prefers-reduced-motion` fallback.
- [ ] This file does **not** redefine data-display widget props/behaviour. It only gives their
      states visual tokens.
- [ ] `@axe-core/playwright` returns zero violations on the surface (`accessibility.md`).

## Cross-references (do not duplicate)

- [`data-viz.md`](data-viz.md): graph/network aesthetics and chart-interior styling for those widgets.
- [`tokens.md`](tokens.md): `--space-*`, `--radius-*`, `--shadow-*`, `--duration-*`, `--ease-*`,
  `--z-*`, `--ring-focus`.
- [`color.md`](color.md): surface/text/accent/status/kind colours and `--shape-kind-*` glyphs.
- [`typography.md`](typography.md): the `--text-*` scale, `--font-sans` / `--font-mono`, kbd-hint mono.
- [`accessibility.md`](../accessibility.md): focus, target size, ARIA, focus-trap, `Cmd+K`
  no-global-capture, reduced-motion, axe gate. **This file does not restate WCAG numbers.**
