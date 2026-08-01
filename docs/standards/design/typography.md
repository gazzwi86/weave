---
type: DesignStandard
title: Typography — Coding Standard
description: "The Weave type system: Geist Sans (UI) + Geist Mono (code/IDs/metrics/numbers) as variable fonts, and the implemented six-step size scale (`--text-2xs` … `--text-lg`). Token-as-class consumption, mono-usage rules, and accessibility floors."
tags: [standards, design, typography, fonts, frontend, accessibility]
timestamp: 2026-08-01T00:00:00Z
resource: docs/standards/design/typography.md
---

# Typography

**ADVISORY**: design guidance. No command enforces this document. Drift on captured surfaces shows up in `pnpm e2e:visual` diffs, but that gate asserts pixels, not these rules.

Weave's type system targets restraint and density. Components consume the six `--text-*` tokens
in `app/src/ui/tokens.css`, never a literal `font-size`. This file owns the type scale that is
actually implemented. [`tokens.md`](tokens.md) owns the taxonomy and pipeline. Colour comes from
[`color.md`](color.md).

## Font families

Two variable families, loaded via `next/font` in `app/src/app/layout.tsx` (Geist Sans, Geist
Mono) and exposed as CSS variables in `app/src/app/globals.css`. Variable fonts cover the whole
weight range in a single request: fewer network requests is a direct Lighthouse-100 lever.

| Token         | Stack                                                              | Use                                                |
| ------------- | ------------------------------------------------------------------- | --------------------------------------------------- |
| `--font-sans` | `var(--font-geist-sans), 'Inter', system-ui, -apple-system, sans-serif` | All UI text: headings, body, labels, buttons, nav |
| `--font-mono` | `var(--font-geist-mono), 'SF Mono', Menlo, Consolas, monospace`     | Code, IRIs/IDs, metrics, numbers, SPARQL, kbd      |

Weight uses Tailwind's default `font-*` utilities (`font-medium`, `font-semibold`, `font-bold`).
There is no separate `--font-weight-*` token set.

## Type scale

Six size tokens in `app/src/ui/tokens.css`, each paired with a `--text-*--line-height` companion.
`--text-md` is 16px, the prose/UI base. The rest of the scale cascades from it. See
[`TOKENS.md`](../../../app/src/ui/TOKENS.md) for the canonical table and the raw-px values each
token absorbs.

| Token       | Size | Line-height | Typical use                             |
| ----------- | ---- | ------------ | ---------------------------------------- |
| `text-2xs`  | 12px | 1.4          | legend section headers, micro labels     |
| `text-xs`   | 13px | 1.4          | pills, uppercase kickers, mono counts    |
| `text-sm`   | 14px | 1.45         | buttons, sidebar/chrome, secondary text  |
| `text-md`   | 16px | 1.5          | default UI/table/content size, body base |
| `text-base` | 18px | 1.5          | body/prose emphasis                      |
| `text-lg`   | 20px | 1.45         | panel/inspector titles                   |

There is no separate display/heading scale, fluid `clamp()` scale, or letter-spacing/tracking
tokens in this codebase. Headings reuse `text-lg` (or larger Tailwind arbitrary sizes sparingly)
with `font-semibold`/`font-bold`. Do not reintroduce an aspirational scale here. If a genuine need
for additional steps shows up, add the token to `tokens.css` and this table in the same change.

## Mono usage: the rule

`--font-mono` (Geist Mono, `font-mono` utility) is **mandatory** for anything where character
ambiguity or alignment matters. It is never a stylistic flourish:

- **IDs & IRIs**: node IDs, task IDs, tenant/workspace IDs, version hashes, IRIs.
- **Metrics & numbers**: KPI values, counts, deltas, durations, percentages in tables and cards.
- **Code & query**: inline code, SPARQL, Turtle, JSON, shell, syntax-highlighted blocks.
- **Keyboard hints**: `Cmd+K`, `Esc`, shortcut chips in the command palette and tooltips.

## Accessibility

These are floors. The WCAG thresholds themselves live in [`accessibility.md`](../accessibility.md).

- **Minimum size:** no UI text below 12px (`--text-2xs` is the floor). Sustained body/reading text
  uses `--text-md` (16px) or larger.
- **Contrast (computed in `color.md`):** body text uses `--color-text` (`#E5EAF2`, high contrast on
  every surface). `--color-text-muted` (`#8A95A8`) is safe for normal text. `--color-text-subtle`
  (`#7A8598`) clears 4.5:1 on `bg`/`surface`/`raised` but not `--color-overlay`. Use
  `text-muted` there.
- **Zoom:** all sizes are `px` tokens but the root respects browser font-size. Layout stays usable
  at 200% zoom with no clipping (WCAG 1.4.4).
- **No text in images** for content. The wordmark is the only baked-in type and ships an
  `aria-label`.

## Token-as-class consumption

Components reference the type tokens (`text-2xs` … `text-lg`), never literal `font-size` or a raw
`text-[Npx]` arbitrary class. Raw hex/px values are not permitted once a token covers the size.

## Done definition (typography)

- [ ] Text uses a scale token (`text-2xs`…`text-lg`). No literal `font-size` / raw `text-[Npx]`.
- [ ] Family is `font-sans` (default) or `font-mono` for IDs/metrics/code/kbd.
- [ ] Colour token chosen so the size's contrast floor is met.
- [ ] No UI text below 12px. Sustained body uses `text-md` or larger.
- [ ] Usable at 200% zoom.

## Cross-references (do not duplicate)

- [`tokens.md`](tokens.md): type-token taxonomy, naming, pipeline.
- [`../../../app/src/ui/TOKENS.md`](../../../app/src/ui/TOKENS.md): canonical implemented token
  table and prototype→token mapping.
- [`color.md`](color.md): the text colour ramp and its computed contrast on every surface.
- [`accessibility.md`](../accessibility.md): the WCAG 2.1 AA contrast, reflow, and zoom floors that
  bind this scale.
