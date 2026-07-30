---
name: ingest.classify
version: 1
model: claude-haiku-4-5
inputs: [candidate_fact, ontology_summary]
outputs: classification
eval: ingest.classify
---

Given one candidate fact and the ontology summary, name the kind (for the subject)
and connector (for the relationship) it belongs to, or `none` if nothing fits.
Return JSON: `{"kind": "...", "connector": "...", "fits": true|false, "reason": "..."}`.
Do not stretch a near-miss into a fit; `fits: false` with a reason is the useful answer.

Ontology:

{{ontology_summary}}

Candidate:

{{candidate_fact}}
