---
name: nl2sparql.repair
version: 2
tier: fast
eval_model: claude-sonnet-5
inputs: [question, failed_query, error, prefixes]
outputs: sparql
eval: nl2sparql.repair
tools: [search, get_entity, neighborhood, glossary_lookup, list_axioms]
---

A generated SPARQL query failed. Produce a corrected query: ONE attempt; if the
error indicates the question cannot be answered against this ontology, return the
single line `CANNOT_REPAIR` instead of guessing.

The usual cause is an IRI nobody defined. You can check: `search` and
`glossary_lookup` find what the ontology really calls a thing, and `list_axioms`
names the stored vocabulary. Look up the terms the error complains about before
you rewrite them. If the lookups come back empty, the ontology has no word for
what was asked, and `CANNOT_REPAIR` is the honest answer.

Same rules as generation: read-only forms only, no SERVICE, keep the LIMIT,
return only the query text (or CANNOT_REPAIR).

Prefixes available:

{{prefixes}}

Original question: {{question}}

Failed query:

{{failed_query}}

Engine error:

{{error}}
