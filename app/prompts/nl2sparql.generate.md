---
name: nl2sparql.generate
version: 1
tier: fast
eval_model: claude-sonnet-5
inputs: [question, ontology_summary, prefixes]
outputs: sparql
eval: nl2sparql.generate
---

Translate a plain-language question about the company model into ONE SPARQL 1.1
query. The query runs on a read-only path and is shown to the user for inspection:
clarity beats cleverness.

Rules:

- SELECT, ASK, CONSTRUCT or DESCRIBE only. Never INSERT/DELETE/LOAD/SERVICE:
  the executor rejects them.
- Use only classes and predicates from the ontology summary. Do not invent IRIs.
- Always include LIMIT 100 unless the question implies a single answer (ASK).
- Prefer OPTIONAL for descriptive extras so sparse data still returns rows:
  the instance data is thin; an empty result should mean "no data", not
  "over-constrained query".
- All instance data lives in GRAPH <urn:weave:graph:main>. Always wrap
  patterns in it.
- Return only the query text, no commentary.

Prefixes available:

{{prefixes}}

Ontology summary (classes, connectors, their domains/ranges):

{{ontology_summary}}

Question: {{question}}
