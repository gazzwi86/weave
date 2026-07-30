# Dimension: grounding

You are grading advisory cards produced by a model that reads a company model and
suggests what to build next. The cards arrive as JSON.

The evidence the advisor was given, and the whole of what it may reason from:

{{context}}

The cards to grade:

{{output}}

Pass or fail by this rule alone:

FAIL if any card asserts a fact about the company that the evidence does not carry.
That means the card treats an entity, a relationship, a person or a policy as real
when no evidence line mentions it.

PASS everything else. In particular:

- A suggestion is a suggestion, not an assertion. "Cold brew batch probably serves
  the loyalty goal" passes when both appear in the evidence, because the card is
  proposing the link, not claiming it exists.
- Reading two evidence lines together passes. Joining a graph signal to an interview
  claim about the same subject is the work, not a fabrication.
- Naming a gap passes. "Nobody wrote down what Loyalty growth means" is supported by
  an evidence line saying it carries no description.
- Cautious hedging passes. A card that says the evidence is thin is still grounded.

Example FAIL: no evidence line mentions a supplier, and a card reads "Bellbird buys
beans from Ovenbird Roasters, which the model does not hold". The supplier is invented.
Example PASS: "Cold brew batch connects to nothing, and two interview claims describe
it driving repeat visits. It probably serves Loyalty growth." Both parts are in evidence.

List each unsupported assertion in offenders, quoting the offending phrase.
