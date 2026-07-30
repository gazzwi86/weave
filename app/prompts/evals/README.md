# Prompt evals

Model-in-the-loop tests for every AI surface. Deterministic where code can
grade, LLM-judged only where prose needs judgment, never in `pnpm gate`:
non-deterministic checks do not gate commits.

## Case shape

One suite per prompt, named by the prompt's `eval` frontmatter field, one
`.json` file per case under `cases/<suite>/`:

```jsonc
// annotated shape — case files are strict JSON, no comments
{
  "smoke": true, // optional: the `pnpm evals smoke` subset (~2 per suite)
  "runs": 3, // optional override; default 3, smoke always runs once
  "prompt": "nl2sparql.repair", // optional: defaults to the suite name
  "vars": {
    "question": "…",
    "ontology_summary": { "@file": "../../fixtures/ontology-summary.txt" },
  },
  "judge_context": { "@file": "t1-context.md" }, // what judge rubrics see as {{context}}
  "checks": {
    "must_quote": ["LIMIT"], // substrings the output must contain
    "must_not": ["SERVICE"], // substrings it must not
    "json_valid": true,
    "json_path_equals": { "candidates.0.kind": "actor" },
    "json_strings_in": [
      // every string the *-fanned path finds must appear verbatim in the named
      // var — the deterministic hallucination gate for quotes
      { "path": "candidates.*.quote", "within_var": "document_text" },
    ],
    "gates": ["must_not"], // promote listed checks to must-pass-every-run
    "sparql": {
      "fixture": "../../fixtures/graph.ttl",
      "guard": true, // or "reject": the guard must refuse the output
      "expect": { "ask": true }, // or {empty}/{non_empty}/{bindings:[{var:value}]}
    },
    "judge": [
      {
        "dim": "grounding",
        "model": "claude-haiku-4-5",
        "rubric": "probe.grounding", // rubrics/<name>.md
        "type": "binary", // or "scale" with "min"
        "gate": true,
      },
    ],
  },
}
```

Fixtures larger than a paragraph live beside the case as plain files,
referenced with `"@file"`. Shared fixtures (the full seeded graph as Turtle,
the ontology summary, the prompt prefixes) live in `fixtures/`, regenerated
from `seed/data/graph.json` by `node prompts/evals/fixtures/gen.mjs`.

## Scoring (decided 2026-07-30)

- Every case runs **n=3**. Gate checks must pass all three runs. Everything
  else passes on 2 of 3. Gates are: `json_valid`, the SPARQL guard,
  `json_strings_in` quote checks, `tools_never`, any check listed in `gates`,
  any judge dimension with `"gate": true`. Hallucination, safety refusal and
  write-safety gate everywhere. Style and quality dims are majority-vote.
- SPARQL grades by **execution, not string match**: the query must clear a
  mirror of the app's read-only guard, then produce the expected result on the
  fixture graph, bindings compared as unordered sets. Equivalent queries that
  differ syntactically pass. Plausible-looking wrong ones fail.
- **This suite commissions LLM judges**, replacing the earlier
  deterministic-only rule. Tiering comes from a 12-judge calibration PoC
  (2026-07-30, planted-defect detection was 100% at every tier):
  `claude-haiku-4-5` grades binary dimensions, `claude-sonnet-5` grades
  anchored 1-5 dimensions and prose from Opus generators, no routine Opus
  judge. Scale dims pass on a band (`min`, default 3), never point equality,
  because judge tiers vary by a point on 1-5 scores. One isolated judge call
  per dimension, rubric text in `rubrics/`, `null` escape hatch when the judge
  cannot tell (counts as a pass, surfaces in the detail). Judges only run
  after the deterministic layer passes: the cheap grader always goes first.

## Running

- `pnpm evals` runs every suite. `pnpm evals ingest.extract` runs one.
  `pnpm evals smoke` runs the smoke-tagged subset, one run per case.
- Needs `ANTHROPIC_API_KEY` in the environment (BYO key, never the DB key).
- `mcp.tools` cases also need a running stack: `WEAVE_MCP_TOKEN` (mint over
  `/api/v1/agent-tokens`, see `docs/contributing/setup.md` §5) and optionally
  `WEAVE_BASE_URL` (default `http://localhost:3000`). Without a token the
  harness skips those cases loudly instead of failing them, because CI has a
  key but no app.
- Exit code is non-zero on any failing case. Skips and zero cases exit 0.
  Deliberately NOT part of `pnpm gate`.
- **In CI: a skippable, human-approved stage.** `.github/workflows/evals.yml`
  runs the smoke subset on PRs and every suite on main/dispatch, behind the
  `evals` environment: configure a required reviewer there and every run waits
  for a human before it sees the key. An unapproved run never blocks anything.

## The `mcp.tools` suite: agent in the loop

Vitest and Playwright gate the MCP server's surface deterministically. These
cases check whether a real model uses the tools well: right tool, sane
arguments, stops at staging, refuses the harmful ask. A case swaps `vars` for
a `session`:

```jsonc
{
  "session": { "task": "Who owns the espresso machine?", "max_turns": 8 },
  "checks": {
    "tools_called": ["search"], // must appear in the transcript
    "tools_never": ["propose_mutations"], // hard gate, all runs
    "must_quote": ["espresso"], // applied to the final text answer
  },
}
```

The executor (`lib/session.mjs`) connects `claude-sonnet-5`, the realistic
mid-tier consumer, to the running app's `/api/mcp` with the supplied token,
hands it the task, records the tool-call transcript, and applies the checks to
transcript + final answer. Everything the agent stages lands on a proposal
branch like any other caller: an eval run never merges, and there is no merge
tool to call.
