---
type: Orientation
title: What Weave is
description: The product in plain terms — the problem, the people, the shape of the thing.
tags: [orientation, product]
---

## The problem

Most of what an organisation knows about itself — its processes, systems, data,
actors, capabilities, and the rules that bind them — lives scattered across
wikis, spreadsheets, diagrams, and people's heads. None of it is queryable as a
whole, none of it is provenanced, and building a proper model of it by hand is
slow enough that almost nobody finishes. Weave's premise is that this
knowledge should live as a **live knowledge graph**, and that building that
graph should be fast enough to actually happen.

## The wow

Model your company, ask a plain-language cross-cutting question, and see the
answer as a graph you can trust and go deeper on. That's the whole pitch in
one sentence, and it's meant literally: a natural-language query becomes
SPARQL you can inspect, the answer renders as a graph (or table, or boolean
card, depending on shape), and every fact you're looking at carries its
provenance — who or what asserted it, from where, and when. Trust isn't a
slogan here; it's the SHACL validation status and the PROV-O trail sitting
right next to the data.

The graph itself is an ontology — a BPMN 2 + ArchiMate entity combination
laid over a W3C semantic core (RDF/OWL/SHACL/SKOS/SPARQL/PROV-O). See
[[semantic-foundation]] for why each of those standards earns its place
rather than being decoration.

## Who it's for

Four personas, each with a distinct reason to be in the tool:

- **Enterprise architect / data steward** owns the model — checks its health
  (size, coverage, drafts vs published, stale areas), curates the ontology's
  types, and publishes versions.
- **Analyst / SME** reads and authors instances day to day: asks the graph
  questions, verifies and corrects what's there. This is also the person the
  Interviews tool sits down with to draw out tacit knowledge.
- **Compliance / risk officer** lives in the governance layer — reads SHACL
  conformance status and uses the audit trail as evidence.
- **Engineering** uses the graph and ontology to check application specs
  against the model, validate implementations, and shape test surfaces.

Every persona above is a _modelling_ persona. Weave deliberately has no
platform-operator personas — no workspace admin provisioning tenants, no
tenant billing owner. See "Scope discipline" below for why.

## Two ways to author, on purpose

Every entry point into the model — a manual form, an AI chat proposal, an
ingest extraction, an elicited interview claim — ends up as the same kind of
object: a staged proposal change (ADD/MOD/DEL) on a named-graph branch,
reviewed, then merged. Nothing writes to the published graph directly. This
is **one mutation grammar**, and it's the whole human-in-the-loop safety
mechanism: chat can be wrong, extraction can be wrong, an SME's memory can be
wrong, and none of that matters because nothing lands until a person approves
it.

Concretely this means two authoring paths exist side by side, always visibly
distinct: **natural-language chat proposes**, and a **SHACL-guarded form
applies** (subject to the same review step). Chat is never a replacement for
direct manipulation — it's a faster way to draft a proposal, not a shortcut
around review. Why both? Because the fastest way to get a first draft of a
model is to talk to it, but the trustworthy way to confirm what actually goes
into the graph is a form whose shape is generated from the SHACL constraints
that already govern the ontology.

The same discipline applies to where facts come from: **one provenance
grammar**. Wiki edits, AI mining, elicitation claims, ingest, and merges are
all `prov:Activity` records with `prov:Agent`, `actedOnBehalfOf` (AI acting on
a human's behalf), and `hadPlan` (the prompt that produced the change).
Provenance isn't a bolted-on audit page — it's a queryable layer inside the
graph itself. This matters concretely: a 2025 study found an LLM interviewing
an SME had supplemented facts the SME never actually said. Tagging every
AI-extracted claim with its source, session, and confidence is the documented
mitigation, not polish.

See [[architecture]] for how the mutation grammar and provenance grammar are
implemented underneath (Postgres as system of record, in-process SPARQL,
proposal branches as named graphs).

## Scope discipline

Weave is one focused tool, not a platform. It pivoted away from an earlier,
more expansive "company OS" shape that included a tenant-platform shell
(dashboard, workspace-provisioning super-admin, marketing surfaces), a Build
engine (generate-an-application, project registry, kanban), an Events &
Actions automation engine, and a "vibe-code a throwaway prototype from the
graph" ideation mode. All of these are explicit non-goals now, not a hidden
backlog waiting to be promoted — the ideation mode in particular kept
resurfacing during design and was cut firmly enough to name here so it stops
reappearing. The load-bearing surfaces that remain are **Constitution**
(model the company) and its **governance layer**, with Ingest, Interviews,
Query, LLM Wiki, and an MCP server as the supporting cast — see
[[architecture]] for how those surfaces map onto the running system.

The reasoning behind the cut is simple: a tool that tries to also be an
app-generation platform and an automation engine stops being trustworthy at
any one job. Weave's bet is that a live, provenanced, governed knowledge
graph — done well — is valuable enough on its own to be the whole product.
