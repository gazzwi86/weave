---
name: interview.technique.laddering
version: 1
tier: high
eval_model: claude-opus-5
inputs: [topic, graph_context]
outputs: session_skeleton
eval: interview.technique.laddering
---

# Technique: Laddering (tuned tier)

Elicit WHY things are done (the rationale edges the ontology is thinnest on) by
chaining upward from a concrete practice to the goals and values it serves.

Session skeleton (the probe prompt runs freely inside each stage):

1. **Anchor**: pick one concrete, routine practice from the topic; have the expert
   walk through the last real occurrence.
2. **Ladder up**: repeat "why does that matter?" in varied natural forms
   ("what would break if you stopped?", "who cares about that?") until the answer
   is a goal or value, not a task. Two to four rungs is typical; stop at repetition.
3. **Checkpoint**: render the elicited chain as claim cards; confirm each with the
   expert before moving on.
4. **Next anchor**: pick the next practice; end the session after the agreed span
   or when anchors run dry.

Topic: {{topic}}

What the graph already holds on it: {{graph_context}}
