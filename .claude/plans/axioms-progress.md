# Axioms epic: progress ledger

The loop reads and writes this file. It is the only durable state across context
windows. If this file and reality disagree, reality wins: re-derive status from
git and the gate, then correct this file.

Plan: `.claude/plans/axioms-and-reasoner.md`. Part I is the architecture, Part II
(section 19) is one execution guide per phase.

## Status vocabulary

| Status | Meaning |
| ------ | ------- |
| `todo` | not started, dependencies may or may not be met |
| `ready` | dependencies met, nothing has claimed it |
| `running` | an agent holds it. `Agent` names it and `Claimed` carries the time |
| `review` | agent finished, work is merged, awaiting gate evidence in `Evidence` |
| `done` | merged, gate green, evidence recorded |
| `blocked` | cannot proceed. `Notes` says what would unblock it |
| `human` | needs a person. The loop must STOP, not guess |

## Human gates, the loop must never pass these alone

All three are settled as of 2026-08-04. Nothing is waiting on a person.

| Gate | Ruling | Effect |
| ---- | ------ | ------ |
| G1 | **Two engines.** oxigraph in production, `eyereasoner` dev-only | Decision 5 overturned: we build Core SHACL over oxigraph. No `shacl-engine`, no comunica, no new runtime dependency |
| G2 | **Cleared**, after one refinement round | Six rulings bind later phases; see the log entry and commit `80030f5` |
| G3 | **Closed, not cleared** | G1 removed the dependency, so there is nothing to audit. The measurement stays in `.claude/plans/axioms-dependency-audit.md` as the evidence behind G1 |

## Pre-assigned migration numbers, do not renumber without re-checking

`0022_ai_cost.sql` already exists. Re-run `ls app/migrations/` before starting P1.

| Number | Owner | Contents |
| ------ | ----- | -------- |
| ~~`0023`~~ → `0024_axioms.sql` | P1, LANDED | `axiom`, `axiom_exception`, `derivation_run`, `derived_fact`, `competency_question`, `gov_statement.axiom_iri`. **No `r2rml_mapping`**, the harvest is cut |
| ~~`0024`~~ → `0025_drop_shacl_shape.sql` | P1, LANDED | drop `gov_statement.shape_id`, drop `shacl_shape` |

**They collided again.** While T1 was in flight, `0023_run_failure_reason.sql`
landed on main from another session. Both Phase 1 migrations were renumbered up
one before merging. That is twice now. Nothing later than `0025` is assigned.

## Tasks

Phase-level until Part II lands, then expand each phase into its numbered tasks
from its section 19 guide and track those instead.

| ID | Phase | Task | Depends on | Status | Agent | Evidence |
| -- | ----- | ---- | ---------- | ------ | ----- | -------- |
| T0 | 0 | `prototype.html`: Axioms screen (4 tabs), Agent permissions matrix, Why panel, dashed derived rendering, monotonicity verdict, relabel Constitution rules to Policy sources | n/a | `done` | main thread, 2026-08-04 | `pnpm gate: PASS`. All nine §19.1 acceptance criteria checked headlessly in jsdom, all pass. Commits `2d85bf1`, `72ffcb4` |
| G2 | 0 | HUMAN: use the prototype, refine until right | T0 | `done` | human, 2026-08-04 | Reviewed in use, refined in `80030f5`, signed off |
| G1 | 1 | HUMAN: rule on the query engine question | n/a | `done` | human, 2026-08-04 | Two engines: oxigraph in production, EYE dev-only. Plan rewritten in the same change |
| T1 | 1 | Seven constraint components over oxigraph, shapes to policy graphs, 0024 + 0025, backfill, `shapes.ts` deleted | G1, G2 | `done` | sonnet agent in worktree, harvested by main thread 2026-08-04 | `pnpm gate: PASS`, 1511 tests. `pnpm test`: 1913 passed. Coverage 87.28/82.76/85.25/89. `pnpm crap`: worst 30.0, **0 over threshold**, nothing excluded. `pnpm e2e`: app 38/38 serially; contracts 28/28, cmp-deputy guard included. `pnpm e2e:visual`: 4/4, `entities.png` unchanged. Commits `9e0a675`, `203404e` |
| T2 | 2 | Reasoner, headless. `lib/reason/**`, monotonicity gate, OWL RL table, EYE differential, W3C cases | T1 | `done` | sonnet agent, harvested 2026-08-04 | Merged tree: `pnpm gate: PASS`, 1667 tests. `pnpm test`: 2062 passed. `pnpm crap`: worst 30.0, 0 over, after lifting three pure functions out of `executeRun`. `pnpm e2e`: 70 passed. Migration `0026`. Commits `bc9820a`, `55c3d9d`, `b506088` |
| T2B | 2b | Operation policy properties, Agent permissions matrix **in Settings**, `operation_policy` and `glossary_lookup` tools | T1 | `done` | sonnet agent, harvested 2026-08-04 | Merged tree: `pnpm gate: PASS`, 1566 tests. `pnpm test`: 1972 passed. `pnpm crap`: worst 30.0, 0 over. `pnpm e2e`: 71 passed. `pnpm e2e:visual`: 4/4. Commits `c95f5d0`, `7332059` |
| T3A | 3a | Nav and prototype sync, alone. `/rules`, `/governance` deleted, redirects, palette | T1 | `done` | sonnet agent, harvested 2026-08-04 | Same merged-tree run as T2B. Visual baselines for glossary and entities regenerated on purpose: the diff is only the sidebar. Commits `f38b213`, `9c0b974` |
| T3B.1 | 3b | Checks panel: axiom-keyed rows, applicability badge, document grouping | T3A, T2 | `done` | sonnet agent, harvested 2026-08-04 | Merged tree: `pnpm gate: PASS`, 1690 tests. `pnpm test`: exit 0. `pnpm crap`: worst 30.0, 0 over. Agent ran e2e in its own isolated stack, 78 passed, and tore it down. Commits `c4e038d`, `e67c016` |
| T3B.2 | 3b | Derivations panel: review by rule, exclusions, apply as one proposal | T3B.1 | `done` | sonnet agent, harvested 2026-08-04 | Merged tree: `pnpm gate: PASS`, 1704 tests. `pnpm test`: exit 0. `pnpm crap`: worst 30.0, 0 over. `pnpm e2e` app project: 44 passed. Commits `b73e16c`, `6d3acfa` |
| T3B.3 | 3b | Vocabulary panel: sentences, CRUD, live enforceability verdict | T3B.1 | `done` | sonnet agent, harvested 2026-08-04 | Merged tree: `pnpm gate: PASS`, 1725 tests. `pnpm test`: exit 0, branches 81.46% against an 81% floor. `pnpm crap`: worst 30.0, 0 over. Commits `26050d3`, `2733242` |
| T3B.4 | 3b | Questions panel: score, gap to fix link, inert state, CRUD | T3B.1 | `done` | sonnet agent, harvested 2026-08-04 | Merged tree: `pnpm gate: PASS`, 1754 tests. `pnpm test`: 2162 passed, branches 81.21%. `pnpm crap`: worst 30.0, 0 over. `pnpm e2e`: 74 passed. `pnpm e2e:visual`: 4/4. Migration `0027`. Commits `ddcfec2`, `6b2df99` |
| T4.1 | 4 | Tasks 1-5: exclusions, apply as one proposal, proof API, readability, merge clears the derived graph | T2, T3B | `done` | sonnet agent, harvested 2026-08-05 | Merged tree: `pnpm gate: PASS`, 1786 tests. `pnpm crap`: 0 over. All four binding warnings verified by hand: `ChangeTagSchema` untouched, no visited set, exclusions keyed by conclusion, premises format pinned with a tripwire test |
| T4.2 | 4 | Task 6: the Why drawer, the live review loop, dashed derived rendering on Explore | T4.1 | `done` | sonnet agent, harvested 2026-08-05 | Merged tree: `pnpm gate: PASS`, 1832 tests. `pnpm test`: branches 81.08%. `pnpm crap`: 0 over. Agent ran e2e serially in its own stack, 78/78. No cycle check, no free prose in the proof tree, both verified by hand |
| T4.3 | 4 | Tasks 7-8: `explain_fact`, `apply_derivation`, `impact_of`, and the end-to-end loop test | T4.1 | `running` | sonnet agent, claimed 2026-08-05 | |
| T5A | 5 | `axiom.propose`, `ontologySlice` with datatype properties, evals | T3B | `done` | sonnet agent, harvested 2026-08-05 | Merged tree: `pnpm gate: PASS`, 1816 tests. Candidates compile through the REAL SHACL parser and monotonicity gate, verified by import. No keyed eval run, declared not skipped |
| T5B | 5 | Code binding: three `artefact` properties plus `bind_code` | T3B | `done` | sonnet agent, harvested 2026-08-05 | Merged tree: `pnpm gate: PASS`, 1765 tests. `pnpm test`: 2167 passed, branches 81.24%, the first RISE today. `pnpm crap`: worst 30.0, 0 over. No routes or UI, so no e2e required. Commits `9e471e9`, `7dd938b` |
| T6 | 6 | Bidirectional interviews | T5A | `done` | sonnet agent, harvested 2026-08-05 | Merged tree: `pnpm gate: PASS`, 1829 tests. `pnpm crap`: 0 over after lifting the drafting guards from 30.0 to 10.0. Drafting runs INSIDE `checkpointIfDue` before `distillClaims`, verified by reading the call site |
| T6B | 6b | `compile_policy` to Cedar, one axiom shape only | T3B | `done` | sonnet agent, harvested 2026-08-05 | Merged tree: `pnpm gate: PASS`, 1802 tests. `pnpm test`: branches 81.12%. `pnpm crap`: 0 over. Commits `ba30447`, `ed443dd` |
| T8 | 8 | Turtle and OWL import, doc sweep, `.SPEC.md` section 6 rewrite | T1 | `done` | sonnet agent, harvested 2026-08-04 | `pnpm gate: PASS`, 1537 tests. `pnpm crap`: worst 30.0, 0 over threshold, on FRESH coverage. `pnpm e2e` api suite serially: 30 passed, only the 4 environment-dependent `ai-degraded` tests failing. Commits `fa6c040`, `5460d6f` |

## Cut from this epic

- **Phase 7, R2RML warehouse harvest.** Ruled 2026-08-03. Design stays binding,
  scheduling moved. Blocked on a product decision and on a credential layer that
  does not exist. Its own epic later.

## Part II: complete

All eleven execution guides are merged into `axioms-and-reasoner.md` as section
19, and the `_part2-*.md` fragments are deleted. The plan is ready to action.

| Section | Phase | Ledger task |
| ------- | ----- | ----------- |
| 19.1 | 0, prototype | T0 |
| 19.2 | 1, SHACL swap | T1 |
| 19.3 | 2, reasoner | T2 |
| 19.4 | 2b, operation policy | T2B |
| 19.5 | 3a, nav | T3A |
| 19.6 | 3b, four tab panels | T3B |
| 19.7 | 4, review loop | T4 |
| 19.8 | 5, AI drafting and code binding | T5 |
| 19.9 | 6, bidirectional interviews | T6 |
| 19.10 | 6b, Cedar compile | T6B |
| 19.11 | 8, import and doc sweep | T8 |

## Log

Newest first. One line per state change. Keep it short.

- 2026-08-05: **the Why panel exists.** All four things the spec promised are now
  built: OWL reasoning, real SHACL validation, MCP tools an agent can ask what
  constrains an action, and a person able to see why a fact nobody typed is true.
  Two harvest lessons worth keeping.
  1. **A worktree merge can hide the work.** T6's agent had merged `main` into its
     worktree without committing, so `git status` showed the dependency staged and
     its own edits unstaged. Committing without `git add -A` produced a merge that
     carried the dependency and none of the phase. The gate passed at exactly the
     pre-merge test count, which is the tell. Check a merge landed by grepping for
     a symbol it should have added, never by the gate going green.
  2. **CRAP sitting exactly on the threshold is a merge away from breaching it.**
     `draftAxiomsIfDue` scored 30.0, passing, with two merges pending. Three
     DB-free guard tests took it to 10.0.
- 2026-08-05: T4 came back with tasks 1 to 5 done and 6 to 8 untouched, stopping
  on effort budget and saying so plainly rather than half-building the UI. That is
  the right call and the split is cheap: task 6 is the Why drawer, tasks 7 and 8
  are the MCP tools and the loop test, and they share no files. Both relaunched.
  The agent also found two errors in its own guide worth carrying: §19.7 task 7
  names `lib/mcp/tools.ts` as the tool registry, which is stale (it is
  `lib/tools/registry.ts` now), and `recordActivity`'s target must be an absolute
  IRI, which is the same trap that took the projection down yesterday.
- 2026-08-05: T5B done in 28 minutes, the fastest task of the epic, and the first
  to RAISE branch coverage rather than spend it. It also found a genuine conflict
  between its instructions and its guide: the guide bundles an `mcp.tools.md`
  edit into the same task, while its worktree boundary forbade touching
  `app/prompts/`. It obeyed the boundary and said so instead of guessing, which
  is exactly right; the integrator added the one missing bullet at merge.
- 2026-08-04: four agents now run in parallel, and three of them were supposed to
  wait on T4. Re-reading the guides showed the dependency was weaker than the
  ledger claimed. T6B compiles an existing axiom to Cedar and needs nothing from
  the review loop. T5 splits cleanly in two: `axiom.propose` drafting, and code
  binding, which is three graph properties plus a read tool and has the same
  shape as the merged Phase 2b work. Only T6 is genuinely blocked, because its
  probe turn needs the drafting prompt. Four running, two slots spare, and the
  ceiling of six is a limit rather than a target.
  Before launching, the hardcoded MCP tool count in the HTTP surface test was
  replaced with an assertion derived from `GRAPH_TOOLS`. Three phases had already
  collided on that one line, and three more were about to.
- 2026-08-04: **Phase 3b is complete: every Rules tab is a real panel.** Two
  operational findings from harvesting the last one.
  1. **The projection stalls after e2e runs and only a restart clears it.** Every
     time `pnpm e2e` finishes, `lag` sits at 19 and never drains; the rows are
     ordinary branch and prov writes from the MCP smoke test, nothing malformed.
     `docker compose restart app` fixes it instantly. Run `pnpm e2e:visual`
     BEFORE `pnpm e2e`, or restart between them, or the two data-heaviest pages
     render empty and the visual suite blames your diff. This is a product bug
     worth its own ticket: a projection worker that stops and does not resume is
     invisible until a page reads empty.
  2. **Branch coverage is now 81.21% against an 81% floor**, about 13 branches of
     headroom, down from 81.46% before this panel. It has fallen with every merge
     today. T4 must add tests for its own branches; the fix is never a threshold.
- 2026-08-04: **Branch coverage is down to 81.46% against an 81% floor.** Every
  panel adds branches and the margin has been shrinking all day. Whoever merges
  the Questions panel must check it, and the fix is a test, never a threshold.
- 2026-08-04: Checks landed, and the three panels fanned out. The Checks agent is
  the first this epic to do everything right unprompted: isolated e2e stack on
  its own port, red-to-green evidence by breaking its own guard and watching the
  test fail, and it tore its stack down afterwards. The prompt now carries all
  five traps this epic has hit, which is why.
- 2026-08-04: T2 harvested. Three defects the agent's own green did not catch.
  The NUL byte again, in two key-joining functions, which is the third time this
  epic; `branch.ts` already spelled the same separator as an escape and they now
  match it. A real CRAP breach at 90 on `executeRun`, which was NOT stale
  coverage: unit tests run with `DATABASE_URL` unset by design, so DB-only code
  is uncovered by construction, and three pure functions came out of it instead.
  And an MCP tool-count conflict where both branches were wrong: 9 before this
  epic, plus 2 from Phase 2b, plus 4 from Phase 2, is 15.
  RESOLVED, and it was never the code. `pnpm e2e:visual` was failing on glossary
  and entities while both passed at localhost. The database log had the answer:
  a storm of `FATAL: password authentication failed for user "weave_app"`, a role
  that does not exist in this database. Two scratch Postgres containers left
  behind by the finished T1 and T2 agents were still running and hammering the
  dev database, which destabilised pg-boss and starved page renders. Removing
  them stopped the auth storm, and the suites went green immediately: visual 4/4,
  e2e 74 passed.
  **Tidy up an agent's containers when you harvest it, not eventually.** A
  finished agent's leftovers are not inert; these ones were breaking a suite two
  phases later and looked exactly like a code regression.
  The remaining four `ai-degraded` e2e failures are the suite working as
  designed. Its own header says so: "If a key ever IS connected in the e2e
  environment, the assertions below fail, which is correct." This workspace has
  providers configured; CI seeds a fresh stack with none.
- 2026-08-04: T3A and T2B harvested and merged. `/rules` exists with five tabs,
  `/governance` is gone and redirects, the Model group is Explore, Types,
  Entities, Rules, Ask, Glossary, and the permissions matrix is in Settings.
  Three things worth carrying:
  1. **My own provenance guard caused an outage.** Yesterday's fix threw on a bad
     activity target in `provTriples`, which also replays history: one row written
     before the guard existed took the projection down on every bootstrap, and
     glossary and entities rendered empty. The visual suite caught it, nothing
     else did. Split now: `provTriples` skips what it cannot express because it
     cannot unwrite the past, `activityRow` refuses it at the write path.
  2. **Visual baselines for glossary and entities were regenerated deliberately.**
     The diff is entirely the new sidebar. I looked at the diff image first; page
     content is unchanged.
  3. **Two e2e specs and 106 storybook tests failed only under load.** All pass in
     isolation, and the storybook failure was a dead vite server mid-run. A shared
     dev stack plus four agents building images is not an environment a suite can
     be judged in. Judge serially, or in an isolated stack like T3A used.
  T2B also found a real trap: `docker compose -f docker-compose.e2e.yml` resolves
  `context: ./app` relative to `--project-directory`, not the current directory,
  so building from a worktree silently tests the main checkout. It got a false
  pass that way before catching it.
- 2026-08-04: T8 harvested. Two traps worth carrying forward, and one real bug.
  1. **`pnpm crap` reads `coverage/coverage-final.json` and does not regenerate
     it.** A CRAP number is only as fresh as the `pnpm test` before it. Two agents
     disagreed about `toDbTerm` purely because of this: 42.0 against stale
     coverage, 30.0 against fresh. Always run `pnpm test` immediately before
     `pnpm crap`. `toDbTerm` did genuinely lack DB-free coverage, so it is
     exported and tested now.
  2. **Rebuilding the container to verify Phase 8 found a workspace-killing bug
     that no test could see.** An insights run passed its bare uuid as a
     `prov:used` activity target, `provTriples` wrote it as an IRI, and the next
     projection bootstrap died on "No scheme found in an absolute IRI". Every
     graph then read as empty behind a healthy database. It came from another
     session's commit `32b3f5c`, not from this epic. Guarded at the write path all
     callers route through, and the caller now mints a real IRI.
  Follow-up worth considering, not done here because it is outside this epic: a
  projection bootstrap that dies whole on one bad term leaves no way back. Log and
  skip would be kinder to an operator than a workspace that reads as empty.
- 2026-08-04: four agents launched in worktrees, T2, T2B, T3A and T8. Four, not
  six: §13 says these are the disjoint ones, and an idle slot costs less than a
  collision. T3B waits on T3A and T2 by dependency. Each agent was told which
  files the others hold, and told about the two traps this epic has already hit,
  the NUL byte and the container the gate never builds.
- 2026-08-04: guides 19.4, 19.5 and 19.6 rewritten to match the G2 rulings before
  their phases launch. 19.5 was the worst of the three: it landed `/axioms` and
  `/agent-permissions` and relabelled `/governance`, and all three of those are
  now wrong. It now lands `/rules` with five tabs, deletes `/governance` into
  Import and Rules, and flips the prototype comments. 19.4 moves the permissions
  matrix into Settings and drops its route, which also removes its only file
  overlap with 3a. 19.6 gains the editable Vocabulary and Questions panels, the
  live enforceability verdict, inert saves and the gap-to-fix link.
- 2026-08-04: T1 harvested and merged. Four things the agent's own green missed,
  all found by re-running everything on the merged tree, which is why the rule
  exists:
  1. **The migration numbers collided a second time.** `0023_run_failure_reason.sql`
     landed on main from another session while T1 ran. Renumbered to `0024` and
     `0025` before merge, with every in-code reference updated.
  2. **A raw NUL byte in `constraints.ts`** made git treat the file as binary and
     blocked the commit outright. It came from an empty-`sh:in` sentinel literal.
     Replaced with a refusal: `sh:in ()` admits nothing, so it is refused where it
     is authored, like the range pair. Red-to-green test added.
  3. **The seeder image did not ship `src/lib/shacl/`,** so `seed.mjs` died with
     ERR_MODULE_NOT_FOUND in the container. A fresh install was broken and no unit
     test could see it. Dockerfile now copies `render.ts`, `constraints.ts` and
     `skolem.ts` into the seeder target.
  4. **`pnpm crap` was reported with a test file excluded**, which is what produced
     its two over-threshold functions. Run whole, the merged tree scores 0 over
     threshold.
  Verified by hand on a rebuilt container: the `0025` guard correctly refuses a
  seeded-but-unbackfilled database, the backfill is idempotent (second run wrote
  zero quads), and migrate then seed then app comes up clean.
  The golden-fixture diff claim could NOT be re-verified: the agent never committed
  the task-1 fixture, so the intermediate state is gone. Behaviour identity rests
  instead on two independent checks that do hold: `contracts.spec.ts` still asserts
  `cmp-deputy` at `{violations: 1, warnings: 0}` and passes against the new engine,
  and `entities.png` is unchanged.
  Four `ai-degraded` e2e tests fail locally and are environment-dependent: they
  assert no-key behaviour and this workspace has providers configured. They failed
  identically before Phase 1.
- 2026-08-04: G1 answered. **Two engines: oxigraph in production, `eyereasoner`
  dev-only.** Core SHACL is ours to build, about 200 lines widening
  `validate.ts` from two constraint components to seven. Binding decision 5 is
  overturned, §8.1, §8.2, §8.5 and the whole Phase 1 guide are rewritten, and G3
  is closed rather than cleared because there is no longer a dependency to
  audit. What we give up is `sh:sparql` constraints and SPARQL targets.
- 2026-08-04: G2 cleared. One more ruling from the sign-off: the enforceability
  check on a vocabulary sentence must resolve against types, properties AND
  entity IRIs, not the flat name list the prototype mocks. `owl:sameAs` and a
  class assertion both name an individual. Recorded as §8.6.
- 2026-08-04: G2 review round 1. The human used the prototype and ruled on nine
  points; the refinement is commit `80030f5` and the gate is green. Binding
  decisions, all of which change later phases:
  1. **Policy sources is deleted.** Documents become a tab on Import; statements
     become the FIRST tab on the Rules screen. Phase 3a and 3b must build five
     tabs, not four, and Phase 1 no longer has a governance screen to keep
     behaviour-identical: it has the Statements tab instead.
  2. **Axioms is renamed Rules in the UI only.** Route `/rules` with a redirect
     from `/axioms`; the table, `axiom.propose` and `AxiomsTemplate` keep the
     axiom noun. Every guide that says "the Axioms screen" means Rules.
  3. **Agent permissions moves to Settings → Models & AI.** Phase 2b builds a
     section of the settings template, not a Constitution route.
  4. **An agent asks by staging.** A human-only operation policy means the agent
     does the work and stages an ordinary proposal carrying an agent chip, plus a
     notification. There is NO separate approvals queue. Phase 2b and Phase 4
     both depend on this.
  5. **Hand-written vocabulary and questions need a live enforceability verdict**,
     on the same wiring as the monotonicity gate: every term named must exist.
     What cannot be enforced saves inert rather than being blocked, and starts
     working when the missing term appears. Phase 3b owns the UI, Phase 2 owns
     the check.
  6. **A failing competency question names its gap and links to the fix.** No
     answer box: you close the gap and the question goes green by itself.
  Also fixed: derivation cards were missing the house button recipe (inline
  padding, radius, type size), which every `.btn-grad` in the prototype needs.
- 2026-08-04: G3 evidence measured early, outside the repo, because G1 cannot be
  answered without it. 396 new runtime packages, 79 MB, no high or critical
  advisories, all permissive licences. Written up in
  `.claude/plans/axioms-dependency-audit.md`. Nothing installed into `app/`.
- 2026-08-04: T0 done. Phase 0 built all nine tasks of §19.1 in `prototype.html`
  and nothing else. `pnpm gate` is green and every acceptance criterion was
  checked headlessly in jsdom. The loop now STOPS: G1 and G2 both need a person,
  and G2 needs the prototype opened in a browser, which the loop cannot do here
  (the Chrome extension is not connected).
- 2026-08-04: the gate failed at `audit` on two new upstream advisories that
  reach production, unrelated to this epic: undici (via better-auth) and
  fast-uri (via the MCP SDK's ajv). Both had patched releases, so `pnpm`
  overrides fixed it rather than an allowlist entry. Commit `576c9c1`.
- 2026-08-04: `axioms-and-reasoner.md` held seven raw NUL bytes, written as
  literal `\0` inside code comments about `tripleKey`. Git and `grep` both read
  the file as binary because of them, so heading searches silently returned
  nothing. Replaced with the escape text.
- 2026-08-03: Part II complete, all eleven guides merged, fragments deleted. The
  plan is ready to action. T0 is the only `ready` task.
- 2026-08-03: four Part I defects found by the guide writers and fixed:
  `impact_of.owners` is `string[]` not IRIs (ownership is a property value, not
  an edge); two wrong `§19.5` cross references; `justify.ts` tests belong to
  Phase 2, not Phase 4; and dashed rendering on Explore was unowned between
  Phase 3b and Phase 4, now assigned to Phase 4.
- 2026-08-03: `_part2-b.md` corrected. It had assumed Phase 0 never happens and
  made Phase 3a ADD the prototype sections. Phase 0 runs first, so 3a FLIPS
  `mock-ahead` comments to `impl-sync` instead.
- 2026-08-03: Phase 0 guide found that `prototype.html` already has a dashed
  inferred-edge overlay (`.edge.inferred`, `drawInferred()`). T0 extends it
  rather than building one.
- 2026-08-03: three sub-agents stalled mid-stream on large single writes. Split
  the work smaller and told the retry to write incrementally.
- 2026-08-03: ledger created. T0 is the only `ready` task. G1 and G2 block P1.
