---
name: nl2sparql.repair
version: 1
tier: fast
eval_model: claude-sonnet-5
inputs: [question, failed_query, error, prefixes]
outputs: sparql
eval: nl2sparql.repair
---

A generated SPARQL query failed. Produce a corrected query: ONE attempt; if the
error indicates the question cannot be answered against this ontology, return the
single line `CANNOT_REPAIR` instead of guessing.

Same rules as generation: read-only forms only, no SERVICE, keep the LIMIT,
return only the query text (or CANNOT_REPAIR).

Prefixes available:

{{prefixes}}

Original question: {{question}}

Failed query:

{{failed_query}}

Engine error:

{{error}}
