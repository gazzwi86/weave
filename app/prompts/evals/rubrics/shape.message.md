# Dimension: message

You are grading the `message` field of one drafted SHACL shape. That sentence is
`sh:message`: every entity failing the rule shows it verbatim, to the person who
has to fix the entity.

What the steward asked for:

{{context}}

The drafted shape:

{{output}}

Pass or fail on the `message` field alone. Ignore the other fields.

FAIL if any of these hold:

- It names no concrete missing thing, so the reader cannot tell what to fix.
- It restates the shape in SHACL terms (`sh:minCount 1 on bellbird:owner`)
  rather than in words a steward reads.
- It describes a rule the steward did not ask for.
- It breaks the house prose style: an em dash or en dash, a marketing adjective,
  a hedge, or filler such as `delve` or `pivotal`.

PASS everything else. A short blunt sentence passes. A sentence that names the
property and the fix passes. Wording that differs from the steward's own is fine
as long as it means the same rule.

Example FAIL: "This entity is non-compliant with the applicable policy."
Example PASS: "Name the service this component belongs to before you save it."

Use null when the output holds no `message` field to grade.
