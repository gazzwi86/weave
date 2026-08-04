# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue.

- Email: <gareth.williams@itinerateconsulting.com> with subject `weave security`.
- Include steps to reproduce and the impact you believe it has.
- You should hear back within a week.

## What counts

Anything that breaks a trust boundary. The interesting ones here:

- Auth or role bypass (the four-role ladder in `app/src/lib/auth/access.ts`).
- Agent-token issues: `wvat_` tokens are bearer credentials for the MCP
  endpoint. Weave stores only their SHA-256 hash and shows the plaintext once.
- Anything that lets AI-derived content reach the published graph without a
  human merge.
- SPARQL guard escapes (write forms or `SERVICE` reaching execution).
- Prompt injection and AI related exploits.

## Handling secrets

Never commit real keys. `.env` is git-ignored, `.env.example` holds the
shape. Semgrep secrets scanning runs in the gate (see
`docs/standards/secrets-scanning.md`).
