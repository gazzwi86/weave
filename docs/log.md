---
type: Log
title: Change log
description: Change history for this knowledge bundle, newest first.
tags: [log]
---

# Change log

Newest first, ISO-dated. An OKF-reserved file.

## 2026-08-01 — violations reach the entities register, glossary linking made usable

Six fixes across four surfaces, all of them about telling the user what is
wrong where they can act on it.

**Entities.** The register grows a `Violations` column and the inspector a
`Violations` section carrying the verbatim `sh:resultMessage`, path and source
shape, so `Edit` opens already knowing what to fix. Until now that information
lived only on the Rules page. `/api/v1/entities` and `/api/v1/entities/{id}`
carry the data; `openapi.json` regenerated.

**Rules.** `Open instance` navigated nowhere — it raised a toast promising to
open the entity. It now pushes `/entities?selected=<node>`, which the register
reads to seed its inspector.

**Versions.** The publish changeset printed its source proposal twice
(`"X" — Owner · via "X"`), vestigial from the flat-list era; the second copy is
gone. The SHACL chip claimed `Rules pass` unconditionally while the seed carries
six live violations, and never pluralised. It now derives pass or fail from the
counts, says `1 warning`, and links to the failing rule.

**Glossary.** `Broader`/`Narrower` explain themselves through the Tooltip atom —
plain English, a Bellbird example, the SKOS predicate last, each stating its own
arity. `Linked entities` became search + chips + checkboxes: the flat list of
every entity was unusable against the glossary's own "31 entities have no
matching term" prompt. Fuzzy matching reuses `filterPalette()` rather than
adding a scorer or a dependency.

Two faults found only by running things end to end, both recorded because they
are the kind that hide:

- The entity violation join keyed a map by SHACL's absolute `focusNode` and
  looked rows up by their prefixed `iri`. Those never match. The unit tests
  mocked the Executor, so both sides agreed by construction and stayed green;
  the live contract tests caught it. `test/store-fixture.ts` is an admitted twin
  of that mapping, so it structurally cannot catch this class of bug — the
  contract test is the guard.
- The visual baseline masked the relative-time column by position
  (`td:nth-child(5)`). The new column shifted it, so the mask covered `STEWARD`
  and left the times bare. `DataTable` now emits `data-column`, and the mask
  targets meaning rather than position.

## 2026-07-30 — Explore: kind shelves + six-solid semiotics, 2D removed

The 3D canvas is now the only Explore view. Each of the types (17 then, 21 since the 2026-08-01 10A rationalisation) gets its own
shelf (outline rails) grouped inside its stratum band; nodes render as a
six-solid semiotic vocabulary (sphere, cube, cylinder, octahedron,
icosahedron, tetrahedron) fixed per type — custom types pick theirs in the
type drawer. `solid` joined the kind schema/seed/presentation plumbing. The
2D whiteboard canvas and its geometry helpers were deleted per the
forward-trajectory rule. Decisions recorded in `.SPEC.md` §5 and
`docs/orientation/explore-and-ux-rationale.md`.

## 2026-07-30 — one job per document, and every claim named a command

The bundle had drifted from the code across the 2026-07-25→30 build, and several standards
described controls that did not exist. Four homes now, each with one job: `CLAUDE.md` (repo
root) holds the rules an agent follows, `app/README.md` is how a human runs the app, this
bundle is context and rationale, and `.SPEC.md` is the binding record.

What happened:

- Deleted the controls that were never built rather than softening them: the intake
  scrubber and its `scripts/scrub-intake.sh`, the CI review bot, the waiver log, the
  mutation-testing and Lighthouse and k6 gates, the coverage floors, and the husky
  pre-commit setup. Each was replaced by what the repo actually runs, or by a stated gap.
- Every rule now says whether it is **MACHINE-ENFORCED** — naming the command — or
  **ADVISORY**. Where a decision is real but unbuilt, it says NOT BUILT.
- Corrected the enforced thresholds, the hook and CI split, the migration story
  (forward-only, checksummed, immutable), the bootstrap role (Owner alone), and the closure
  of the council findings that have since been fixed.
- Removed implementation detail from this bundle. It lives in comments beside the code; a
  doc that restates it is either wrong or duplicated.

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
