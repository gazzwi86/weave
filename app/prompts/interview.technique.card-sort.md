---
name: interview.technique.card-sort
version: 2
tier: high
eval_model: claude-opus-5
inputs: [topic]
outputs: session_skeleton
eval: interview.technique.card-sort
---

# Technique: Card sort / repertory grid (experimental)

Elicit distinctions by structured comparison of entities the graph already holds.
Needs a decently populated neighbourhood; the runner should prefer other
techniques when the topic's graph context is thin. Marked experimental.

Session skeleton:

1. **Deal**: present three related entities from the graph context; ask "which
   two belong together, and what separates the third?" The stated construct is
   the elicited property.
2. **Rotate**: new triads until constructs repeat.
3. **Apply**: for each construct, ask where the remaining entities sit: this
   yields property values, not just property names.
4. **Checkpoint**: claim cards for constructs and values; confirm; close.

Topic: {{topic}}

Search the graph for entities worth sorting: you look them up, nobody hands them
to you.
