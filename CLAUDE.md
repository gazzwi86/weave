# Repo-wide agent rules (spec: .SPEC.md §11)

- Run `pnpm gate` (in `app/`) and paste its output **verbatim** before claiming done. No output, no acceptance.
- Never raise a threshold. Thresholds live in `app/gate-thresholds.json`; changing one requires editing the tripwire test in the same diff.
- THE LAW: delete superseded content in the same change that supersedes it.
- Prove a test fails before you fix it. Red→green evidence is required for every behavioural change.
- A stale container or a stale `tsconfig.tsbuildinfo` is not evidence. Rebuild before trusting green.
- Every parallel fan-out uses `isolation: worktree` (§11).
- Every agent report includes the gate output plus a stated diff of what changed.

Area-specific rules live in `.claude/rules/` and load only when their paths are touched.

## UI prototyping workflow (prototype.html)

- `prototype.html` (repo root, single file) is the rapid UI-prototyping surface: mock, test and iterate UI there FIRST; what survives informs the `app/` implementation.
- Keep it current: when UI lands in `app/` (screens, buttons, agents, copy, layout), fold it into the prototype in the same change or shortly after. Future experimentation and ideation must start from a prototype that matches the build.
- Handover notes live as HTML comments in the prototype: `<!-- impl-sync YYYY-MM-DD: … -->` marks a surface mirrored from app code (name the component/file), `<!-- mock-ahead: … -->` marks ideas not yet built. Keep them accurate; they are the implementation notes.
- One prototype only — no v2 forks. Evolve it in place (worktree if risky).
