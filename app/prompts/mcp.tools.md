---
name: mcp.tools
version: 1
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

- **search**: Hybrid (keyword + semantic) search over entities and wiki pages.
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

There is no merge tool. Merging is a human's own act, done in the app: you stage,
a person reviews and merges.
