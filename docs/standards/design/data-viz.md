---
type: DesignStandard
title: Data Visualisation — Coding Standard
description: "The visual aesthetic for Weave's data surfaces: the BPMO living graph (node/edge styling using the 14 kind colours + shapes, spotlight/trace/heatmap/diff overlays, force vs C4 modes on Cytoscape.js), chart styling for the data widgets (KPI/line/bar/heatmap/pie) including a defined categorical series palette and a sequential heat ramp, and the accessible-data-viz rules (never colour-alone: shapes, glyphs, dash patterns, direct labels, legends)."
tags: [standards, design, data-viz, graph, cytoscape, charts, accessibility]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/design/data-viz.md
---

# Data Visualisation

**ADVISORY** (design guidance): no command enforces this document. Drift on captured surfaces
shows up in `pnpm e2e:visual` diffs, but that gate asserts pixels, not these rules.

Weave is a graph product, so data visualisation is a primary surface, not a decoration. This file
owns the **visual aesthetic** of two things: the **BPMO living graph** (the force/C4 canvas) and
the **charts** on data surfaces. It is dark-first and graph-native: glowing nodes on deep navy,
the W-mark motif made literal.

Every value is a `var(--token)`, never a literal: colour from [`color.md`](color.md), the rest
from [`tokens.md`](tokens.md). This file defines two new token families (a categorical **series**
palette and a sequential **heat** ramp) and flags them for `tokens.json`. Neither exists yet, and
no one may inline the raw prototype hexes.

## The living graph: canvas aesthetic

The graph canvas is the signature surface and a glass/glow surface (one of the reserved few in
[`tokens.md`](tokens.md)). It renders on **Cytoscape.js** (`^3.30.0`) with `cytoscape-fcose`.
Ground all styling in what Cytoscape actually does, not DOM metaphors.

### Nodes

- **Kind colour + shape + glyph.** Each node takes its `--color-kind-*` fill (dark variant) and
  the kind's `--shape-kind-*` silhouette with its interior glyph. That pairing comes from
  [`color.md`](color.md) (resolving OQ-08). This file **references the shapes/glyphs rather than
  redefining them**. It only states how they render on canvas. `Process` keeps its prominent red
  filled hexagon (a primary kind). Unknown/extension kinds use the `--color-kind-fallback`
  dotted-circle.
- **Glow is a canvas property, not DOM `box-shadow`.** Use Cytoscape's `shadow-blur` / `shadow-color`
  / `shadow-opacity` node style (or a halo/overlay layer), tinted from the node's kind colour or the
  brand accent. The active-node halo uses the cyan brand stop (`--glow-brand` semantics →
  `shadow-color` cyan). Default nodes carry a subtle glow. The glow intensifies on
  selection/spotlight. Reduced-motion does not animate glow pulsing and gates the `pulseGlow`
  keyframe.
- **Labels** follow semantic-zoom thresholds (PRD E1-S2): node labels show above default `0.3×`, edge
  labels above default `0.55×` (both tunable per workspace). Label text uses `--color-text-default`.
  IDs/counts use `--font-mono` ([`typography.md`](typography.md)).
- **Selected** node: `--color-accent-primary` (cyan) ring + intensified halo. See the spotlight-colour
  reconciliation below.

### Edges

- **Default low-contrast, brighten on focus.** Resting edges use `--color-border` / `--color-border-soft`
  so the graph reads calm. Edges in a spotlight neighbourhood or trace brighten to
  `--color-text-muted` / the overlay accent. This is the brand's "edges recede, the structure you
  touch lights up" behaviour.
- Relationship-type → stroke styling (e.g. dashed for membership vs solid for dependency) is the
  net-new mapping flagged in the PRD. Where used, it must **also** carry a legend entry (never
  stroke alone, for a colour-blind-equivalent reason: pattern + legend).

### The signature moment

The `livingGraph` keyframe ([`tokens.md`](tokens.md)) animates the canvas into life on first load
(fcose `animate:true, animationDuration:600ms` per Explorer E1-S1): the brand "alive" moment. It is
GPU-friendly (transform/opacity) and has a `prefers-reduced-motion` static-layout fallback: the graph
appears already settled, no entrance animation.

## Overlays: spotlight, trace, heatmap, diff

These are the Explorer's visual overlays (PRD Epics 1, 2, 4). Each must satisfy SC 1.4.1: colour is
never the sole carrier.

### Spotlight (E1-S3): colour reconciliation

On node click, the `closedNeighborhood` holds full opacity and everything else dims to default `0.18`
opacity (tunable). The PRD calls the highlight "spotlight blue". That is **prototype legacy**. In
this design system the spotlight/selected accent is the **brand cyan** (`--color-accent-primary`) with
`--glow-brand`, not a one-off blue. Naming this so the implementation uses the brand accent, not a
literal blue. Dimming uses opacity (GPU-friendly), and reduced-motion applies it without transition.

### Impact / dependency trace (E2-S3, E4-S3)

The trace highlight is a **distinct amber overlay**, deliberately separate from the cyan spotlight.
`This is the impact chain` must never read as `this is selected`. Amber maps to `--color-warn`. A
pinned impact view persists through pan/zoom and is clearable. Off-canvas dependencies surface a
counted badge: the trace never silently truncates.

Because amber-vs-cyan is a colour distinction, the trace also carries a visible "Impact trace"
overlay label/legend so the two overlays are distinguishable without colour.

### Heatmap overlay (E4-S1): the sequential heat ramp (new tokens)

The heatmap recolours Capability nodes by a chosen dimension (maturity / investment / strategy /
lifecycle). The prototype inlines raw hexes. This system defines a **named sequential ramp**, distinct
from both the categorical kind palette and the brand gradient, flagged for `tokens.json`:

| Token               | Role                                                 | Light-end → dark-end intent                   |
| ------------------- | ---------------------------------------------------- | --------------------------------------------- |
| `--color-heat-1`    | lowest / weakest (maturity 1, "None", "End of Life") | hottest red, `--color-danger` family          |
| `--color-heat-2`    | low                                                  | orange                                        |
| `--color-heat-3`    | mid                                                  | amber, `--color-warn` family                  |
| `--color-heat-4`    | high                                                 | lime/green-ward                               |
| `--color-heat-5`    | highest / strongest (maturity 5, "Active")           | `--color-success` family                      |
| `--color-heat-none` | unmatched / free-text outside vocabulary             | neutral grey (`--color-kind-fallback` family) |

Rules: the stops follow a fixed **order** (the ramp encodes magnitude, so it is intentionally a sequential gradient,
unlike the categorical kinds). Unmatched free-text values map to `--color-heat-none`. A legend note
**counts them** ("N unrecognised values") rather than dropping them. A legend (bottom corner) always
maps colour → value: this is the non-colour-alone carrier for the heatmap. The promotion to
`color.md` / `tokens.json` will specify the ramp's exact OKLCH stops and computed contrast alongside
the other colour tokens. Until then this table is the contract.

### Diff overlay (E4-S2): colour **and** glyph (closes a 1.4.1 gap)

The diff overlay borders elements by change type. Border colour alone fails SC 1.4.1, so **each change
type pairs a border colour with a glyph badge**:

| Change   | Border colour                              | Required glyph | Notes                                               |
| -------- | ------------------------------------------ | -------------- | --------------------------------------------------- |
| added    | `--color-success`                          | `+`            | green border                                        |
| removed  | `--color-danger` at default `0.35` opacity | `−`            | dimmed, still legible                               |
| modified | `--color-warn`                             | `~`            | amber. Nodes **and** edges (edge mods in scope, D3) |

Clicking a modified element opens a before/after property diff (side panel, `CE-DIFF-1`
`modified[].before/after`). A summary panel lists added/removed/modified counts. Identical versions →
"no differences". An error → retryable banner. The glyph + the summary panel are the non-colour
carriers.

## Force vs C4 modes

The graph canvas supports two layout modes:

- **`force`**: organic fcose layout (PRD params:
  `nodeSeparation:90, idealEdgeLength:110, nodeRepulsion:6500, randomize:true`), the whole-company
  "alive" view. Clusters emerge. This is the default and the signature aesthetic.
- **`c4`**: structured/hierarchical layout for architecture views (the Explorer absorbs the
  prototype's second C4/"Model" canvas). Layered, deliberate, less organic. Same kind colours +
  shapes + glyphs, so a node reads identically across modes, but positioned by structure not
  physics.

A **mini-map** (fixed bottom-right, `--z-canvas-overlay`) shows viewport position. The **legend**
(also a canvas overlay) maps shape + glyph + colour → kind name. It is the persistent non-colour
fallback at extreme zoom-out, where a glyph goes sub-pixel.

## Chart styling

Charts are the data-display widgets `LineChart`/`AreaChart`, `BarChart`, `PieChart`/`DonutChart`,
`Heatmap`, `KpiCard`. This file styles their interiors. All flat (chart tiles are flat cards, see
[`components.md`](components.md)).

### The series palette (new tokens): resolving the gap without contradicting color.md

`color.md` explicitly forbids the brand gradient on data-viz series and says "kinds own the data-viz
palette." But a bar/line chart plotting **non-kind** categories (e.g. monthly counts, arbitrary
groups) has no defined colours. Resolution, consistent with `color.md`:

- **Kind-valued series** (a series whose categories _are_ BPMO kinds) use the `--color-kind-*` tokens
  + the kind glyph in the legend. No new colours.
- **Generic categorical series** use a small, ordered, **discrete** series palette:
  `--color-series-1 … --color-series-6`. The palette draws from the brand family as **fixed,
  enumerated swatches, explicitly not the continuous brand gradient** (the gradient stays a brand
  moment). Six perceptually-spaced stops. Cycle with a legend if a chart exceeds six. Flagged for
  `tokens.json`.
- Any sequential/magnitude encoding in a `Heatmap` widget reuses the **heat ramp** above.

### Per-chart treatment

| Widget                    | Treatment                                                                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KpiCard`                 | value in `--font-mono` `--text-h2`, tabular figures. Delta in `--color-success`/`--color-danger` **with ▲/▼ glyph** (not colour-alone). Sparkline uses one `--color-series-1`                                              |
| `LineChart` / `AreaChart` | line `--color-series-*`. Area fill at low alpha of the same. Gridlines `--color-border-soft`. **Multi-series gets distinct dash patterns** (solid/dashed/dotted) so lines differ without colour. Axes `--color-text-muted` |
| `BarChart`                | bars `--color-series-*` (or `--color-kind-*` if kind-valued). `--radius-sm` bar corners. Direct value labels where space allows                                                                                            |
| `PieChart` / `DonutChart` | slices `--color-series-*`. **Direct labels / leader lines**, not a colour-only legend. Donut centre may hold a `--font-mono` total                                                                                         |
| `Heatmap` (chart)         | the sequential `--color-heat-*` ramp. Cell values shown on hover/focus. A colour-scale legend                                                                                                                              |
| chart text                | titles `--text-h4`, axis/labels `--text-body-sm`/`--text-label`, numbers `--font-mono` tabular                                                                                                                             |

## Accessible data-viz rules

The colour-blind-safe, screen-reader-aware contract for every surface above. WCAG thresholds and the
axe gate live in [`accessibility.md`](../accessibility.md). This file states the _visual_ obligations.

- **Never colour-alone (SC 1.4.1) anywhere:** graph nodes = shape + glyph + label (`color.md`).
  Diff = colour + `+`/`−`/`~` glyph, KPI delta = colour + ▲/▼, multi-line series = colour + dash
  pattern, pie = direct labels, heatmap + legend, trace vs spotlight = labelled overlays. Every
  overlay ships a **legend**.
- **Direct labelling over legend lookup** where space allows (reduces the colour-matching burden).
- **Canvas keyboard equivalents**: the force canvas is the one surface exempt from full
  screen-reader navigability in v1. It must not trap focus. It must provide a keyboard equivalent
  for every pointer interaction (zoom `+`/`-`, `Cmd/Ctrl+0` fit, arrow-pan, Tab-to-node + `Enter`
  to spotlight). **Cross-ref the [`accessibility.md`](../accessibility.md) canvas table. This file
  does not restate it.**
- **Contrast** of every node/series/heat token meets its floor on navy (`color.md` computes it for
  kinds, and the new series/heat tokens record theirs when promoted). Edges are decorative and may
  sit below the text floor by design (`color.md`).
- **Reduced motion:** the `livingGraph` entrance, glow `pulseGlow`, and any layout transition have
  static fallbacks. The graph still loads, just settled (`tokens.md` / `accessibility.md`).
- Chart widgets define **no data source / unavailable / stale** as terminal states, styled in
  [`components.md`](components.md): never a blank or hallucinated chart.

## Done definition (data-viz surface)

- [ ] Every colour/type/space value is a `var(--token)`. This file defines the new
      `--color-series-*` and `--color-heat-*` and flags them for `tokens.json` (no inlined
      prototype hexes).
- [ ] Graph nodes render kind colour **+ shape + glyph** (`color.md`). Selected = brand cyan +
      `--glow-brand`, not literal blue.
- [ ] Every overlay (spotlight, trace, heatmap, diff) carries a legend / glyph so meaning survives
      greyscale (SC 1.4.1). Diff = `+`/`−`/`~`, KPI delta = ▲/▼, multi-series = dash patterns.
- [ ] Node glow uses Cytoscape canvas styling (`shadow-*`/halo), not DOM `box-shadow`.
- [ ] Heatmap unmatched values → `--color-heat-none` + counted in the legend, never dropped.
- [ ] `force` and `c4` modes render a node identically (same colour/shape/glyph), differing only in
      layout. Mini-map + legend present.
- [ ] Canvas provides keyboard equivalents and does not trap focus (`accessibility.md`). All motion
      has a `prefers-reduced-motion` fallback.
- [ ] `@axe-core/playwright` zero violations on the non-canvas chrome. Canvas asserted for
      focus-trap + container no-violation (`accessibility.md`).

## Cross-references (do not duplicate)

- [`color.md`](color.md): the 14 kind colours, their `--shape-kind-*` glyphs (OQ-08), the brand
  gradient, status colours, and the "kinds own the data-viz palette / gradient is a brand moment"
  rule this file honours.
- [`tokens.md`](tokens.md): `--shadow-*`, `--glow-brand`, `--z-canvas-overlay`, `--duration-*`,
  motion keyframes (`livingGraph`, `pulseGlow`). The home for the new `--color-series-*` /
  `--color-heat-*` once promoted.
- [`components.md`](components.md): the chart tile (flat card), the side-panel/inspector that shows
  diff/spotlight detail, and the visual styling of widget states.
- [`accessibility.md`](../accessibility.md): the canvas keyboard-equivalents table, contrast
  floors, legend requirement, reduced-motion, axe gate. **This file does not restate WCAG numbers
  or the canvas table.**
