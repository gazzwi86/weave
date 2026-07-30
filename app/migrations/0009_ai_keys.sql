-- P5 (decided 2026-07-30): BYO model keys live in Postgres per workspace,
-- encrypted at rest (AES-256-GCM, key derived from BETTER_AUTH_SECRET —
-- src/lib/ai/keys.ts). One tenant per deployment (§7), so the key sits on the
-- provider row itself. NULL = no key connected; the env var ANTHROPIC_API_KEY
-- remains the self-hoster override and never touches this column.
ALTER TABLE ai_provider ADD COLUMN api_key_enc TEXT;
