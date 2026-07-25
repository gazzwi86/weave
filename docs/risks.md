---
type: Risks
title: Known risks and the bear case
description: The strongest arguments against the product as designed, preserved so they keep getting answered.
tags: [risks, product, strategy]
---

The reports that produced this page (`council-ai-skeptic.md`, `council-concept.md`,
`council-technical.md`) were adversarial reviews commissioned deliberately —
their job was to argue against the product as hard as the evidence allowed. They
are recorded here, in prose rather than bullet form, because `.SPEC.md` §10 and
§11 already compress them into short "remediation council" and "open questions"
blocks, and compression loses argumentative force. Every item below is tagged
**PENDING HUMAN REVIEW** in `.SPEC.md` — none of this is an accepted position,
a rejected position, or a build gate. The only reason to preserve the full
argument rather than the bullet is that a good critique should keep getting
answered as the product evolves, and you can't answer a critique you've already
flattened into a label.

## "Why not just a wiki + RAG?"

The sharpest version of this argument (`council-ai-skeptic.md`, CB-2) starts from
what the two substrates actually hold, not what the pitch says they hold. Every
ontology edge, checked across all 60 in the mock, carried only
`{source, target, connector}` — no rationale, no properties, no confidence. The
wiki, by contrast, carried the prose that actually explains *why* — "a named
customer orders 40% more often", "a rule nobody can staff on a Tuesday isn't a
goal, it's a poster." The typed graph pointed at facts; the wiki supplied the
only thing an agent could ground an answer in.

> "The 'dual substrate' is not two complementary halves — it's a thin typed
> index (the ontology) pointing at the actual knowledge (the wiki)... the wiki
> isn't the supplement, it's the product; the ontology is metadata on top of
> it." — internal review note, `council-ai-skeptic.md`

The review's own citation sharpens the threat: Anthropic's guidance that a
knowledge base under roughly 200k tokens can skip RAG entirely and go straight
in the prompt. A single café's whole knowledge base fits comfortably under that
line. If a wiki plus a competent retrieval index gets 80% of "grounded answers"
at 5% of the RDF/OWL/SHACL complexity, the semantic stack has to earn its keep
somewhere concrete, not just as elegant design.

The counter-move already taken: edges now carry an optional `rationale` field
(`app/seed/data/graph.json`, added 2026-07-25, present on 23 of 60 edges, weighted
toward governance `influences` edges) — a typed relationship now carries
retrievable justification independent of wiki prose. That is a real, first
answer to the critique: an MCP agent asking "why must card data stay in
Square's scope?" can now get something back from the edge itself, not only from
a paragraph elsewhere. It is honestly a first step, not a closed argument — the
thickened edges are still a minority, and the review's proposed discriminator
("show me one MCP query where the typed ontology demonstrably beats
wiki-chunks + RAG") still has no MCP server behind it to test against. The
question stays open until the ontology carries value a hybrid-RAG index
genuinely can't replicate.

## Fast-for-SME vs safe-HITL

The pitch is "build an ontology quickly, as a non-expert." The modelling
language underneath is BPMN 2 plus ArchiMate plus the W3C RDF stack — 17 kinds,
8 typed connectors with names like `serving`, `assignment`, and `influences`.
A café owner does not know "Serving" from "Assignment", and the human-in-the-loop
safety model requires exactly that owner to review changes in their lane before
merge. You cannot review, in a governance sense, what you cannot read.

The team already hit this in practice, not just in theory: feedback flagged
that a new-type "shape" field ("`bellbird:TaskShape`") meant nothing to a
novice, and that version diffs were "too RDF-technical," prompting an
"Explain this change" AI button as the fix. The pattern is worth naming
plainly:

> "Every time expertise leaks through, the fix is 'add an AI button to
> translate it.' That means the AI is not an accelerant on top of an easy
> tool — the AI is load-bearing cover for a tool that is intrinsically
> expert-only." — internal review note, `council-ai-skeptic.md`

`council-concept.md` sharpens this into a labour-economics argument, not just
an accuracy risk. The SME-interview mechanism exists because the team correctly
anticipated nobody would hand-author RDF/SHACL. But the fallback — an AI
interviews the SME, stages a mutation, someone else reviews it — adds a
*second* unpaid governance job (the reviewer) on top of the first (the
interviewee), for content the elicitation research itself flags as
accuracy-risky (an interviewing LLM has been observed supplementing facts the
SME never said). Two unpaid governance jobs is a heavier ask of a small
business than the actual status-quo competitor: not documenting anything at
all. Fast-for-SME and safe-HITL genuinely pull in opposite directions, and the
AI translator meant to reconcile them is unbuilt.

## Segment commitment

`council-concept.md` traces a specific, checkable mismatch: the design borrows
Palantir's *ceremony* — branching, proposal review, an Ontology Manager, SHACL
severity gates, a 3D WebGL strata explorer — while missing both reference
models' actual differentiators. Gotham's core value is its access-control and
data-compartmentation (marking) model; nothing in the design compartmentalizes
data by clearance. Foundry's core value is live pipeline integration and
lineage from source systems; ingest here is file-upload-to-mutation-queue, not
a live pipeline. Against an SMB buyer, the same design is missing the opposite
thing: a genuine zero-ceremony path — type a fact, save it, done — that a solo
operator would actually want.

> "The product picked Palantir's ceremony... without Palantir's substance...
> and without SMB's requirement of near-zero ceremony. That's the worst
> combination of both reference points, not the best of both." — internal
> review note, `council-concept.md`

The suggested highest-leverage move is not to add more of either reference
model but to pick ONE: commit to a mid-market/enterprise buyer with a real
IT/ops/compliance team and keep the governance machinery, dropping the
coffee-shop framing that misleads about scale — or commit to the SMB buyer and
cut branching/proposal/SHACL-severity/3D down to an optional "team mode," with
a single AI-chat-to-fact flow as the default. Building toward both segments at
once is the one option the critique rules out.

## Apparatus vs stage

`council-ai-skeptic.md` (W-5) and `council-technical.md` both note, independently,
that the engineering apparatus around the prototype is substantial: RFC 9457
problem+json, RFC 5988 Link pagination, RFC 7644 SCIM filtering, a chaos-fault
injection layer, CRAP maintainability scoring, OpenAPI generation with a
drift-check, and an OpenTofu AWS module — wrapped around a prototype whose own
"known limits" state that mutations persist in process memory only and a
restart resets everything. This is real, careful work, not busywork, but it is
scaffolding for a building whose schema-shape questions (dictionary encoding,
named-graph identity, proposal atomicity — `.SPEC.md` §11) are still open
MCQs. Contract-first is a defensible strategy; contract-first *ahead of* the
feasibility spike that would prove the core premise (a real MCP round-trip
against real data) risks building the loading dock before confirming the
building fits the lot.

## Technical honesty notes

`council-technical.md` verified the architecture by grep rather than by
trusting the README, and the split genuinely holds — templates stay pure,
containers stay thin, no upward layer imports exist in practice. But it also
found the enforcement is thinner than the discipline suggests. Layer ordering,
the containers-pure rule, and the no-barrel-files convention are
convention-enforced only: nothing in tooling stops a future change from
importing `@ui/organisms` into a molecule. The one rule with actual lint teeth
is a `no-restricted-imports` block on route handlers in `eslint.config.mjs`.
Everything else holds today because the people writing the code are
disciplined, not because a gate would catch a violation.

The CRAP maintainability gate has a similar scope gap: it tracks `src/ui`
only, so route handlers and BFF logic — a meaningful share of the actual
complexity — contribute zero to the headline "worst CRAP" number. The
maintainability score the team watches understates the app because it never
looks at the containers or handlers at all. Neither finding is a defect in
what was built; both are honest limits on how much the current gates actually
guarantee, worth keeping visible so nobody mistakes "the gate is green" for
"the whole system is covered."
