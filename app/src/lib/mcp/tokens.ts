/**
 * Agent-scoped tokens (migrations/0013_agent_tokens.sql; .SPEC.md §2 "Agent identity",
 * decided 2026-07-30). A token is minted by a human member and carries that human's
 * `member.role` SNAPSHOTTED at mint time — the full mirror the spec calls for. What
 * distinguishes an agent's act from the minting human's own is PROVENANCE, not
 * permission: every MCP write records `prov:SoftwareAgent actedOnBehalfOf` the human
 * (src/lib/store/provenance.ts's existing `onBehalfOf` edge — nothing new there).
 *
 * Only a SHA-256 hash is ever stored or compared. The plaintext is generated here,
 * returned once by `mintToken`, and is not recoverable from anything persisted.
 */
import { randomBytes, randomUUID, createHash } from "node:crypto";

import { getPool, type Executor } from "../db/pool";

const TOKEN_PREFIX = "wvat_";

const hash = (token: string): string => createHash("sha256").update(token).digest("hex");

/** `wvat_<32 random bytes, base64url>` — long enough that guessing is not a strategy. */
function generateToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export interface MintedToken {
  id: string;
  label: string;
  token: string;
}

/**
 * Mints a token for `userId`, snapshotting `role` (the caller's CURRENT
 * `member.role` — the route reads it via `sessionRole` before calling this). Returns
 * the plaintext once; only the hash is written.
 */
export async function mintToken(
  userId: string,
  role: string,
  label: string,
  x: Executor = getPool(),
): Promise<MintedToken> {
  const id = randomUUID();
  const token = generateToken();
  await x.query(
    `INSERT INTO agent_token (id, token_hash, label, user_id, role)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, hash(token), label, userId, role],
  );
  return { id, label, token };
}

interface AgentTokenRow {
  id: string;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
}

/** The caller's own tokens — id, label, timestamps, revoked. Never the hash. */
export async function listTokens(
  userId: string,
  x: Executor = getPool(),
): Promise<AgentTokenRow[]> {
  const { rows } = await x.query<{
    id: string;
    label: string;
    created_at: string;
    last_used_at: string | null;
    revoked_at: string | null;
  }>(
    `SELECT id, label, created_at, last_used_at, revoked_at
     FROM agent_token WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    createdAt: r.created_at,
    lastUsedAt: r.last_used_at,
    revoked: r.revoked_at !== null,
  }));
}

/**
 * Revokes one of the CALLER's OWN tokens. Returns false when the id does not exist or
 * belongs to someone else — the route turns that into a 404, never a 403, so a caller
 * cannot probe for another member's token ids.
 */
export async function revokeToken(
  userId: string,
  id: string,
  x: Executor = getPool(),
): Promise<boolean> {
  const { rows } = await x.query<{ id: string }>(
    `UPDATE agent_token SET revoked_at = now()
     WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
     RETURNING id`,
    [id, userId],
  );
  return rows.length > 0;
}

/**
 * Revokes ANY member's token. Offboarding: the caller's own tokens are the only
 * ones `revokeToken` can reach, so before this an Owner had no way to kill the
 * agents of someone who had left, and no way to learn they existed. The route
 * admits only `settings:manage`, which is the seat that already removes members.
 *
 * Deliberately not scoped by user id: an Owner acting on a departure knows the
 * token id from `listAllTokens`, not whose it is.
 */
export async function revokeTokenAsAdmin(
  id: string,
  x: Executor = getPool(),
): Promise<boolean> {
  const { rows } = await x.query<{ id: string }>(
    `UPDATE agent_token SET revoked_at = now()
     WHERE id = $1 AND revoked_at IS NULL
     RETURNING id`,
    [id],
  );
  return rows.length > 0;
}

export interface AgentPrincipal {
  userId: string;
  role: string;
  tokenId: string;
  label: string;
}

/**
 * Resolves a Bearer token to its principal — the minting human's id and CURRENT
 * role, plus the token's own id/label for provenance display — and touches
 * `last_used_at`. `null` for anything that is not a live, unrevoked token: unknown
 * hash, revoked. Constant-shape query either way (a hash lookup), so this leaks no
 * timing signal about which tokens exist.
 */
export async function resolveToken(
  token: string,
  x: Executor = getPool(),
): Promise<AgentPrincipal | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  /*
   * The rank comes from the member row at USE time, never from `agent_token.role`,
   * which is the rank frozen at mint. §2 calls the token "a full mirror" of the
   * minting human, and a mirror that keeps showing a rank its subject no longer
   * holds is not mirroring. Snapshotting meant a demoted member's agent kept the
   * old rank, and, because 0013 has no foreign key to `"user"`, a DELETED member's
   * token went on resolving forever.
   *
   * A missing member row therefore kills the token: no membership, no rank, no
   * call. That is the offboarding path, and it is the half of this that mattered
   * most, because revoking every departed employee's agents by hand needs someone
   * to remember they minted any. `agent_token.role` stays as the audit record of
   * what was granted at mint.
   *
   * The subquery mirrors `store/members.ts`: oldest membership wins, one company
   * per deployment (§7 tenancy).
   */
  const { rows } = await x.query<{
    id: string;
    user_id: string;
    role: string | null;
    label: string;
  }>(
    `UPDATE agent_token t SET last_used_at = now()
     WHERE t.token_hash = $1 AND t.revoked_at IS NULL
     RETURNING t.id, t.user_id, t.label,
       (SELECT m.role FROM member m
         WHERE m."userId" = t.user_id
         ORDER BY m."createdAt", m.id LIMIT 1) AS role`,
    [hash(token)],
  );
  const row = rows.at(0);
  if (row === undefined || row.role === null) return null;
  return { userId: row.user_id, role: row.role, tokenId: row.id, label: row.label };
}

/**
 * The minting human's display name — `proposal.author_id` and `mergeProposal`'s
 * `actor` are both names (roundtrip.test.ts's "Rod Sampera"/"Ilse Beek"), not user
 * ids, so every MCP write tool that opens a proposal or triggers a merge needs this
 * to attribute the right person. Falls back to the id itself so a Better Auth row
 * with no `name` set still produces a usable (if ugly) attribution instead of null.
 */
export async function getUserName(
  userId: string,
  x: Executor = getPool(),
): Promise<string> {
  const { rows } = await x.query<{ name: string | null }>(
    `SELECT name FROM "user" WHERE id = $1`,
    [userId],
  );
  return rows.at(0)?.name ?? userId;
}
