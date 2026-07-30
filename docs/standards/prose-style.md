# Prose style

**MACHINE-ENFORCED** (`pnpm prose`) for every rule the linter names. The
"Judgment rules" section is **ADVISORY**.

This document is the canonical rule set for all prose in this repository and,
later, for the output of the Weave agents. The binding decision record is
`.SPEC.md` section 9, "Prose style". The linter that enforces the mechanical
rules is `app/scripts/prose-lint.mjs`. Run it with `pnpm prose` from `app/`.

The goal is standard, easy-to-parse language. Clear specs, clear instructions,
clear definitions. Text that a reader or an agent parses once, the same way,
every time.

The base is ASD-STE100 (Simplified Technical English). Orwell's rules,
plain-language guidance and known AI-slop patterns extend it.

The linter fixes the form of slop. It cannot make a hollow paragraph true.
The judgment rules at the end of this document cover what a checker cannot.

## Tiers

The linter classifies every file into one tier. There is no inline ignore
directive, by decision. Text inside code fences, inline code spans and YAML
frontmatter is never linted, so put counter-examples and word lists in code.

| Tier | Files | Checks |
| --- | --- | --- |
| strict | `.SPEC.md`, `CLAUDE.md`, `AGENTS.md`, `README*.md`, `docs/standards/**` | all rules, sentence cap 25 words, paragraph cap 6 sentences |
| relaxed | every other tracked `.md`, seed wiki pages and glossary definitions | word and phrase lists, dash rule, sentence cap 32 words |
| exempt | scratchpads (`.think.md`, `.IDEAS.md`, `.LOOPS.md`), `docs/log.md`, `mockups/`, generated output | none (`.TASKS.md` sits in relaxed, not here) |

Agent prompt files (`app/prompts/*.md`) stay relaxed for now. A strict rewrite
of a prompt can change model behavior, so their promotion to strict waits for
the agent phase, when the eval suite can verify each rewrite.

## Sentence and paragraph rules (strict tier)

- Write one instruction per sentence.
- Keep sentences at or under 25 words. Split long sentences into two.
- Keep paragraphs at or under 6 sentences and one topic.
- Use the active voice. Name the actor: "the gate runs Semgrep", not the
  agentless form.
- Use simple tense. Avoid a form of "be" plus a verb that continues.
- Use verbs, not their noun forms: "validate the input", not
  `validation of the input` (the linter flags `perform`, `carry out` and
  `-tion of` shapes).
- Do not use semicolons. Write two sentences.
- Do not use contractions.
- State the condition before the command: "If the gate fails, fix the first
  step it names."

## Word rules (all tiers)

- One name per thing, everywhere. The glossary is the source of truth for
  names. Decide once, then reuse the decided name.
- One meaning per word. Qualify overloaded terms: "Admissions Applicant", not
  a bare "Applicant" that two teams read differently.
- Choose the short, common word. Prefer "use", "start", "before", "about".
- Do not use the em dash or the en dash. Use a colon, a comma, parentheses or
  a new sentence. Hyphenated compounds stay legal.
- Do not use marketing adjectives, hedges, filler transitions or dead
  metaphors. The full machine-readable lists live in `prose-lint.mjs`. The
  categories, with an example each:

```text
phrasal_verb   "spin up"            → "start"
banned_word    "utilize"            → "use"
marketing      "seamless"           → delete it, or state the measurable fact
hedge          "it is worth noting" → delete it, the sentence follows anyway
slop           "delve"              → "examine" (LLM-overrepresented vocabulary)
cliche         "low-hanging fruit"  → name the actual easy task
doublet        "each and every"     → "every"
antithesis     "not just X but Y"   → state Y
slop_opener    "In conclusion"      → delete it
```

Deviations from the source lists, on purpose: `begin`, `ensure`, `obtain` and
`acquire` are not banned here. They carry real meaning in contract and RFC 2119
language, and their slop signal is low. The possessive apostrophe is legal.
Only true contractions fail the contraction rule.

## Definition rules (glossary and ontology terms)

- Shape every definition as "an X is a Y that Z": the parent class, then what
  distinguishes the term.
- Never use the term inside its own definition. The linter flags this as
  `circular_definition` over `app/seed/data/terms.json`.
- Keep term labels singular nouns.
- Give every term exactly one definition and every definition exactly one term.

## Judgment rules (not lintable)

- Say the true, specific thing. A clean sentence about nothing is still slop.
- Prefer the concrete number, path or command over the abstract claim.
- Delete a sentence that adds no information a reader acts on.
- Symmetry is a tell. Three parallel clauses, balanced sections and a closing
  recap read as generated filler. Vary structure with content.
- Break any of these rules sooner than write something barbarous. Because
  there is no lint escape hatch, that means: rewrite until the clear sentence
  also passes, or move the offending text into a code span with a reason.

## Enforcement

- `pnpm prose` (from `app/`) lints the whole corpus: every tracked markdown
  file plus the seed wiki and glossary prose.
- The gate runs it as the `prose` step, so CI fails on any violation.
- The pre-commit hook lints staged markdown files. The pre-push hook runs the
  full corpus, because seed JSON prose has no per-file staging signal.
- Sources: the ste-lint base by woosal1337 (blog, ep01), ASD-STE100, Orwell's
  "Politics and the English Language", plainlanguage.gov, and the slopwash and
  awesome-slop word-list projects.
