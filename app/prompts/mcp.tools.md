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
- **glossary_lookup**: What a term means here: skos:prefLabel, definition, alt
  labels, broader/narrower terms, and the entities it describes.
- **sparql**: Read-only SPARQL 1.1 (SELECT/ASK/CONSTRUCT/DESCRIBE). SERVICE is
  blocked; queries have a time budget and a row cap.
  ALL INSTANCE DATA LIVES IN A NAMED GRAPH: wrap every pattern in
  GRAPH <urn:weave:graph:main> { ... }. A query over the default graph
  parses, runs and returns nothing, which is not the same answer as
  'the business has no data'.
- **open_proposal**: Open a proposal branch for staged changes. Returns its id.
- **propose_mutations**: Stage triples (adds and retractions) on a proposal
  branch. They are REVIEWED BY A HUMAN before any merge; nothing you stage takes
  effect until then. Provide a clear note per change: a human reads it.

Eight tools, not twenty-one. The registry holds thirteen more bodies
(`app/src/lib/tools/registry.ts`) that no consuming system reads yet, so they are
held back rather than offered: a shorter list is a list a model picks correctly
from. `sparql` answers most of what they answered.

A REFUSAL IS JSON, not a sentence. An `isError` result carries
`{ error, code, retryable }`. `code` is one of `not_found`, `forbidden`,
`invalid_argument`, `unsupported`, `no_identity`, `unavailable`. Only
`unavailable` sets `retryable`. For every other code, making the same call again
gets the same answer.

There is no merge tool. Merging is a human's own act, done in the app: you stage,
a person reviews and merges.
