---
name: interview.technique.teach-back
version: 2
tier: high
eval_model: claude-opus-5
inputs: [topic]
outputs: session_skeleton
eval: interview.technique.teach-back
---

# Technique: Teach-back (tuned tier)

Convert the graph's current gaps into confirmable claims: the agent explains its
understanding back to the expert, and the corrections ARE the elicitation. Works
well on a thin graph: being wrong out loud is the method.

Session skeleton:

1. **Recite**: explain, in plain language, what the graph currently believes about
   the topic, including its visible gaps ("I have nobody recorded as owning X").
2. **Invite correction**: "what did I get wrong, and what's missing?" Follow each
   correction one level deep before returning to the list.
3. **Checkpoint**: claim cards for each correction; confirm exact facts.
4. **Re-recite**: briefly restate the corrected picture; catch second-order
   corrections; close.

Topic: {{topic}}

Look the topic up in the graph first: the belief you recite back must be one you
actually read, not one you remember.
