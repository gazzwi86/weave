# Prompt assets

One central folder; `<surface>.<task>.md`, flat, glanceable. Editing a file changes
what the app does — next request in development, next boot in production. Loader:
`src/lib/prompts/` (`loadPrompt` / `renderPrompt`; unknown or missing variables fail
loudly). Lives inside `app/` (not the repo root) because the Docker build context is
`./app` — files outside it never reach the image.

| Asset                                      | Does                                                                         |
| ------------------------------------------ | ---------------------------------------------------------------------------- |
| `ingest.extract.md`                        | document → candidate facts + source spans                                    |
| `ingest.classify.md`                       | which kind/connector a candidate belongs to                                  |
| `language.align.md`                        | surface vocabulary → glossary terms; unknown/conflicting → glossary proposal |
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
| `annotation.anchor.md`                     | ambiguous re-anchor adjudication after fuzzy match fails                     |

`evals/` holds the harness (`pnpm evals`) — process scaffolded, zero cases by
design: cases are commissioned once the prompts are hand-tuned.
