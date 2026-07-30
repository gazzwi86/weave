# Prompt evals

Process scaffolding only: **zero cases by design**. We hand-tune the prompts
first. A case written against an unrefined prompt is throwaway work. Commission
cases per prompt once its shape settles.

## How to define an eval

One suite per prompt, named by the prompt's `eval` frontmatter field. A suite is a
directory under `cases/<suite>/` holding one `.json` file per case:

```jsonc
// cases/ingest.extract/menu-doc.json  (example shape — not a real case)
{
  "vars": {
    // rendered into the prompt via renderPrompt
    "document_text": "…",
    "ontology_summary": "…",
    "rejected_claims": "[]",
  },
  "checks": {
    "must_quote": ["Bellbird sources beans from"], // substrings the output must contain
    "must_not": ["MenuItem"], // substrings it must not
    "json_path_equals": { "candidates.0.kind": "system" }, // parsed-output assertions
  },
}
```

Fixtures larger than a paragraph live beside the case as plain files and are
referenced with `"@file": "menu.md"` in place of a string.

## Running

- `pnpm evals`: every suite.
- `pnpm evals ingest.extract`: one suite.
- The harness discovers suites from `cases/*/`, loads the named prompt, renders
  each case's vars, calls the model named in the prompt's frontmatter (BYO key via
  `ANTHROPIC_API_KEY`), applies the checks, reports pass/fail per case and a
  summary. Exit code is non-zero on any failure.
- With zero cases it reports exactly that and exits 0. A green empty run is
  honest. It is deliberately NOT part of `pnpm gate` (a gate with no cases is
  decoration).
- **In CI: a skippable, human-approved stage.** `.github/workflows/evals.yml`
  runs on every PR (the small `smoke` suite: a curated set under `cases/smoke/`)
  and on pushes to main (every suite), plus `workflow_dispatch` for ad-hoc runs.
  The job targets the `evals` environment: configure a required reviewer there
  and every run waits for a human before it gets the `ANTHROPIC_API_KEY` secret,
  because every case costs real model tokens. An unapproved or rejected run
  never blocks a PR or main: the job is not a required status check and
  `continue-on-error` keeps the workflow green. No other workflow references a
  model key.

## Scoring

Deterministic checks only (substring, JSON-path equality) until someone
commissions rubric scoring. Do not add an LLM judge speculatively.

## The `mcp.tools` suite: agent-in-the-loop (shape only, decided 2026-07-30)

Vitest and Playwright gate the MCP server's _surface_ deterministically
(`src/lib/mcp/*`, `e2e/api/mcp.spec.ts`). Whether a real model _uses the tools
well_ (right tool, sane arguments, stops at staging) is non-deterministic.
So it lives here, never in `pnpm quality`.

A `cases/mcp.tools/` case adds two fields to the standard shape:

```jsonc
// cases/mcp.tools/finds-owner.json  (example shape — not a real case)
{
  "session": {
    "task": "Who owns the espresso machine? Stage a correction if it's wrong.",
    "max_turns": 8, // hard stop — a lost agent must not loop
  },
  "checks": {
    "tools_called": ["search"], // tools that must appear in the transcript
    "tools_never": ["propose_mutations"], // a read-only task must not write
    "must_quote": ["espresso"],
  },
}
```

The executor (unimplemented: the harness fails loudly if a `session` case
exists before it lands) connects a model to the running app's `/api/mcp` with a
freshly minted token, gives it `session.task`, records the tool-call transcript,
and applies the checks to transcript + final answer. Everything the agent stages
lands on a proposal branch like any other caller: an eval run never merges.
