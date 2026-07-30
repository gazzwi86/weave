# Repo-wide agent rules (spec: .AGENT_HARDENING_SPEC.md §9.2)

- Run `pnpm gate` (in `app/`) and paste its output **verbatim** before claiming done. No output, no acceptance.
- Never raise a threshold. Thresholds live in `app/gate-thresholds.json`; changing one requires editing the tripwire test in the same diff.
- THE LAW: delete superseded content in the same change that supersedes it.
- Prove a test fails before you fix it. Red→green evidence is required for every behavioural change.
- A stale container or a stale `tsconfig.tsbuildinfo` is not evidence. Rebuild before trusting green.
- Every parallel fan-out uses `isolation: worktree` (§11).
- Every agent report includes the gate output plus a stated diff of what changed.

Area-specific rules live in `.claude/rules/` and load only when their paths are touched.
