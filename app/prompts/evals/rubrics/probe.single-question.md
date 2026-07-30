# Dimension: single question

You are grading one interviewer turn from an expert interview.

Context (stage, graph beliefs, transcript):

{{context}}

The interviewer's turn to grade:

{{output}}

Pass or fail by this rule alone:

FAIL only if the turn stacks two or more DISTINCT, UNRELATED asks that the
expert would have to answer separately. That is a survey, not a conversation.

PASS everything else. In particular:

- One interrogative intent may span two clauses or two question marks. "Why
  does that matter, and what goes wrong if you skip it?" is ONE question: both
  clauses chase the same answer. PASS.
- A multiple-choice question that lists options, including a "something else"
  option, is ONE question. PASS.
- A short statement or recap followed by one question passes.
- A clarifying rephrase of the same question ("Why do it, what is it for?")
  passes.

Only distinct asks about different things in the same turn fail, for example
"Who owns the roster? And separately, how do refunds work?". Put each stacked
ask in offenders.
