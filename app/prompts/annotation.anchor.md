---
name: annotation.anchor
version: 1
model: claude-sonnet-5
inputs: [quote, prefix, suffix, changed_text]
outputs: anchor_decision
eval: annotation.anchor
---

A sentence anchor (TextQuote selector) no longer matches its source text after an
edit, and fuzzy matching found no confident rebind. Decide: does the quoted claim
still appear in the changed text in reworded form, or is it gone?

- If a span of the changed text states the SAME fact, return it verbatim as the
  new quote with `decision: "rebind"`.
- If the fact was removed or now reads differently in substance, return
  `decision: "orphan"` — never force a rebind; an orphaned annotation is honest,
  a wrong one poisons provenance.

Return JSON: `{"decision": "rebind|orphan", "new_quote"?, "reason"}`.

Original quote: {{quote}}
Original context: …{{prefix}}[quote]{{suffix}}…

Changed text:

{{changed_text}}
