---
type: Standard
title: Secrets & PII Scanning
description: "How secrets and personal data are kept out of git history, and what the scan does not cover."
tags: [standards, security, secrets]
timestamp: 2026-07-30T00:00:00Z
resource: docs/standards/secrets-scanning.md
---

# Secrets & PII Scanning

Weave handles SME interview content: people paste production URLs, tenant IDs, bearer
tokens and customer names into a transcript without thinking. That makes a secret scan
load-bearing rather than decoration, and it is why the scan sits at the commit boundary:
the last point before content becomes permanent history.

## The gate (MACHINE-ENFORCED)

The `pre-commit` hook in `.githooks/` scans the **staged diff** on every commit. It is
wired by `core.hooksPath`, so a fresh clone gets it with
`git config core.hooksPath .githooks`.

It fails the commit when an added line matches one of these classes:

- AWS access key IDs, and `aws_secret_access_key` assigned a value
- provider API keys (`sk-…`), GitHub PATs, Slack tokens
- private-key blocks
- Postgres DSNs carrying credentials
- `Authorization: Bearer …` headers

Personal data shapes (emails, phone numbers, customer names) are **not** matched. The
patterns are credential shapes only. Keeping interview content out of tracked paths is a
review responsibility, not an enforced one.

It also fails when the commit **stages a binary file**, because a scan of added text lines
reads nothing from one. A credential inside a `.bin` would pass a scan that never saw it. The
one exception is the screenshot baselines under `app/e2e/**/__screenshots__/`, which are
captures of the app's own UI and which the visual gate needs in the repo.

The hook neutralises documented local-dev placeholders (`.env.example`,
`docker-compose.yml`) before matching. A gate that fires on every commit gets bypassed habitually, which is
worse than no gate.

## Escape hatches: two, deliberately separate

| Variable                   | Skips                                                       |
| -------------------------- | ----------------------------------------------------------- |
| `WEAVE_SKIP_SECRET_SCAN=1` | the secret and PII scan, and nothing else                   |
| `WEAVE_SKIP_HOOKS=1`       | the slow gates (staged ESLint, pre-push, commit-msg format) |

`WEAVE_SKIP_HOOKS=1` does **not** disable the scan. One variable used to do both, so
"this lint failure is noise, let me commit" also turned off secret detection for the same
commit. Skipping a slow gate is a routine judgement call. Skipping the scanner that stops
a credential reaching git history should be a second, deliberate, differently named act.

Never persist either in a shell rc file, and never set them in CI.

## What this does not cover (ADVISORY)

- Personal data. See above: credential shapes only.
- The scan is a local hook. A commit made with `--no-verify` or with
  `WEAVE_SKIP_SECRET_SCAN=1` is **not** re-scanned in CI. There is no server-side
  backstop, and adding one is the obvious next control if a leak ever gets close.
- It reads added lines only, so a secret already in history stays there. Rotate the
  credential. Rewriting history is not a remediation.
- Semgrep (`pnpm semgrep`, run in CI) covers code-level security patterns, not credential
  shapes in arbitrary files.

## Remediation

1. Read the blocked pattern in the hook's stderr output.
2. Redact the value: real tokens, DSNs and customer identifiers never get committed.
   Replace names with `<CUSTOMER>`, hosts with `<PROD_HOST>`, tokens with `<REDACTED>`.
3. If a real credential ever did reach a remote, rotate it first and treat the git
   cleanup as secondary.
4. False positive? Tighten the pattern in `.githooks/pre-commit` rather than reaching for
   the escape hatch.
