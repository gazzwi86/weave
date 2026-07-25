---
type: Orientation
title: Semantic foundation
description: What each W3C standard buys us, and how the UI is built directly on the standards' own data models.
tags: [orientation, semantic-web, rdf, shacl, sparql]
---

## The core insight

The W3C semantic-web stack is not decoration on top of a bespoke data model —
it *is* the data model. Where most applications invent their own internal
representation for validation errors, glossaries, query results, or audit
trails and then bolt a UI on top, Weave's UI is built 1:1 on the standards'
own data shapes. A violations dashboard isn't an app-specific "issues" table;
it's a rendering of `sh:ValidationReport`. A "Why is this true?" panel isn't
custom bookkeeping; it's an OWL reasoner's justification. This matters
because every standard already comes with decades of tooling, interoperable
exports, and a stable shape — reusing that shape instead of reinventing it is
what keeps the surface area small. Each standard below earns its place by
buying a specific, named capability, not by being expected practice.

## RDF / RDFS / OWL 2 — the graph, and reasoning over it

RDF is the graph itself: everything in Constitution, Explore, and Query is a
set of triples. RDFS/OWL 2 add reasoning on top of that graph — consistency
checking, detection of unsatisfiable classes, and *justifications* (the
minimal set of axioms that entail a fact). The justification is what powers
the "Why?" panel: click an inferred fact and see exactly which asserted
triples and rules produced it. This same asserted/inferred distinction is
visible everywhere in the UI as a styling convention — inferred edges and
nodes render dashed or lighter than asserted ones, so a reader never
mistakes something the reasoner derived for something a person or source
actually stated.

## SHACL — validation as a first-class, standardised data model

SHACL earns its place twice over. First, `sh:ValidationReport` and
`sh:ValidationResult` (focusNode, path, value, sourceShape, severity,
message) are already a complete, standardised shape for describing
constraint violations — the violations dashboard is built directly on this
report rather than on an app-invented "issues" schema. Second, `sh:severity`
does real product work: a `Violation` blocks a write inline at edit time (the
gate), while a `Warning` doesn't stop you but feeds a continuous data-health
dashboard instead. This severity split is the standard's own concept, not
something invented for Weave. Third, NodeShapes drive form generation: the
same shape that validates an entity on write also generates the form used to
edit it, so the form and the constraint can never drift apart.

## SKOS — the glossary vocabulary

SKOS supplies the glossary wholesale: `prefLabel`/`altLabel` for preferred
and alternate terms, `broader`/`narrower`/`related` for the term hierarchy,
and `definition`/`scopeNote` for the explanatory text. These map directly
onto glossary page fields rather than requiring a custom taxonomy schema —
the governance layer's glossary is a SKOS thesaurus, not an approximation
of one.

## SPARQL 1.1 — query, run in-process

SPARQL runs via an in-process `oxigraph` store loaded from Postgres at boot,
so queries execute without a network hop to an external triple store. The
Query surface's defining trick is *result-shape-aware rendering*: SPARQL's
own query forms tell the UI how to render the answer, so a `SELECT` renders
as a table, an `ASK` renders as a boolean card, and `CONSTRUCT`/`DESCRIBE`
render as a graph — one query language, four query forms, and the render
follows the form instead of a bespoke result-type flag. Property paths
(`a/b*`, alternation, etc.) are what let the UI express "N hops of this
relationship type" declaratively, without hand-rolled recursive traversal
code on the application side.

## PROV-O — provenance as a queryable layer, not a bolted-on page

Every mutation — a wiki edit, an AI-mined proposal, an elicited claim from an
interview, an ingest extraction, a branch merge — is recorded as a
`prov:Activity` with a `prov:Agent`. Two properties do specific work here:
`actedOnBehalfOf` records that an AI agent acted on behalf of a human (so
"who is accountable for this fact" stays answerable), and `hadPlan` records
the prompt that produced the change (so "what was the AI asked to do" is
inspectable after the fact). Because this is ordinary RDF sitting inside the
same graph, provenance is queryable and graphable with the same tools as the
data itself — a toggleable layer in the explorer, not a separate audit
screen you have to leave the graph to check.

## Versioning and merge follow from RDF being a set

RDF has no W3C branching standard, but it doesn't need one: a graph is a set
of triples, so a diff between two branches is exactly `{added, removed}`
triples. There is no textual conflict marker to resolve, because there is no
text — only membership. This has a direct consequence for the merge UI:
conflicts can only arise from *constraint* violations after the union of two
branches (a cardinality clash, a functional-property clash, a SHACL
violation, a reasoner-detected inconsistency) rather than from overlapping
line edits. So the merge UI is auto-union of the two triple sets, followed by
a constraint-violation checklist to resolve — not a text-merge tool nobody
enjoys using.

See [[what-is-weave]] for the product pitch this foundation serves,
[[architecture]] for how these standards are implemented on top of Postgres
and in-process oxigraph, and [[knowledge-capture]] for how prose from wikis,
documents, and interviews becomes triples in the first place.
