# Repo-wide agent rules (spec: .SPEC.md §11)

- Run `pnpm gate` (in `app/`) and paste its output **verbatim** before claiming done. No output, no acceptance.
- **A green gate is necessary, not sufficient.** `pnpm gate` runs `test:unit`: no coverage, no CRAP, no Playwright. CI runs `pnpm test`, `pnpm crap`, `pnpm e2e` and `pnpm e2e:visual` as separate steps, so a gate can pass over a breached coverage floor or a broken e2e suite. Touching `app/src/` also runs `pnpm test` and `pnpm crap`. Touching UI or routes also runs `pnpm e2e`. Paste those too, and say which you ran.
- Never lower a threshold. Thresholds live in `app/gate-thresholds.json`. If you change one, edit the tripwire test in the same diff.
- THE LAW: delete superseded content in the same change that supersedes it.
- Prove a test fails before you fix it. Provide red→green evidence for every behavioural change.
- A stale container or a stale `tsconfig.tsbuildinfo` is not evidence. Rebuild before trusting green.
- Every parallel fan-out uses `isolation: worktree` (§11).
- Every agent report includes the gate output plus a stated diff of what changed.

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
