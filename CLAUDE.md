# Repo-wide agent rules (spec: .SPEC.md §11)

- Run `pnpm gate` (in `app/`) and paste its output **verbatim** before claiming done. No output, no acceptance.
- **A green gate is necessary, not sufficient.** `pnpm gate` runs `test:unit`: no coverage, no CRAP, no Playwright. CI runs `pnpm test`, `pnpm crap`, `pnpm e2e` and `pnpm e2e:visual` as separate steps, so a gate can pass over a breached coverage floor or a broken e2e suite. Touching `app/src/` also runs `pnpm test` and `pnpm crap`. Touching UI or routes also runs `pnpm e2e`. Paste those too, and say which you ran.
- Never lower a threshold. Thresholds live in `app/gate-thresholds.json`. If you change one, edit the tripwire test in the same diff.
- THE LAW: delete superseded content in the same change that supersedes it.
- Prove a test fails before you fix it. Provide red→green evidence for every behavioural change.
- A stale container or a stale `tsconfig.tsbuildinfo` is not evidence. Rebuild before trusting green.
- Every parallel fan-out uses `isolation: worktree` (§11).
- Every agent report includes the gate output plus a stated diff of what changed.
- `pnpm crap` reads `coverage/coverage-final.json` and never regenerates it. Run `pnpm test` immediately before it, or the number is as stale as the last run. Two agents once disagreed about the same function for exactly this reason.
- Unit tests run with `DATABASE_URL` unset, deliberately, so code only reachable through a database call scores zero coverage by construction. When CRAP breaches, lift the pure decision into a testable function. Never exclude a file, never move a threshold.
- A raw NUL byte in a source file makes git treat it as binary, which blocks the commit and defeats grep. Spell separators as escapes, the way `sparql/branch.ts` does.
- Verify a merge landed by grepping for a symbol it should have added, never by the gate going green. A worktree that merged `main` without committing yields a merge carrying the dependency and none of the work. The gate then passes at the pre-merge test count, which is the only tell.
- Tidy an agent's containers when you harvest it. Two scratch databases left running by finished agents hammered the dev database with failed auth for hours and broke an unrelated suite two phases later.
- Run `pnpm e2e:visual` before `pnpm e2e`, or restart the app between them. The projection stalls after an e2e run, and the symptom is the data-heaviest pages rendering empty, which reads as a code regression.
- **Parallel agents never share one database.** Give each agent a scratch stack (`APP_PORT=31xx docker compose -p <name> -f docker-compose.yml -f docker-compose.e2e.yml up -d --build`, and set `BETTER_AUTH_TRUSTED_ORIGINS` to the same origin), or run the suites one at a time. Four agents running `pnpm test` at once produced SASL authentication failures in the `ask` and `query` route tests. One agent's reseed broke another's row-count assertions in `merge.test.ts`. In each case the agent that caused the damage called it a pre-existing flake.
- Cheaper than a stack per agent, where the work allows it: the orchestrator owns the only stack. Agents hand back code and run no suite that needs one. The orchestrator runs the shared suite and routes each failure to the agent that caused it. It is the only party that knows every change in flight, so it is the only party that can tell one agent's breakage from another's. Give an agent its own stack when it needs to reseed or migrate, because that is the case a shared run cannot serialise.
- An agent cannot diagnose infrastructure it cannot see. A report that blames a shared stack is a hypothesis, not a finding: check it yourself. Three such reports in one day were wrong, one of them naming a database role that exists nowhere in this repository.

Area-specific rules live in `.claude/rules/` and load only when a change touches their paths.

Epic plans live in `.claude/plans/`, one file per epic, named for the epic. Git
tracks them, so you review and version a plan like code. Write every plan as a
handoff to a new session: state the decisions already made, say which bind, and
give the evidence, so a later session does not reopen them. Prose lint covers
plans at the relaxed tier, on purpose: a plan is the text a weaker model must
follow, so it is the text that most needs plain words and short sentences.
Delete a plan when its epic ships.

# caveman / ponytail

Both enabled in `.claude/settings.json` (`enabledPlugins`).

- When user types `/caveman`, invoke Skill tool with `skill: "caveman:caveman"` before doing anything else.
- When user types `/ponytail`, invoke Skill tool with `skill: "ponytail:ponytail"` before doing anything else.

## UI prototyping workflow (prototype.html)

- `prototype.html` (repo root, single file) is the rapid UI-prototyping surface: mock, test and iterate UI there FIRST. What survives informs the `app/` implementation.
- Keep it current: when UI lands in `app/` (screens, buttons, agents, copy, layout), fold it into the prototype in the same change or shortly after. Future experimentation and ideation must start from a prototype that matches the build.
- Handover notes live as HTML comments in the prototype. `<!-- impl-sync YYYY-MM-DD: … -->` marks a surface mirrored from app code. Name the component and file. `<!-- mock-ahead: … -->` marks ideas not yet built. Keep them accurate. They are the implementation notes.
- One prototype only, no v2 forks. Evolve it in place (worktree if risky).
