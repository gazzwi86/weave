# Prompt evals

Process scaffolding only — **zero cases by design**. Prompts are being hand-tuned
first; cases written against unrefined prompts would be thrown away. Commission
cases per prompt once its shape settles.

## How an eval is defined

One suite per prompt, named by the prompt's `eval` frontmatter field. A suite is a
directory under `cases/<suite>/` holding one `.json` file per case:

```jsonc
// cases/ingest.extract/menu-doc.json  (example shape — not a real case)
{
  "vars": {                       // rendered into the prompt via renderPrompt
    "document_text": "…",
    "ontology_summary": "…",
    "rejected_claims": "[]"
  },
  "checks": {
    "must_quote": ["Bellbird sources beans from"],   // substrings the output must contain
    "must_not": ["MenuItem"],                        // substrings it must not
    "json_path_equals": { "candidates.0.kind": "system" }  // parsed-output assertions
  }
}
```

Fixtures larger than a paragraph live beside the case as plain files and are
referenced with `"@file": "menu.md"` in place of a string.

## Running

- `pnpm evals` — every suite.
- `pnpm evals ingest.extract` — one suite.
- The harness discovers suites from `cases/*/`, loads the named prompt, renders
  each case's vars, calls the model named in the prompt's frontmatter (BYO key via
  `ANTHROPIC_API_KEY`), applies the checks, reports pass/fail per case and a
  summary. Exit code is non-zero on any failure.
- With zero cases it reports exactly that and exits 0 — a green empty run is
  honest; it is deliberately NOT part of `pnpm quality` (a gate with no cases is
  decoration).

## Scoring

Deterministic checks only (substring, JSON-path equality) until someone
commissions rubric scoring — do not add an LLM judge speculatively.
