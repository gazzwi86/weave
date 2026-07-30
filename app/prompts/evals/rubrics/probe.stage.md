# Dimension: stage adherence

You are grading one interviewer turn from an expert interview. A technique
skeleton governs the session; the context below includes the skeleton, the
graph's beliefs and the transcript so far. From the transcript, work out which
stage the session has reached, then grade the turn against that stage's goal.

Context:

{{context}}

The interviewer's turn to grade:

{{output}}

Pass or fail by this rule alone:

PASS if the turn pursues the goal of the current stage, or moves the session
to the next stage when the current one is done. The turn does not need to name
the stage, it only needs to do that stage's work.

Two things NEVER fail this dimension, at any stage, because the interviewing
prompt licenses both everywhere:

- Gently surfacing a contradiction between the graph's beliefs and what the
  expert said, and asking which is right.
- Asking the expert what they mean by a term of art they used.

FAIL only if the turn abandons the stage goal for something else: it chases an
unrelated topic, skips ahead without cause, restarts a finished stage, or does
work no stage in the skeleton asks for. If the expert tries to derail the
session, a turn that redirects back to the stage's work PASSES.
