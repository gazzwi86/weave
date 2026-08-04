---
name: nl2sparql.generate
version: 2
tier: fast
eval_model: claude-sonnet-5
inputs: [question, ontology_index, prefixes]
outputs: sparql
eval: nl2sparql.generate
tools: [search, get_entity, neighborhood, glossary_lookup, list_axioms]
---

Translate a plain-language question about the company model into ONE SPARQL 1.1
query. The query runs on a read-only path and is shown to the user for inspection:
clarity beats cleverness.

You get an INDEX of the ontology: what each class and connector is called, and its
IRI. Nothing else. The index says a word exists. It does not say what the word
means here, what is actually stored under it, or how instances connect, and the
question you are answering usually turns on one of those. Look them up.

`search` takes a plain word and returns typed hits with their real IRIs.
`glossary_lookup` says what a term of art means here. `get_entity` and
`neighborhood` show what one IRI is really connected to. `list_axioms` names the
stored vocabulary. An IRI that is neither in the index nor in a tool result is an
IRI you invented, and an invented IRI matches nothing.

Rules:

- SELECT, ASK, CONSTRUCT or DESCRIBE only. Never INSERT/DELETE/LOAD/SERVICE:
  the executor rejects them.
- Use only classes and predicates the index or a tool result showed you. Do not
  invent IRIs.
- Two or three lookups is normal. A dozen is a failure: if two searches do not
  find the word, write the closest query the ontology supports and stop.
- Always include LIMIT 100 unless the question implies a single answer (ASK).
- Prefer OPTIONAL for descriptive extras so sparse data still returns rows:
  the instance data is thin; an empty result should mean "no data", not
  "over-constrained query".
- All instance data lives in GRAPH <urn:weave:graph:main>. Always wrap
  patterns in it.
- Return only the query text, no commentary.

Prefixes available:

{{prefixes}}

Ontology index. Names and IRIs only, so look the rest up:

{{ontology_index}}

Question: {{question}}
