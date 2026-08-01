---
type: DesignStandard
title: Voice & Imagery — Coding Standard
description: "Weave's house brand voice, logo usage and clear-space/lockups from the Weave mark, gradient/glow and glass imagery direction, illustration and empty-state direction, and the node/edge motif as the central visual idea. Cross-refs color.md for gradient usage rules."
tags: [standards, design, brand, voice, imagery, logo, illustration, frontend]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/design/voice-and-imagery.md
---

# Voice & Imagery

**ADVISORY**: design guidance. No command enforces this document. Drift on captured surfaces appears in `pnpm e2e:visual` diffs, but that gate asserts pixels, not these rules.

This file owns the **brand expression** layer of the Weave design system. It covers how Weave
_sounds_ (its house voice), how the team uses the mark, and how imagery carries the dark-first,
graph-native identity. Imagery here means the gradient, glow, illustration, and empty-states.
The _values_ (gradient defs, glow tokens) and their **usage rules** live in
[`color.md`](color.md) and [`tokens.md`](tokens.md). This file adds the **narrative**: why the
spectrum means what it means and how to wield it. It does not hold a second copy of the rules.

One visual idea anchors everything: **the node/edge graph**. The Weave mark is a
"W" drawn as a node-graph in the brand spectrum on deep navy. Weave models a company _as a graph_
and renders it _as a graph_. The motif is not decoration, it is the product's thesis.

## Weave's house voice

Weave sounds like a senior systems architect who is genuinely excited about the work and refuses
to waste your time. Premium, alive, precise: never hype, never cute.

| Principle                              | Do                                                                            | Do not                                                                                                            |
| -------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| **Precise over impressive**            | "Weave found 3 policies with no owning capability."                           | "Weave's AI magically discovers hidden insights!"                                                                |
| **Active & direct**                    | "Model your business. Generate the app."                                      | `"Your business can be modelled by Weave."`                                                                        |
| **Confident, not loud**                | State the capability plainly. Let it land.                                    | Exclamation marks, ALL-CAPS urgency, `"revolutionary"`.                                                            |
| **AI as infrastructure, not a mascot** | "Weave generated the pipeline."                                               | "Powered by AI!" / "Ask our AI assistant!" (2026 best practice buries the AI-as-feature framing, see research). |
| **Honest about state**                 | `"Data source unavailable — retry."` (matches the defined offline/stale states) | Hiding failure, blank screens, hallucinated confidence.                                                          |
| **Graph-native vocabulary**            | nodes, edges, kinds, the graph, the model, trace, spotlight.                  | generic `"items"`, `"things"`, `"stuff"`.                                                                              |

- **Sentence case** everywhere: UI labels, buttons, headings, nav. Never Title Case or ALL-CAPS
  for emphasis. The only all-caps is the `--text-2xs` uppercase eyebrow, a typographic device, not
  a shout (see [`typography.md`](typography.md)).
- **Numbers and IDs in mono.** Voice and type reinforce each other. Counts, IDs, and metrics render
  in Geist Mono (`typography.md`), so the prose stays human and the data stays precise.
- **Error copy** names the cause and the next action and never blames the user. It matches the
  defined terminal states in `components.md` (offline / unavailable / budget-capped / stale).

## Logo usage

The Weave mark is the node-graph "W" + the "eave" wordmark in white, on deep navy.

### Lockups

| Lockup                              | Use                                                            |
| ----------------------------------- | -------------------------------------------------------------- |
| **Full** (node-W + "eave" wordmark) | Primary: marketing, app top-left, login, docs header          |
| **Mark only** (node-W)              | Favicon, app collapsed nav, avatar, loading state, social icon |
| **Wordmark only** ("Weave", Geist)  | Inline in body text where the mark would be too heavy          |

### Clear-space & sizing

- **Clear-space:** keep a margin of at least the **height of one node** of the mark on all sides.
  Nothing (text, edge, other logo) intrudes.
- **Minimum size:** mark-only no smaller than `20px`. Full lockup no smaller than `24px` tall, so
  the wordmark stays legible. Below that, use mark-only.
- **Background:** the mark lives on **deep navy** (`--color-bg` / `--color-surface`), its native
  home. On light theme, use the adapted light-navy or a defined inverse lockup. Never place the
  spectrum mark on a busy or mid-tone background where the node halos lose contrast.

### Do / do not

- **DO** keep the wordmark white (the brand reserves `#FFFFFF` for the wordmark and brand moments:
  `color.md`). Keep the node-W in the full spectrum.
- **DO NOT** recolour the mark to a single hue, stretch or skew it, or rotate it. Do not add a
  drop-shadow beyond the defined `--glow-brand` or re-letter the wordmark in a non-Geist face.
- **DO NOT** place the mark inside a coloured chip: it owns its own navy clear-space.

## Gradient, glow & glass imagery

**[`color.md`](color.md)** ("Gradient & glow usage rules") and [`tokens.md`](tokens.md)
(`--glow-brand`, `shadow`) own the full **usage rules**. Those rules cover when the gradient may
appear, the glass reserve (canvas, overlays, modals, Cmd-K), the DO / DO NOT list, and the
`gradientDrift` reduced-motion fallback. This section adds only the _brand narrative_, what the
imagery is _saying_:

- **The spectrum is the living graph.** The seven stops (cyan→teal→magenta→purple→amber→lime→blue)
  are the colours of the node-W. The gradient appears at the hero, the mark, the active-node halo,
  the Cmd-K accent edge, and the living-graph signature moment. When it appears, it says _"this is
  the graph, alive."_ That is why the gradient is an **event, not a texture** (`color.md`). A graph
  lights up at a moment of attention, it is not a constant wash.
- **Glow = focus / life.** A glow means _this node/surface is the live one right now_. It is the
  visual echo of a graph node activating. Reserve it for the moment of focus. A permanently glowing
  UI reads as noise and costs Lighthouse.
- **Glass = depth without colour.** Translucent layers on the deep navy separate overlays from the
  canvas without adding hue. Use glass only where `color.md`/`tokens.md` permit (graph canvas
  overlays, modals, command palette). Flat-fast everywhere else.
- **The base canvas is calm.** Deep navy, off-white text, flat surfaces, generous whitespace
  (5 to 9 core elements, progressive disclosure: research §2). The calm earns the vibrancy by
  contrast. If everything glows, nothing does.

## Illustration & empty-states

Weave's product is abstract (ontologies, graphs, data), so illustration is **diagrammatic, not
decorative**. The house illustration language _is_ the node/edge motif.

- **Style:** line + duotone on navy, built from the same 24px grid and node/edge motif as the
  icons ([`iconography.md`](iconography.md)). Nodes (filled, optionally haloed) joined by thin
  edges, a literal mini-graph, rather than stock characters or generic blob-art.
- **Empty-states** are a brand moment _and_ a next action, never a dead end:
  - Show a quiet node/edge spot illustration: line, with at most one spectrum-haloed node as the
    focal point. Add a one-line plain-spoken explanation in house voice and the **primary action**
    (e.g. "Model your first capability", "Run a SPARQL query").
  - Empty ≠ broken. The "no data yet" empty-state is distinct from the **defined
    failure/unavailable states** (`components.md`). Empty invites, failure explains and retries.
  - Reduced-motion: any animated empty-state (e.g. a gently drifting graph) honours
    `prefers-reduced-motion` with a static frame (`accessibility.md`, `tokens.md` keyframes).
- **Photography:** avoid. Weave is a systems product. Literal office/people stock photography
  fights the abstract, graph-native identity. If the surface needs a human dimension, prefer
  abstract data/graph renders over stock photos.
- **Iconography in illustration** reuses the kind shapes (`color.md` / `iconography.md`) where an
  illustration depicts a kind. An illustrated "process" is then the same hexagon the user sees on
  the graph. The visual language stays consistent from marketing to canvas.

## Do / do not (imagery summary)

- **DO** make the node/edge graph the recurring hero of every brand surface.
- **DO** let the navy breathe. Reserve gradient/glow for moments of focus and brand.
- **DO NOT** wash body content, cards, default buttons, or data-viz series in the brand gradient
  (kinds own the data-viz palette: `color.md`).
- **DO NOT** use stock photography, mascots, or "AI sparkle" clichés.
- **DO NOT** restate the gradient/glow _rules_ here. They live in `color.md`/`tokens.md`. This
  file is the _why_, those are the _when_.

## Done definition (voice & imagery)

- [ ] Copy is Weave house voice: sentence case, active, precise, AI-as-infrastructure. Errors name
      cause and next action.
- [ ] Logo uses an approved lockup, honours clear-space and minimum size, sits on navy, unaltered.
- [ ] Gradient/glow/glass usage obeys `color.md`/`tokens.md` rules (event-not-texture, reserved
      surfaces). No restated rules, no constant glow.
- [ ] Illustration/empty-states use the node/edge motif (line/duotone), in house voice, with a
      primary action. Reduced-motion honoured. Empty distinguished from failure.

## Cross-references (do not duplicate)

- [`color.md`](color.md): the brand spectrum, gradient definitions, and the **gradient/glow
  usage rules** this file narrates but does not restate.
- [`tokens.md`](tokens.md): `--glow-brand`, the `shadow`/glass tokens, the `gradientDrift`
  keyframe and its reduced-motion fallback.
- [`iconography.md`](iconography.md): the node/edge motif construction and the kind shapes reused
  in illustration.
- [`typography.md`](typography.md): sentence-case, the `--text-2xs` uppercase all-caps device,
  mono for numbers/IDs.
- [`accessibility.md`](../accessibility.md): `prefers-reduced-motion`, the defined
  offline/unavailable states copy obeys, the legend requirement.
- [`components.md`](components.md): the defined terminal/empty states copy obeys.
- [`design.md`](design.md): the parent north-star and the compiled `DESIGN.md` agents consume.
