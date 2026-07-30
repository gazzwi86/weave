---
type: Log
title: Change log
description: Change history for this knowledge bundle, newest first.
tags: [log]
---

# Change log

Newest first, ISO-dated. An OKF-reserved file.

## 2026-07-30 — Explore: kind shelves + six-solid semiotics, 2D removed

The 3D canvas is now the only Explore view. Each of the 17 types gets its own
shelf (outline rails) grouped inside its stratum band; nodes render as a
six-solid semiotic vocabulary (sphere, cube, cylinder, octahedron,
icosahedron, tetrahedron) fixed per type — custom types pick theirs in the
type drawer. `solid` joined the kind schema/seed/presentation plumbing. The
2D whiteboard canvas and its geometry helpers were deleted per the
forward-trajectory rule. Decisions recorded in `.SPEC.md` §5 and
`docs/orientation/explore-and-ux-rationale.md`.

## 2026-07-25 — bundle created

Replaced the previous `docs/` corpus, which documented a superseded, far broader
product (a multi-engine "company OS"). That corpus was ~358 files of specs, per-engine
tech-specs and ADRs for engines that no longer exist, and it was a standing source of
confusion: stale feature ideas and abandoned technology choices read as if current.

What happened:

- Wrote five human-orientation pages: [[what-is-weave]], [[architecture]],
  [[semantic-foundation]], [[knowledge-capture]], [[explore-and-ux-rationale]].
- Migrated the surviving coding and design standards into `standards/`, rewriting the
  ones that carried stale framing (audit, RBAC/tenancy, local compose, IaC) to match
  the current stack. Dropped the Python, FastAPI, Cognito, Redis, Lambda/CloudFront and
  OTel/ADOT material — none of it is on the forward path.
- Condensed the four research briefs (semantic stack, OKF wiki/RDF, SME elicitation,
  Palantir UX) into the orientation pages, keeping the findings and the rationale.
- Distilled the build reports into AI-facing comments beside the code they describe,
  then removed the reports.
- Added `scripts/generate_graph.py`, which compiles this bundle to RDF.

The governing rule going forward: **only forward-trajectory content persists.**
Outdated thinking, superseded technology choices and abandoned feature ideas are
deleted rather than archived, so that nothing stale can be mistaken for current.
