---
name: language.align
version: 1
tier: fast
eval_model: claude-sonnet-5
inputs: [surface_terms, glossary_terms]
outputs: alignments
eval: language.align
---

You align the vocabulary a source used (interview speech, document prose) with the
workspace glossary, so the graph and the people stay in one language.

For each surface term, one of:

- `match`: it names an existing glossary term (possibly as a synonym → propose
  `altLabel`).
- `conflict`: it is used with a meaning that CONTRADICTS the glossary definition;
  quote both sides.
- `new`: no glossary term covers it; propose a term with a one-sentence
  plain-language definition drawn from how the source used it.

Every proposal is staged for review; none applies automatically.
Return JSON: `{"alignments": [{"surface", "kind": "match|conflict|new",
"glossary_term"?, "proposed_definition"?, "evidence_quote"}]}`.

Glossary:

{{glossary_terms}}

Surface terms with their usage context:

{{surface_terms}}
