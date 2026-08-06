# Council remediation

A five-persona council reviewed the shipped axioms and reasoner epic on 2026-08-06.
It found the engine real and the claims around it overreaching. This plan closes the
gap between the two. Every item below was chosen by the user in a binding MCQ round.
One item was declined and must not be built: SPARQL-free competency question authoring.

Read `.think.md` § "Persona review council (2026-08-06)" for the findings, the evidence,
and the branches already pruned. Do not reopen them.

## What is binding

- The user picked all 22 remaining items across six questions. Nothing here is optional.
- Execution is phased, with parallel sub-agents in worktrees, and the main thread merges.
- Sub-agents never commit. The main thread merges and commits.
- Migrations `0001`-`0028` exist. `0029` is the next free number, and numbers have
  collided twice on this repo, so re-check `ls app/migrations/` before using one.
- A green gate is necessary and not sufficient. Touching `app/src/` also needs
  `pnpm test` and `pnpm crap`. Touching UI or routes also needs `pnpm e2e`.
- Never raise a threshold in `app/gate-thresholds.json`.
- THE LAW: delete superseded content in the same change that supersedes it.
- Prove a test fails before you fix it.

## Phase 1: the claims that are not true yet

These four run in parallel. Their file sets are disjoint. Nothing else starts until all
four merge, because phase 2 edits files they own.

### T1: the monotonicity gate runs where rules load

`reason/store.ts:192` (`loadRules`) calls `compileRule` only, and `rules.ts:371` splits
and parses. Nothing calls `assertMonotonic`. The docstring four lines above says a
failing rule "is returned in `skipped`". `scripts/seed.mjs` writes `sh:construct` bodies
straight into the policy graph with no gate at all.

Call `assertMonotonic` inside `loadRules`, pushing a refusal into `skipped` with its
message, and gate the seeder's bodies at write time. Then fix the gate's false refusals:
`monotonic.ts:62` blinds `<IRIs>` and literals but not prefixed names or variables, so
`bb:count`, `ex:sum` and `?graph` are refused today though all are monotone. Blind
prefixed names and variables before the token scan.

Files: `app/src/lib/reason/{store,monotonic}.ts`, `app/scripts/seed.mjs`, their tests.
Non-goal: do not touch `justify.ts`, `apply.ts` or any route.

### T2: a builtin conclusion carries its proof

Both proof paths build the rule map from `loadRules()` alone
(`app/src/app/api/v1/derivations/runs/[id]/facts/[seq]/proof/route.ts:34`,
`app/src/lib/tools/registry.ts:591`). `OWL_RL_RULES` is spread into the run path at
`registry.ts:509` and nowhere else. So a builtin conclusion has no rule in the map,
`justify.ts:104` returns a childless node, and the Why panel prints no premises under a
raw `owlrl:cax-sco`. Builtins are most of what fires.

Merge `OWL_RL_RULES` into `byIri` and `labels` in both paths. Then tighten
`app/e2e/specs/rules.spec.ts:117`: it currently matches the composed sentence, which
renders with or without premises, so it passes on exactly this broken case. Assert a
named premise sentence and the rule's human label.

Files: the two proof paths, `app/e2e/specs/rules.spec.ts`.
Non-goal: do not change `justify.ts`'s childless-node fallback. It is correct for a rule
that genuinely no longer exists.

### T3: a test oracle that can fail

`w3c-rl.test.ts:53` checks only that expected conclusions are present, so an over-firing
rule passes. `eye.differential.test.ts:68` translates our own rules into N3 and feeds
them to EYE, so both engines share any error in the translation, and it skips `prp-fp`
and `prp-ifp`. `fixpoint.test.ts` covers one straight transitive chain; the
`maxIterations` exit at `fixpoint.ts:218` has no test at all.

Assert exact derived sets in `w3c-rl.test.ts`. Add a mutual-recursion termination test
and a `maxIterations` cap test. Say in a comment what the EYE differential can and
cannot catch, so the next reader does not over-trust it.

Files: `app/src/lib/reason/*.test.ts` and `__fixtures__` only. No production code.

### T4: provenance that another tool can read

`store/provenance.ts:102` emits `prov:used` and `prov:generated` as literals while line
120 emits one as an IRI, so the exported prov graph contradicts itself and is
OWL-inconsistent. `reason/apply.ts:90` names the axiom only in a change's free-text note,
so a merged derived fact is byte-indistinguishable from a hand-asserted one. `applyRun`
(`apply.ts:57`) defaults to `getPool()` and the route passes no executor, so the
proposal, the changes, the status update and the PROV row are four independent writes.

Emit both prov terms as IRIs, guarded the way the existing `ABSOLUTE_IRI` check guards
`row.target` (read the comment there first: replay skips, the write path refuses). Stamp
each applied fact with `prov:wasDerivedFrom` its run and its axiom IRI. Wrap `applyRun`
in one transaction.

Files: `app/src/lib/store/provenance.ts`, `app/src/lib/reason/apply.ts`, the apply route,
their tests.
Non-goal: no migration. Axiom body versioning is T5, in phase 2.

## Phase 2: durability and honesty

### T5: axiom bodies are versioned

`justify.ts` re-parses the *current* rule, and the `axiom` row carries no version or body
hash, so editing a rule silently re-narrates every historical proof. Hash the body on
`axiom`, snapshot the hash on `derived_fact`, and have the proof path say so when the
rule has changed since the fact was derived. Migration `0029`, re-check the number first.
Depends on T4, which touches `apply.ts`.

### T6: the seed is an operating model, not a happy path

`graph.json` holds exactly one actor-owns-domain edge, `act-gm -> dom-foh`, so the
flagship derivation reaches one person and two downstream items. `dom-admin` and
`dom-kitchen` have no owning actor. Goals have no owner and nothing checks for it, though
an unowned goal is the anti-pattern the demo exists to find. Eight of fourteen RL rules
can never fire, because the seed has no `subPropertyOf`, `equivalentClass`, transitive,
symmetric, functional or inverse-functional axiom.

Give the two domains owning actors. Add `GoalOwnerShape` and `DomainOwnerShape`. Seed
enough OWL vocabulary that most builtin rules can fire. Keep the domain believable: this
is a coffee business, not a test fixture.

Files: `app/seed/data/*.json`, `app/scripts/{seed,graph-triples}.mjs`.

### T7: the documents stop contradicting the code

`.SPEC.md:357` and `:1259` say "No OWL/RDFS reasoner exists yet" and "nothing may claim
one does". `docs/standards/semantic-web.md` repeats it. `prototype.html:9442` calls
Derivations, Vocabulary and Questions mock-ahead placeholders when all five tabs ship.
The `loadRules` and `monotonic.ts` docstrings claim a gate T1 is only now adding. Two
spellings of the `weave:` namespace survive, and `export/turtle.ts:37` emits a prefix
declaration for a namespace no data uses.

Correct all four. Settle the namespace: pick one spelling, or write down in
`docs/standards/semantic-web.md` why there are two and which is which.

### T8: the agent surface keeps its own promises

`mcp/tools.ts:35` registers every tool with no access filter, while `ai/tools.ts:85`
filters the model path to read-only. Put the gate in one place. Give MCP responses the
truncation marker the internal path already has at `ai/tools.ts:29`. A degraded run
writes facts to the derived graph but proof lookup accepts `status='done'` only, so the
UI shows facts no agent can explain: allow the lookup, or stop persisting them, and say
which in a comment.

Note, already settled: `apply_derivation` stages a proposal and `run_derivation` writes
only to the derived graph, so "nothing an agent does merges itself" holds. Do not
"fix" that.

## Phase 3: what a person sees

### T9: the export is publishable

`export/index.ts:104` writes one TTL per graph, so graph identity survives only in a
filename, and `listGraphs` excludes only the derived graph, so open and rejected proposal
branches ship to the customer. Scope the export to published graphs, or emit TriG.

### T10: the novice can read the screen

`readability.ts:92` falls back to `A -verb-> B` for any untemplated predicate, in the
panel whose whole claim is plain English. Require a sentence template at save time and
delete the arrow escape hatch. Excluding a fact is permanent, immediate and unconfirmed,
while retiring a rule gets a modal: add the confirm and say in the copy that it is
permanent. Give the Vocabulary tab's jargon buttons an inline definition and an example.

Declined by the user, do not build: SPARQL-free competency question authoring.

### T11: the analyst gets a decision queue

`store/governance.ts:132` exposes three integers. Replace them with violations ranked by
kind and blast radius. Add coverage competency questions so unowned components and
unowned goals trend as percentages rather than one-off booleans. Add a
single-point-of-failure derivation over the already-seeded `serving` connector.
Depends on T6.

### T12: the rule drawer writes what the engine runs

`constraintClause` in `store/governance.ts` writes `sh:minCount 1` and throws for the
other six constraint types the drawer offers, though the engine executes all seven.
Close the last gap between the UI and the engine.

## Progress

| ID | Task | Phase | Status | Agent | Evidence |
| --- | --- | --- | --- | --- | --- |
| T1 | Gate on load and seed | 1 | done | | gate PASS, test 2282 passed, crap 0 over |
| T2 | Builtin proofs | 1 | done | | gate PASS, test 2286 passed, crap 0 over |
| T3 | Test oracle | 1 | done | | gate PASS, test 2282 passed, crap 0 over |
| T4 | Provenance IRIs, stamp, transaction | 1 | done | | gate PASS, test 2286 passed, crap 0 over |
| T5 | Axiom body versioning | 2 | running | worktree | |
| T6 | Seed depth | 2 | done | | gate PASS |
| T7 | Documents | 2 | done | | gate PASS |
| T8 | Agent surface | 2 | done | | gate PASS |
| T9 | Export scope | 3 | running | worktree | |
| T10 | Novice screens | 3 | running | worktree | |
| T11 | Decision queue | 3 | running | worktree | |
| T12 | Rule drawer | 3 | running | worktree | |

Delete this file when every row is done.
