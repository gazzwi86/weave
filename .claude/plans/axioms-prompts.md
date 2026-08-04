# Axioms epic: the three prompts

Paste-ready text for the native `/goal` and `/loop`, plus a kickoff message.
State lives in `.claude/plans/axioms-progress.md`. Plan lives in
`.claude/plans/axioms-and-reasoner.md`.

---

## 1. For `/goal`

Ship the axioms and reasoner epic in `.claude/plans/axioms-and-reasoner.md`,
phase by phase, until every task in `.claude/plans/axioms-progress.md` is `done`.

Weave's spec promises OWL reasoning, real SHACL validation and a Why panel. None
of it exists. Build them, so the graph carries its own executable rules, a
reasoner derives facts from them, a person reviews what a rule would do before it
happens, and an agent can ask over MCP what constrains an action.

Part I of the plan (sections 1 to 18) is the architecture and the settled
decisions. Part II (section 19) is one execution guide per phase, and each guide
is the specification for its phase. `axioms-progress.md` is the only durable
state across context windows.

Invariants, never violate:

- Phase 0 is `prototype.html` only. No `app/src/` changes until a human has used
  the prototype and confirmed it is right.
- A green gate is necessary and not sufficient. `pnpm gate` runs no coverage, no
  CRAP and no Playwright. Touching `app/src/` also needs `pnpm test` and
  `pnpm crap`. Touching UI or routes also needs `pnpm e2e`. Say which you ran.
- Never raise a threshold in `app/gate-thresholds.json`.
- THE LAW: delete superseded content in the same change that supersedes it.
- Prove a test fails before you fix it. Red to green evidence, every time.
- Sub-agents never commit. The main thread merges and commits.
- Migration numbers are pre-assigned in the ledger, and they have collided once
  already. Re-check `ls app/migrations/` before using one.
- Human gates G1, G2 and G3 stop everything. Never guess past one.

Done when every ledger task is `done` with pasted gate evidence, `pnpm gate`,
`pnpm test`, `pnpm crap` and `pnpm e2e` are green, and the plan file is deleted
because the epic shipped.

---

## 2. For `/loop`

Run one turn of the work loop. Doing nothing is a correct and common outcome.
Never invent work.

**Observe first.** Read `.claude/plans/axioms-progress.md`. List running
agents. Any task marked `running` whose agent is no longer alive died: reset it
to `ready` and log it. Run `git status` and `git log --oneline -5`. If the ledger
disagrees with the repo, reality wins. Correct the ledger before anything else.

**Harvest finished work.** For each task in `review`: read the diff against its
section 19 guide, checking the named tests exist, the non-goals held, and nothing
outside its files moved. Then from `app/` run `pnpm gate`, plus `pnpm test` and
`pnpm crap` if it touched `app/src/`, plus `pnpm e2e` if it touched UI or routes.
Green: merge the worktree, mark `done`, paste the gate output verbatim into
`Evidence`, log it, then re-run `pnpm gate` after the merge, because a merge can
break what each side passed alone. Red: do not merge, mark `blocked`, record the
failure, and either fix it if small or send the agent back with the output.

**Stop at human gates.** If the next unblocked work depends on a `human` row,
stop. Report what is needed, in plain language, with a recommendation. Do not
proceed past G1, G2 or G3 on your own judgement. This rule matters more than the
others.

**Launch, ceiling of six.** Count `running`. If six are running, do nothing and
say so. Otherwise fill each free slot with the highest ledger-order task that is
`ready` or has all dependencies `done`, and that does not write the same files as
a running task. Section 13 of the plan says which phases are disjoint. When in
doubt, leave the slot empty: a collision costs more than an idle slot.

Launch each with `subagent_type: "claude"`, `model: "sonnet"` for implementation
or `"fable"` for visual and orchestration work, and `isolation: "worktree"` for
anything touching `app/`. The prompt must name the task ID, point at its section
19 guide as the specification, and repeat these four rules verbatim:

1. Do not commit. Leave the work in the worktree.
2. Do only the numbered tasks in your guide. Its non-goals are binding.
3. Test first. Show the test failing before you make it pass.
4. Paste `pnpm gate` output in your report. No output, no acceptance.

Mark each launched task `running` with its agent and the time, and log it.

**Report** in a few lines: harvested, launched, running, blocked, and whether a
human is needed. Nothing else.

Never work a task an agent holds. Never launch a sixth agent. Never mark `done`
without pasted gate output. Never touch `app/src/` while Phase 0 is unfinished.
Never widen scope because a phase looked small.

---

## 3. Kickoff

Start the axioms epic. Read `.claude/plans/axioms-progress.md` and
`.claude/plans/axioms-and-reasoner.md` first.

Two human gates are open and both block Phase 1, so do not start any `app/src/`
work yet:

- **G1**: the query engine question in `.TASKS.md`. We are about to go from one
  engine to three (oxigraph, Comunica inside `shacl-engine`, EYE in dev). Give me
  the options with a recommendation, then wait.
- **G2**: the Phase 0 prototype has to be built and reviewed by me before any app
  code.

So the only ready task is **T0**: build the Axioms screen in `prototype.html`
following section 19.1 of the plan. One file, repo root, no `app/src/` changes.
Four tabs (Checks, Derivations, Vocabulary, Questions), the Agent permissions
matrix, the Why proof panel, dashed rendering for derived facts, the live
monotonicity verdict in the rule editor, and the Constitution rules screen
relabelled to Policy sources with its Rules tab removed. Mark it `running` in the
ledger, do the work, then hand it back for review.

After T0, stop and ask me to look at it.
