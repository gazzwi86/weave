---
type: Standard
title: Secrets & PII Scanning
description: "Rules and tooling for preventing hardcoded secrets and PII leakage."
tags: [standards, security, secrets]
timestamp: 2026-06-29T00:00:00Z
resource: docs/standards/secrets-scanning.md
---

# Secrets & PII Scanning

This project writes SME interview output, rule files, architecture shards, and context notes into git-tracked paths. Those files are untrusted input — interviewees paste production URLs, tenant IDs, bearer tokens, and customer names without thinking. A `PreToolUse` hook blocks writes that trip the scrubber before they reach disk.

## Gate

**ADVISORY** — fictional as described: `scripts/scrub-intake.sh` does not exist and no `PreToolUse` hook is configured in `.claude/settings.json`. Downgraded from a claimed gate (spec F3). The secret scan that actually runs is the staged-diff scan in `.githooks/pre-commit` (see "Generated-code secret gate" below).

Every `Write` / `Edit` / `MultiEdit` tool call into these paths is scanned:

- `.claude/context/**`
- `.claude/rules/**`
- `.claude/skills/**`
- `.claude/state/context/**`
- `docs/architecture/**`

The scrubber runs `scripts/scrub-intake.sh`. It applies a built-in regex pack covering AWS/GitHub/Slack/Stripe tokens, JWTs, private keys, bearer headers, production hostnames, and PII shapes (emails, phones, IPs-in-prod-context). If `gitleaks` or `trufflehog` are on `PATH`, they run too.

On hit, the hook exits non-zero and the tool call is blocked with a stderr message naming the rule that fired.

## Staging for raw transcripts

**ADVISORY**

Raw SME transcripts live under `.claude/_intake/` — **gitignored**, scrubber skipped for this path. The `interview` skill writes here. Only the scrubbed synthesis is promoted into git-tracked paths.

## Overriding

**ADVISORY** — the live escape hatch is `WEAVE_SKIP_SECRET_SCAN=1` on `.githooks/pre-commit`, not `WEAVE_SCRUB` (which governed the unbuilt intake scrubber).

For local-only sessions (never for committed work) you can set:

```bash
export WEAVE_SCRUB=off
```

This disables the scrubber for the current shell. Do not persist this in a shell rc file. Do not set it in CI. CI runs should keep the scrubber on and fail the build if it fires.

## Extending the pattern set

**ADVISORY** — extend the pattern list in `.githooks/pre-commit`; `scripts/scrub-intake.sh` does not exist.

The pack is intentionally conservative — it errs on the side of false positives because the blast radius of a leaked secret dwarfs the cost of rewriting a sentence. Add patterns to `scripts/scrub-intake.sh` (the `rules=(...)` array) when you observe a miss.

## Generated-code secret gate

**MACHINE-ENFORCED** (`git commit`) — implemented as the staged-diff secret/PII scan in `.githooks/pre-commit` (requires `core.hooksPath .githooks`; escape hatch `WEAVE_SKIP_SECRET_SCAN=1`, deliberately separate from `WEAVE_SKIP_HOOKS`). It scans added lines and blocks unscannable staged binaries. It does not reuse a shared `scrub-intake.sh` pack — that file does not exist.

Everything above describes the **intake scrubber** — a `PreToolUse` hook that *blocks a write
to disk* before untrusted human input (transcripts, rule files, context notes) reaches a
git-tracked path. The **generated-code secret gate** is categorically different and must not
be confused with it.

Any code-generation step (scaffolding, migrations, agent-authored PRs) writes to the working
tree — it already exists on disk. The gate is a **pipeline stage that runs on the generated
output, after the code exists and before commit**. It does not block the write; it **fails the
generation/commit**.

| | Intake scrubber | Generated-code secret gate |
|---|---|---|
| Trigger | `PreToolUse` on `Write`/`Edit` | Pre-commit pipeline stage |
| Input | Untrusted human-authored intake | Machine-generated code/artefact output |
| Timing | Before the file reaches disk | After the file exists, before commit |
| On hit | Blocks the write (file never lands) | Fails the commit — task failed, atomic, nothing lands on `main` |

### Fail-the-commit semantics

The gate **does not block a write** — the generated file is allowed to land in the
sandbox/working tree. Instead, on a hit, the secret-scan gate is one of the mandatory
pre-commit gates (alongside SAST, `tsc`, delta mutation, and conformance checks). Generation
is **atomic per task**: a mid-pipeline failure commits nothing. The task is marked failed and
surfaced to the engineer/QA loop for remediation.

So the failure mode is *no commit*, not *no write*. The generated code stays on disk for the
engineer to inspect and for the audit trail (see [`audit-immutability.md`](audit-immutability.md))
to reference; it simply never becomes a committed artefact.

### Required patterns

The gate **reuses the shared scrubber pattern set — it does not reinvent it**. It runs the
shared `rules=(...)` array from `scripts/scrub-intake.sh` plus the generation-specific classes
below, which MUST be detected and MUST fail the generation:

- **AWS keys** — access key IDs (`AKIA[0-9A-Z]{16}`), secret access keys, session tokens.
- **API keys** — provider-prefixed keys (e.g. `sk-...`). Generated code calls external
  model/API providers using a secrets-manager reference, never an inline key.
- **Auth credentials** — Better Auth client secrets, OAuth app-client secrets, and any inlined
  session-signing secret.
- **Database DSNs** — connection strings with embedded credentials
  (`postgres://user:pass@host/db`). Generated data pipelines and apps MUST reference a secrets
  manager, never an inline DSN.

Any hit fails the generation. There is no `WEAVE_SCRUB=off` escape hatch for this gate — the
intake-scrubber override applies only to local intake writes, never to generated output bound
for commit. CI keeps the gate on and fails the build if it fires. A fired gate is recorded to
the append-only provenance trail (see [`audit-immutability.md`](audit-immutability.md)) exactly
like any other rejected write.

## Remediation

**ADVISORY**

When the hook blocks a write:

1. Read the stderr message — it names the triggered rules.
2. Rewrite the content: replace real customer names with `<CUSTOMER>`, tenant IDs with `<TENANT>`, production URLs with `<PROD_HOST>`, tokens with `<REDACTED>`.
3. If the offending content is a transcript, move it to `.claude/_intake/` and re-run the promotion step so only the scrubbed synthesis reaches the tracked file.
4. Retry the write.

If the block is a false positive (rare): refine the regex in `scripts/scrub-intake.sh` rather than setting `WEAVE_SCRUB=off`. Overrides should never outlive a single local session.
