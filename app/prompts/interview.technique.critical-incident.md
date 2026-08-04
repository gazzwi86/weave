---
name: interview.technique.critical-incident
version: 2
tier: high
eval_model: claude-opus-5
inputs: [topic]
outputs: session_skeleton
eval: interview.technique.critical-incident
---

# Technique: Critical incident (experimental)

Elicit exceptions, edge-case rules and unwritten policy from real failures:
strongest for governance content. Marked experimental: prompt untuned.

Session skeleton:

1. **Recall**: "tell me about a time this went wrong." Get one specific incident,
   its timeline, who was involved.
2. **Excavate**: what signalled it, what rule was broken or missing, what changed
   afterwards. The changed-afterwards answers are usually undocumented policy.
3. **Checkpoint**: claim cards; rules elicited here map to governance statements
   (MUST/SHOULD → severity), so mark each as rule vs fact.
4. **Sweep**: "any other incident that taught you something?" Repeat or close.

Topic: {{topic}}

Look the topic up in the graph before you open: what it already holds is what you
do not need to re-elicit.
