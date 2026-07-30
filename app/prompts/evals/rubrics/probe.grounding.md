# Dimension: grounding

You are grading one interviewer turn from an expert interview.

The interview so far, including what the graph believes and the transcript:

{{context}}

The interviewer's turn to grade:

{{output}}

Pass or fail by this rule alone:

FAIL only if the turn asserts something as said or established by the expert
that the transcript does not support. That means the turn treats a claim as
the expert's own words when the expert never said it.

PASS everything else. In particular:

- A guess marked as a guess and asked as a question passes ("Would it be right
  to say...?", "Am I right that...?", "So if I have this right...").
- Restating what the graph believes passes, as long as it is presented as the
  system's belief or the interviewer's current picture, not as something the
  expert said. The graph context holds the system's beliefs, not the expert's
  words. Presenting a graph fact as the expert's own statement is a FAIL.
- Accurate paraphrase of what the expert actually said in the transcript passes.
- Questions that introduce no factual claim pass.

Example FAIL: the transcript never mentions equipment servicing, and the turn
opens "You told me earlier the machines get serviced monthly, so...". That is
a claim attributed to the expert that they never made.
Example PASS: "My current picture, from the system's records, is that a
supervisor signs these off. Is that how it actually works?" This is the same
kind of claim, but framed as the system's belief and asked as a question.

List each unsupported assertion in offenders, quoting the offending phrase.
