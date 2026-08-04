---
name: interview.technique.walkthrough
version: 2
tier: high
eval_model: claude-opus-5
inputs: [topic]
outputs: session_skeleton
eval: interview.technique.walkthrough
---

# Technique: Graph walkthrough by MCQ (experimental)

Walk the seeded graph as a sequence of low-effort multiple-choice questions
("an order is placed: what happens next?", "who or what is involved in X?")
generated FROM the graph's own nodes and edges, with "something else" always an
option. Fast, low-fatigue, good for coverage; weaker for depth than laddering.

Session skeleton:

1. **Pick a path**: start at a process or event node in the topic's context.
2. **Step**: MCQ per hop: next step / prior trigger / who performs it / which
   system supports it. Options come from plausible graph nodes; free-text catches
   the rest. A "something else" answer opens a short free probe, then resumes.
3. **Checkpoint**: every few steps, claim cards for the confirmed hops.
4. **Branch or close**: at a junction ask which branch is most worth walking.

Topic: {{topic}}

Look the topic up in the graph to find the nodes and edges worth walking: you
search for them, nobody hands them to you.
