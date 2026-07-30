-- MCP server (P5, .SPEC.md §5 + "P5 decisions" 2026-07-30): agent identity is an
-- agent-scoped token minted by a human member. The token carries the minting
-- human's role IN FULL (a deliberate full mirror, §2) — what distinguishes an
-- agent's act from the human's own is PROVENANCE, not permission: every write
-- through the token is recorded as prov:SoftwareAgent actedOnBehalfOf the human
-- (src/lib/store/provenance.ts already has the onBehalfOf edge; this table is what
-- an incoming Bearer token resolves to before that call).
--
-- Only a SHA-256 hash is stored. The plaintext (`wvat_<32 bytes base64url>`) is
-- returned exactly once, at mint (POST /api/v1/agent-tokens) — never persisted,
-- never re-derivable from the hash.
--
-- `role` is a SNAPSHOT, not a live join to `member.role`: minting fixes what the
-- token carries at that moment, matching "the token carries the human's role in
-- full" (a role change after minting does not retroactively widen or narrow an
-- already-issued token — the same trust boundary as an API key elsewhere).
-- ponytail: no expiry column. Ceiling: a minted token is valid until revoked, with
-- no TTL. Upgrade path: an `expires_at TIMESTAMPTZ` + a WHERE clause in the lookup,
-- the day someone asks for rotation policy.
CREATE TABLE agent_token (
  id            TEXT PRIMARY KEY,
  token_hash    TEXT NOT NULL UNIQUE,
  label         TEXT NOT NULL,
  user_id       TEXT NOT NULL,
  role          TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ,
  revoked_at    TIMESTAMPTZ
);

CREATE INDEX agent_token_user_id ON agent_token (user_id);

-- The prov_agent registered for every MCP write (src/lib/store/provenance.ts
-- `recordActivity`'s actorId) — one SoftwareAgent row for the protocol, not one per
-- token, matching how "Weave agent" already covers all form-staged proposals. The
-- token minting human is attributed separately via prov:actedOnBehalfOf.
INSERT INTO prov_agent (name, initials, type, mcp)
VALUES ('Weave MCP agent', 'MC', 'SoftwareAgent', true)
ON CONFLICT (name) DO NOTHING;
