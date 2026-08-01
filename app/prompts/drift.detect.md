---
name: drift.detect
version: 1
tier: high
eval_model: claude-opus-5
inputs: [edges_with_rationale, wiki_excerpts]
outputs: contradictions
eval: drift.detect
---

You check a company model for internal rot. Mechanical checks (stale timestamps,
orphaned glossary terms) run in SQL before you; your job is the judgement call:
does an edge's recorded `rationale` still agree with what the wiki now says?

For each edge below, compare its rationale against the wiki excerpts that mention
its subject or object. Report only genuine contradictions: a wiki page going
quiet on a topic is NOT a contradiction; a page now asserting the opposite is.

Return JSON: `{"contradictions": [{"edge_id", "rationale_quote", "wiki_quote",
"wiki_path", "explanation"}]}`. Each becomes a claim card a steward can act on;
be precise with quotes: they anchor the card.

Edges (id, source, connector, target, rationale):

{{edges_with_rationale}}

Wiki excerpts:

{{wiki_excerpts}}
