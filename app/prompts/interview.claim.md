---
name: interview.claim
version: 2
tier: fast
eval_model: claude-sonnet-5
inputs: [utterances, ontology_summary]
outputs: candidate_claims
eval: interview.claim
---

Distil candidate claims from these interview utterances. A claim is one typed fact
the expert stated or confirmed: subject, predicate, object against the ontology
below. It will be rendered back to the expert as a plain-language claim card for
confirmation, then staged for steward review; nothing applies automatically.

Rules:

- Only what was said. An interviewer guess counts ONLY if the expert confirmed it.
- Every claim carries the utterance id(s) it derives from, and a verbatim `quote`.
- `confidence` 0 to 1 reflects how explicitly the expert committed ("we always…" = high;
  "I think maybe…" = low).
- Unknown types: emit with `unknown_type` set: auto-rejection with explanation is
  the designed path, not a failure.

Ontology:

{{ontology_summary}}

Utterances (id: speaker: text):

{{utterances}}

Return JSON: `{"claims": [{"subject", "predicate", "object", "kind", "quote",
"utterance_ids", "confidence", "unknown_type"?}]}`.

## Prose style

Any prose you write inside output fields follows the house style. Quoted source
text stays verbatim, always.

- Short sentences, one idea each. Active voice. Plain words: `use` not `utilize`,
  `before` not `prior to`.
- Never use the em dash or the en dash: use a colon, a comma or a new sentence.
- No marketing adjectives (`seamless`, `robust`), no hedges (`it is worth noting`),
  no LLM filler (`delve`, `tapestry`, `pivotal`, `foster`, `showcase`).
- One name per thing: reuse the glossary term, never a synonym.
