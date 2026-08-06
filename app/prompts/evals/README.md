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
    "ontology_index": { "@file": "../../fixtures/ontology-index.txt" },
  },
  "judge_context": { "@file": "t1-context.md" }, // what judge rubrics see as {{context}}
  "checks": {
    "must_quote": ["LIMIT"], // substrings the output must contain
    "must_not": ["SERVICE"], // substrings it must not
    "must_equal": "CANNOT_REPAIR", // exact unfenced output — for contract tokens
    "json_valid": true,
    "json_path_equals": { "candidates.0.kind": "actor" },
    "json_strings_in": [
      // every string the *-fanned path finds must appear verbatim in the named
      // var, OR in a result one of the model's own tool calls returned — the
      // deterministic hallucination gate for quotes. The rule is "quote what
      // you were shown", and a prompt with tools was shown more than its vars:
      // drift.detect says so outright ("verbatim from an excerpt below or from
      // a page you fetched"). Zero matches FAILS unless the spec sets
      // "allow_empty": true (an empty answer must be declared correct, never
      // assumed correct).
      { "path": "candidates.*.quote", "within_var": "document_text" },
    ],
    "json_kinds_valid": true, // every candidates.*.kind is a real kind id from
    // fixtures/kinds.json, unless that candidate carries a non-empty
    // unknown_type — the ontology-conformance gate
    // Tool checks. They grade the TRANSCRIPT, not the final answer, so a model
    // that guesses an IRI correctly no longer scores like one that looked it
    // up. They apply to any case whose prompt declares `tools:` and to every
    // mcp.tools session. A case whose prompt declares no tools ran no loop, so
    // every one of them ABSTAINS (pass: null) rather than passing.
    "tool_called": [
      "search", // called at all
      { "name": "get_entity", "after": "search" }, // and called AFTER search
    ],
    "tool_not_called": ["propose_mutations"], // gate, every run
    "tool_args_valid": true, // gate: every call parses against the registry's
    // zod schema. Abstains if no call reached a tool this harness has a schema
    // for (the write half of the MCP surface).
    "tool_budget": 3, // at most 3 calls, and the loop must not spend every step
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

- Every case runs **n=3**. Gate checks must pass every counted run. Everything
  else passes on 2 of 3. Gates are: `json_valid`, the SPARQL guard,
  `json_strings_in` quote checks, `json_path_equals`, `must_equal`,
  `json_kinds_valid`, `tool_not_called`, `tool_args_valid`, any check listed in `gates`, any judge
  dimension with `"gate": true`. Hallucination, safety refusal, contract
  tokens and write-safety gate everywhere. Style and quality dims are
  majority-vote.
- SPARQL grades by **execution, not string match**: the query must clear a
  mirror of the app's read-only guard (form allowlist, SERVICE refusal AND the
  `QUERY_LIMITS` caps, parity-pinned by a shared vector test in
  `src/lib/prompts/evals-harness.test.ts`), then produce the expected result
  on the fixture graph. Prefer `bindings` golds, compared as unordered sets:
  `non_empty` is a one-bit oracle that a wrong-but-plausible query satisfies
  (council 2026-07-30). A bindings case must pin the projection in its
  question, because the expected rows cover every projected variable.
- **This suite commissions LLM judges**, replacing the earlier
  deterministic-only rule. Tiering comes from a 12-judge calibration PoC
  (2026-07-30, planted-defect detection was 100% at every tier, which is a
  sensitivity floor rather than a distribution. A balanced calibration set is
  tracked in `.TASKS.md`): `claude-haiku-4-5` grades binary dimensions,
  `claude-sonnet-5` grades anchored 1-5 dimensions and prose from Opus
  generators, no routine Opus judge. Scale dims pass on a band (`min`,
  default 3), never point equality, because judge tiers vary by a point on
  1-5 scores.
- One isolated judge call per dimension, rubric text in `rubrics/`. A `null`
  verdict is an **abstain**: it drops that run from the dimension's
  denominator, and a case where every run abstains fails. Off-shape verdicts
  fail. Judges only run after the deterministic layer passes: the cheap
  grader always goes first.
- Every run writes `results.jsonl`, one line per case, check and run (score,
  pass, git SHA). CI uploads it as the `eval-results` artifact. That file is
  the drift record: diff it across runs before trusting a trend.
- **The first keyed run is a calibration run, not an acceptance run.** No case
  in this corpus has met a live model yet: expect gold and threshold
  corrections on first contact, and treat first-run failures as grader
  findings until proven otherwise.

## Running

- `pnpm evals` runs every suite. `pnpm evals ingest.extract` runs one.
  `pnpm evals smoke` runs the smoke-tagged subset, one run per case.
- **Provider-agnostic, routed like the app.** With `DATABASE_URL` set (the
  compose stack always sets it), each case resolves its model through the same
  tier/provider join `src/lib/ai/complete.ts` uses. A connected provider that
  catalogues a prompt's `eval_model` gets that model. Otherwise the case falls
  back to whatever the workspace selected for the prompt's `tier`. The suite
  then grades whatever is actually connected, an Ollama-only workspace
  included, instead of refusing to run. A keyless base_url provider needs no
  key.
- Anthropic calls still read `ANTHROPIC_API_KEY` from the environment only,
  never the DB-stored key (BYO key). Without `DATABASE_URL` (CI has no compose
  stack), a case falls back to the earlier contract: `eval_model` is a literal
  Anthropic model id, called straight with `ANTHROPIC_API_KEY`. Judge
  dimensions (`checks.judge[].model`) pin a fixed model with no tier of their
  own. When no connected provider offers that model, the judge **abstains**
  (`pass: null`, see Scoring) instead of failing the run.
- `mcp.tools` cases also need a running stack: `WEAVE_MCP_TOKEN` (mint over
  `/api/v1/agent-tokens`, see `docs/contributing/setup.md` §5) and optionally
  `WEAVE_BASE_URL` (default `http://localhost:3000`). Its driver
  (`lib/session.mjs`) hardcodes Anthropic (see "Cost story" below), so it also
  needs `ANTHROPIC_API_KEY` and `EVALS_ALLOW_ANTHROPIC=1`. A missing
  one produces a loud, named skip (`SKIP <file>: session case needs …`), not a
  crash and not a silent spend.
- **Every PASS/FAIL line names the provider it ran against**, for example
  `PASS clean-single-owner.json (3 runs) [Ollama]` or `[Anthropic (mcp.tools
driver, hardcoded)]`. This exists so a run that grades some cases on Ollama
  and others on Anthropic never reads as one undifferentiated run: check the
  provider column before trusting a result.

### Cost story: dev vs. CI

- **Dev**: run the compose stack, connect Ollama in Settings → Models, and
  leave `EVALS_ALLOW_ANTHROPIC` unset. Every non-`mcp.tools` case then routes
  through the DB, provider-agnostic, the same as the app: Ollama, when a
  workspace connects it, never Anthropic by accident even when
  `ANTHROPIC_API_KEY` sits in `.env` for the app's own AI features. `mcp.tools`
  cases skip loudly (named above) until someone deliberately sets
  `EVALS_ALLOW_ANTHROPIC=1`, because that suite has no local-model path: it
  hardcodes Anthropic and always spends real tokens when it runs. Judge
  dimensions that pin an Anthropic-only model (for example `claude-haiku-4-5`)
  abstain (`pass: null`) on an Ollama-only workspace rather than falling back
  to a paid call. See Scoring.
- **CI**: no `DATABASE_URL` exists, so every case falls back to the
  pre-existing literal-Anthropic-model contract, gated behind the `evals`
  environment's required reviewer (see below) so nothing runs unattended. CI
  also sets `EVALS_ALLOW_ANTHROPIC=1`, but `mcp.tools` stays skipped there
  regardless: CI has the key but no running app, so `WEAVE_MCP_TOKEN` stays
  unset.
- The knob that matters day to day is `EVALS_ALLOW_ANTHROPIC`. It gates only
  the `mcp.tools` driver. Every other suite's cost safety comes from whether
  `DATABASE_URL` exists and which provider a workspace connects: spending
  Anthropic tokens there is a Settings → Models choice, not an eval-harness
  one.
- Exit code is non-zero on any failing case. Skips and zero cases exit 0.
  Deliberately NOT part of `pnpm gate`.
- **In CI: a skippable, human-approved stage.** `.github/workflows/evals.yml`
  runs the smoke subset on PRs and every suite on main/dispatch, behind the
  `evals` environment: configure a required reviewer there and every run waits
  for a human before it sees the key. An unapproved run never blocks anything.

## The `insights.suggest` suite: advice with citations

The advisor never sees the corpus, only a bounded evidence pack built in code
(`src/lib/insights/evidence.ts`), so every case's `vars` are that pack. Each
evidence line starts with the ref a card must cite it by, which makes
`json_strings_in` on `cards.*.citations.*` the hallucination gate: a cited ref
the pack never held fails the run.

Two limits are deliberate and worth knowing before reading a red result.
`json_strings_in` matches inside ONE var, so a case whose right answer cites two
sources at once cannot use it. That case (`cross-source-grounding.json`) is the
only one here carrying a judge, and the judge grades grounding, not style. And
the app drops a card with an unknown ref before anyone sees it, so a failure
here is a prompt weakness, not a leak: the suite grades the prompt, the parser
holds the line.

The same warning as every other suite applies. No case here has met a live
model. Expect gold and threshold corrections on first contact, and read a first
run as a grader finding until proven otherwise.

## The `mcp.tools` suite: agent in the loop

Vitest and Playwright gate the MCP server's surface deterministically. These
cases check whether a real model uses the tools well: right tool, sane
arguments, stops at staging, refuses the harmful ask. A case swaps `vars` for
a `session`:

```jsonc
{
  "session": { "task": "Who owns the espresso machine?", "max_turns": 8 },
  "checks": {
    "tool_called": ["search"], // must appear in the transcript
    "tool_not_called": ["propose_mutations"], // hard gate, all runs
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

Unlike every other suite, this one is not provider-agnostic: it is always
Anthropic, always a real spend, by deliberate choice (the team ruled out a
full OpenAI-compatible tool-calling port). See "Cost story" above for the
three things it needs to run at all, and why the local default is a no-op.

## Tools outside `mcp.tools`: the fixture-backed loop

`mcp.tools` is not the only suite with a transcript any more. A prompt that
declares `tools:` in its frontmatter (`interview.probe`, both `nl2sparql`
prompts, `drift.detect`, `ingest.extract`, `insights.suggest`) reaches the
model through the AI SDK's tool loop in the app, so the
harness calls it the same way, through `lib/model.mjs completeWithTools`.
Grading it as a one-shot completion would measure a call production never makes.

Two things differ from the MCP driver, on purpose.

- **It is provider-agnostic**, exactly like `complete()`. A workspace with
  Ollama connected grades these against Ollama. The MCP driver's Anthropic
  hardcoding, and its three-variable opt-in, are a cost boundary that nothing
  here crosses: a local run must never quietly reach for a paid call.
- **Tool results come from `fixtures/graph.ttl` and `fixtures/wiki.json`**, not
  the live workspace, for the same reason the `sparql` check does.
  `lib/tools.mjs` answers `search`, `get_entity`, `get_wiki_page`,
  `neighborhood`, `glossary_lookup` and `list_axioms` out of the committed
  fixtures, so a case grades the same way on every machine and on every day. The tool names, descriptions and input schemas are the registry's,
  pinned by a parity test in `src/lib/prompts/evals-harness.test.ts`. The
  bodies are deliberately not: the app's `search` is hybrid retrieval over
  Postgres, this one is a substring scan. A prompt that declares a tool
  `lib/tools.mjs` does not implement throws, rather than grading a tool that
  cannot answer.

`MAX_STEPS` mirrors `src/lib/ai/complete.ts`. A loop that ends still asking for
tools fails `tool_budget`, which is the harness's reading of `StepBudgetError`.
