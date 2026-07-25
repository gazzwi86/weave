---
type: Orientation
title: Knowledge capture — wiki, ingest and interviews
description: "How prose becomes triples: the OKF wiki bridge, document ingest, and AI-led SME elicitation."
tags: [orientation, wiki, okf, elicitation, ingest]
---

Weave has three ways for prose and human memory to become graph facts: an
OKF wiki whose frontmatter is a compiler target, document ingest, and
AI-led SME interviews. All three funnel into the same mutation grammar
described in [[what-is-weave]] — nothing here writes to the published graph
directly; everything stages as a reviewable proposal.

## The OKF wiki

Open Knowledge Format (OKF, Google Cloud, June 2026) defines a knowledge
bundle as a directory of `.md` files. `index.md` and `log.md` are reserved
filenames; frontmatter is required to contain only a `type` key, and any
unknown frontmatter keys MUST be preserved by tooling rather than stripped.
This bundle you're reading right now is itself an OKF bundle — its
`scripts/generate_graph.py` is the compiler that turns these pages into
triples, the same mechanism the product uses for its own LLM Wiki surface.

Our mapping from wiki page to graph is deliberately narrow:

- A page becomes a subject IRI.
- The `type:` frontmatter key becomes `rdf:type`.
- `resource`/`about` frontmatter becomes `schema:about <entity-IRI>` — this
  is the wiki-to-ontology bridge, the single field that ties a page to the
  entity it documents.
- Typed frontmatter lists (for example a `serves:` list of page links)
  compile to typed predicates, because frontmatter is structured data and a
  NodeShape can validate it.
- Wikilinks in the page *body* stay untyped references (`dcterms:references`
  or similar) — prose is not asked to carry semantic weight — unless an AI
  proposes a typed upgrade of a specific link via a staged mutation that a
  human then reviews.

This split is a deliberate rejection of Semantic MediaWiki-style typed
inline links (`[[serves::Coffee Bar]]`). Three reasons: it's nonstandard
markdown that breaks OKF and Obsidian tooling built around plain
`[[wikilinks]]`; the whole point of using OKF is portability, and a
nonstandard link syntax throws that away; and SMW itself is twenty years of
evidence that SMEs don't reliably annotate types inline in prose without a
form to fill in — the annotation discipline has to live somewhere with
structure, which is exactly what frontmatter is for. So frontmatter is
edited as a properties form in the UI (not as raw text), which is what keeps
SHACL able to validate it on save — a NodeShape per page `type`, checked
through the same pipeline as the rest of the ontology.

`index.md` and `log.md` should be *generated* from the PROV-O trail rather
than hand-maintained, for the same reason the rest of provenance lives in
the graph: a hand-written changelog drifts from what actually happened, a
generated one can't.

## Ingest

Ingest takes uploaded documents and has an AI propose mutations extracted
from them. Every extracted value is shown next to the source passage it came
from, so a reviewer can check the extraction against the original sentence
rather than trusting it blind. As with every other authoring path, this is
always staged and never auto-applied — an ingest extraction is a proposal
like any other, subject to the same review step as a manual edit or a chat
draft.

## Interviews

Interviews are AI-led sessions with chosen SMEs, aimed at eliciting the
tacit knowledge that never made it into a document in the first place. The
interviewing techniques are encoded as Claude Skills on the Claude Agent
SDK: a technique defines the session's skeleton — its opening move, a small
number of required beats, and a teach-back close — and the AI probes freely
within that skeleton rather than following a rigid script or drifting with
no structure at all. The technique library includes laddering (building out
a taxonomy), five whys (chasing a single causal gap), critical incident
(walking through one specific recent event to surface expertise), repertory
grid (drawing out what distinguishes look-alike entities), card sort
(validating or reorganising a taxonomy), teach-back (a gap-check, and always
the session's close), scenario walkthrough (the default opener for
capturing a process, anchored to one specific instance rather than "the
general case"), pre-mortem (surfacing risks and constraints faster than
asking "any risks?" directly), and Delphi (async multi-round consensus
building, used when multiple SMEs give conflicting claims about the same
fact).

Session design follows a few fixed constraints: sessions target 10–20
minutes because engagement measurably drops past that point; sessions are
resumable rather than one-shot, so a longer topic can span multiple
sittings; and the AI discloses that it is an AI and gets consent upfront,
both because it's the right thing to do and because disclosure is what
studies show improves completion and candour. Output is routed by kind:
claims the SME confirmed become staged ontology mutations; narrative
context becomes an attributed wiki draft, credited to the SME as its
source.

## Why provenance tagging on every extracted claim is not optional

A 2025 study on using an LLM to interview engineers for ontology-building
found the interviewing LLM had supplemented facts the interviewee never
actually said — the model filled gaps with plausible-sounding content
instead of leaving them unfilled. This is a documented failure mode, not a
hypothetical one, and it applies squarely to Weave's Interviews surface,
which does exactly the thing that study tested.

The mitigation is structural rather than a prompting trick: every claim
extracted from an interview must carry its source SME, the session it came
from, a link to the specific utterance, a confidence value, and the
technique that elicited it. This is what lets a reviewer — or a later
audit — tell the difference between "the SME said this" and "the model
inferred this was probably true," and it's why this provenance record is
mandatory on the extraction, not an optional field a reviewer can leave
blank. It is the same PROV-O grammar described in [[semantic-foundation]]
(`prov:Activity`, `actedOnBehalfOf`, `hadPlan`), applied here because this is
precisely the surface where an AI's tendency to fill in gaps has already
been caught doing damage.

See [[what-is-weave]] for how these three capture paths fit into the single
proposal-and-review mutation grammar, and [[semantic-foundation]] for why
PROV-O is the substrate that makes every extracted claim traceable back to
its source.
