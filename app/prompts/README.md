# Prompt assets

One central folder: `<surface>.<task>.md`, flat, glanceable. Editing a file changes
what the app does (next request in development, next boot in production). Loader:
`src/lib/prompts/` (`loadPrompt` / `renderPrompt`). Unknown or missing variables fail
loudly. Lives inside `app/` (not the repo root) because the Docker build context is
`./app`. Files outside it never reach the image.

Frontmatter carries two model fields, and they are not the same thing:

- `tier: high | fast | none` is what the APP asks for. `src/lib/ai/complete.ts`
  resolves it to whatever Settings → Models selected for that tier, then calls the
  connected provider that catalogues that model. An unknown tier throws at load.
  `none` marks a prompt no surface sends to a model (`mcp.tools`).
- `eval_model:` is the model `pnpm evals` pins its runs to. Evals grade the prompt,
  so they need one fixed model whatever a given workspace has selected. The app
  never reads this field.

| Asset                                      | Does                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `ingest.extract.md`                        | document → candidate facts + source spans                                    |
| `language.align.md`                        | surface vocabulary → glossary terms, unknown/conflicting → glossary proposal |
| `interview.technique.laddering.md`         | technique Skill: why-chains upward (tuned)                                   |
| `interview.technique.teach-back.md`        | technique Skill: explain-back and correct (tuned)                            |
| `interview.technique.critical-incident.md` | technique Skill: exceptions from incidents (experimental)                    |
| `interview.technique.card-sort.md`         | technique Skill: contrast elicitation (experimental)                         |
| `interview.technique.walkthrough.md`       | technique Skill: MCQ walk of the seeded graph (experimental)                 |
| `interview.probe.md`                       | the free-probing turn inside a technique                                     |
| `interview.claim.md`                       | utterance → candidate claim + confidence                                     |
| `nl2sparql.generate.md`                    | question → SPARQL over the read-only path                                    |
| `nl2sparql.repair.md`                      | failed query + error → corrected query (one attempt)                         |
| `mcp.tools.md`                             | tool descriptions the caller model reads                                     |
| `drift.detect.md`                          | model rot: stale, orphaned, contradicted                                     |
| `insights.suggest.md`                      | corpus evidence pack → advisory cards with citations                         |
| `governance.shape.md`                      | plain-language rule → draft SHACL shape for the rule drawer                  |

`evals/` holds the harness (`pnpm evals`) and one case suite per prompt, named by
the prompt's `eval` field. A suite covers more than one prompt where a case sets
`"prompt"` itself: the `ask` suite drives both `nl2sparql.generate` and its repair,
and `interview.probe` drives all five technique prompts. Scoring policy and the case shape live in
`evals/README.md`. No case has met a live model yet, so the first keyed run is a
calibration run.
