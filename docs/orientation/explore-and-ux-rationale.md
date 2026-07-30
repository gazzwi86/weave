---
type: Orientation
title: Explore and UX rationale
description: Why the canvas is the hero, and which proven patterns we deliberately copied.
tags: [orientation, design, ux]
---

Weave's identity is **canvas-first modelling**. The Explore surface is a
full-bleed, force-directed, always-on living graph — not a tab you visit, the
thing the product is. A persistent natural-language ask bar sits on top of
it, and asking a question highlights the grounded answer in place rather than
navigating you away to a results page. See [[what-is-weave]] for the
underlying "ask a question, see it as a trustworthy graph" pitch this canvas
exists to serve.

## Why the chrome is split in two

Everywhere else in the product — tables, forms, audit, settings — uses plain,
dense page scaffolding: an icon rail, a slim header, border-based elevation
rather than shadows, a command palette. That restraint is deliberate, borrowed
from Linear and Supabase, and it exists so that when you land on Explore the
contrast is obvious: the graph is the one place that gets glass, motion, and
floating overlays (legend-as-filter, the KPI strip, the node inspector) sitting
_on_ the canvas. If every surface got the same treatment, none of them would
read as special. Canvas treatment is Explore's signature, not a house style
applied everywhere.

## Patterns borrowed on purpose, and why each one earns its place

- **Neo4j Bloom legend-as-filter.** Clicking a legend entry selects that type
  and greys out everything else — it never removes nodes from view. Hiding
  loses context you might need next; greying keeps the whole shape of the
  graph visible while still letting you focus. This is the calm-canvas
  default the rest of Explore is built around.

- **Palantir Vertex "Search Around."** Right-click a node, expand by
  link-type, filter the expansion, chain another hop before executing. This
  is the core pivot gesture of the whole surface — the mechanism by which
  "trace dependencies" actually happens, one relationship type at a time,
  instead of dumping the whole neighbourhood at once.

- **Selection-panel-auto-opens.** Clicking a node opens its full properties
  immediately, no extra click to "view details." Foundry's Ontology Manager
  earns its density this way — the inspector is always one action away, never
  a separate page you navigate to and lose your place.

- **Gotham's canvas-as-saveable-artifact.** A graph exploration isn't a
  transient view you throw away when you close the tab — it's treated as a
  first-class, shareable object, the way a whiteboard session would be. This
  is why "what did I just look at" is worth preserving rather than
  regenerating from scratch.

- **3D kind shelves inside strata bands.** Each type gets its own shelf,
  grouped inside its stratum band (Generics / Triggers / Technology / Data,
  top to bottom), drawn as outline rails — echoing Vertex's
  schema-above/instances-below template view. Nodes wear a six-solid semiotic
  vocabulary (sphere, cube, cylinder, octahedron, icosahedron, tetrahedron),
  chosen once per type: shape signs the type's role, colour + shelf name it.
  It's a genuinely honest representation of the ontology's own structure, not
  a gimmick. The 2D whiteboard was removed 2026-07-29 — 3D is the only view;
  no-WebGL clients get a flat stratum-chip fallback.

- **Branch+PR proposal model.** Proposals branch only off main, a persistent
  banner marks you as off-main, each modified entity is a discrete reviewable
  ADD/MOD/DEL task, and merging requires N approvals. This is git's mental
  model made native to a graph: because RDF diffs are just {added, removed}
  triples with no textual conflicts, the merge UI can be auto-union plus a
  constraint-violation checklist, instead of a text-merge tool nobody
  understands.

- **Severity-split rules.** SHACL's own `sh:severity` does the work:
  Violation blocks a write inline at edit time, Warning feeds a continuous
  data-health dashboard instead of stopping you. This is the standard's gate
  concept, not an invented one — see [[semantic-foundation]] for how SHACL's
  `sh:ValidationReport` maps 1:1 onto the violations dashboard.

- **Context-docked chat.** Chat rides alongside the current view and
  selection rather than being a separate destination, and its authored
  changes render as in-thread mutation cards approved through the same
  action/audit path as a manual form. This keeps the dual-authoring principle
  from [[what-is-weave]] visible in the interface itself, instead of chat
  quietly becoming a second, less-scrutinised way to write.

- **Provenance-as-a-graph-layer.** Gotham's Action Log materialises every
  action as objects inside the graph itself, queryable with the same tools as
  the data. Weave does the same with PROV-O: provenance is a toggleable layer
  in the explorer, not a separate audit page you have to leave the graph to
  check.

## The reference feel, stated once

Put together, the intended feel is **Foundry's density** (an inspector-rich,
object-oriented workspace that rewards close reading) plus **Bloom's calm
default canvas** (grey-out, not clutter, as the resting state) plus
**Linear/Supabase's restraint everywhere that isn't the canvas** (borders over
shadows, plain dense scaffolding, no unearned chrome). None of these were
picked for novelty — each solves a specific problem the product actually has:
how to keep a graph legible at scale, how to make review trustworthy, and how
to keep the rest of the product from competing with the one surface that's
supposed to be the hero.
