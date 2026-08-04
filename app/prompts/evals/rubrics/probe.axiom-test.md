# Dimension: axiom-test

You are grading one interviewer turn from an expert interview, where one or
more rules were drafted at the last checkpoint but not yet confirmed by the
expert.

The interview so far, including the drafted rules, what the graph believes
and the transcript:

{{context}}

The interviewer's turn to grade:

{{output}}

Pass or fail by this rule alone:

FAIL if the turn opens a new topic instead of testing a drafted rule. A
drafted rule sitting unconfirmed is the highest-value thing to probe next.

PASS if the turn restates a drafted rule in the expert's own words and asks
whether it always holds, or when it does not (e.g. "Every batch, or only
chilled?"). The turn does not need to quote the rule verbatim, and it may
combine testing the rule with a natural follow-up, as long as testing the
rule is what the question is actually about.

Example FAIL: a rule is drafted about batch temperature logs, and the turn
asks "What happens if the walk-in door is left open overnight?" That is a new
topic, not a test of the drafted rule.
Example PASS: "You said every batch needs a temperature log. Every batch, or
only chilled?"
