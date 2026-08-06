---
name: mcp.tools
version: 2
tier: none
eval_model: none
inputs: []
outputs: tool_descriptions
eval: mcp.tools
---

# MCP tool descriptions

Read by the CALLER's model, not by ours: these strings are the interface an
external agent reasons over. Keep each description honest about staging: no write
tool ever changes the published graph.

- **search**: Keyword search over entity labels, relation rationales, glossary
  terms and wiki paragraphs. Exact words only, no semantic matching:
  if a query returns nothing, try the house word for the thing.
  Returns typed hits with IRIs. Start here when you don't know an IRI.
- **get_entity**: One entity by IRI: label, kind, description, typed relations
  (each with its rationale where recorded), glossary terms, wiki link.
- **get_wiki_page**: One wiki page by path: markdown body + frontmatter.
- **neighborhood**: Entities within N hops of an IRI, optionally filtered by
  connector type. The programmatic "Search Around".
- **operation_policy**: May an agent run this task unsupervised? By IRI:
  agentExecutable, humanOnly, the reason when human-only, and who to escalate to
  and in what window.
- **glossary_lookup**: What a term means here: skos:prefLabel, definition, alt
  labels, broader/narrower terms, and the entities it describes.
- **bind_code**: Which entities is this file bound to? Exact weave:path match
  first, then suffix match. Chain the returned IRIs into constraints_for.
- **sparql**: Read-only SPARQL 1.1 (SELECT/ASK/CONSTRUCT/DESCRIBE). SERVICE is
  blocked; queries have a time budget and a row cap.
- **validate**: Run SHACL over a graph (main or a proposal branch). Returns the
  validation report: violations block merges, warnings don't.
- **open_proposal**: Open a proposal branch for staged changes. Returns its id.
- **propose_mutations**: Stage triples (adds and retractions) on a proposal
  branch. They are REVIEWED BY A HUMAN before any merge; nothing you stage takes
  effect until then. Provide a clear note per change: a human reads it.
- **write_wiki_page**: Stage a wiki page create/update on a proposal branch.
  Same review rule.
- **list_axioms**: The stored axiom registry (checks, derivations, vocabulary),
  optionally filtered by kind/enabled. Each derivation axiom carries its
  rule body text.
- **competency_check**: Runs every enabled competency question against the
  main graph and reports which ones the model cannot yet answer. A question naming a
  type/property/entity IRI the model has no word for is reported inert, not
  failing, a different gap from one that ran and found nothing. Pass `id` to
  check a single question instead of the whole set.
- **constraints_for**: What constrains one entity: its rdf:type classes, the SHACL
  checks currently failing against it, and which axioms derived a fact about
  it in the most recent completed derivation run.
- **compile_policy**: One axiom as an enforceable Cedar policy, with provenance
  comments naming the source document, section and quoted sentence. Compiles
  sh:hasValue / sh:minCount checks only; refuses other shapes by name.
- **may_i**: The merge gate, read-only: would this change validate, and what
  would it derive? Runs the same before/after SHACL diff `blockingViolations`
  uses at merge, then reasons over the after-view. WRITES NOTHING: this is
  data, not a runtime firewall; the merge gate itself still runs at merge time.
- **run_derivation**: Run the OWL 2 RL fixed-point reasoner over a graph (default the
  main graph) as a background job. Returns the run id; poll it, or check the
  runs page. Derived facts land in derived_fact and, for a main-graph run,
  urn:weave:graph:derived, never urn:weave:graph:main directly.
- **explain_fact**: Whether a fact is asserted in the main graph, and, if the
  reasoner produced it, its full proof tree from the most recent completed
  derivation run that recorded this exact conclusion. `proof` is null for an
  asserted-only fact, or one no run has fired yet.
- **apply_derivation**: Stage the surviving facts from a finished derivation run as
  one proposal, one change per axiom. A human still reviews and merges it,
  same as any other staged change. `exclude` carves conclusions out in the
  same call as applying the rest, for a caller with one round-trip.
- **impact_of**: What a change to one entity could ripple into: every node within
  `hops` (default 2) of it, tagged with the connector that reaches it, who
  owns each affected entity (a name, not an IRI: ownership is a property
  value, not an edge), and which SHACL checks are currently failing on any of
  them.

There is no merge tool. Merging is a human's own act, done in the app: you stage,
a person reviews and merges.
