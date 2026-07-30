/**
 * BYO-key storage (.SPEC.md §10 P5 decisions): the workspace's model key lives in
 * `ai_provider.api_key_enc`, AES-256-GCM encrypted with a key derived from
 * BETTER_AUTH_SECRET — the one secret every deployment already must set
 * (src/lib/auth/secret.ts refuses to boot production on the placeholder), so
 * encrypting with it adds no new secret to manage. ANTHROPIC_API_KEY in the
 * environment overrides the database for self-hosters.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

import { getPool, type Executor } from "../db/pool";

const SALT = "weave:ai-key:v1"; // versioned so a future scheme can coexist

function derivedKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (secret === undefined || secret === "") {
    throw new Error("BETTER_AUTH_SECRET is required to encrypt model keys");
  }
  return scryptSync(secret, SALT, 32);
}

/** `iv.ciphertext.tag`, all base64url — self-describing, one column. */
export function encryptKey(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivedKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [iv, enc, cipher.getAuthTag()]
    .map((b) => b.toString("base64url"))
    .join(".");
}

export function decryptKey(stored: string): string {
  const [iv, enc, tag] = stored.split(".").map((part) => Buffer.from(part, "base64url"));
  // authTagLength: a truncated tag must fail loudly, not verify weakly (semgrep gcm-no-tag-length).
  const decipher = createDecipheriv("aes-256-gcm", derivedKey(), iv, { authTagLength: 16 });
  if (tag.length !== 16) throw new Error("model-key ciphertext is corrupt");
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

const GET_KEY_SQL = `SELECT api_key_enc FROM ai_provider WHERE name = $1`;

/**
 * The Anthropic key this deployment runs on, or null — null IS the §7
 * "connect a key" degraded state, not an error.
 */
export async function getAnthropicKey(x: Executor = getPool()): Promise<string | null> {
  const env = process.env.ANTHROPIC_API_KEY;
  if (env !== undefined && env !== "") return env;
  if (process.env.DATABASE_URL === undefined) return null;
  const { rows } = await x.query<{ api_key_enc: string | null }>(GET_KEY_SQL, [
    "Anthropic",
  ]);
  const enc = rows[0]?.api_key_enc ?? null;
  return enc === null ? null : decryptKey(enc);
}

const SET_KEY_SQL = `
  UPDATE ai_provider SET api_key_enc = $2, status = 'connected' WHERE name = $1
  RETURNING name`;

/** Stores (or with null, disconnects) a provider's key. Owner-gated at the route. */
export async function setProviderKey(
  provider: string,
  apiKey: string | null,
  x: Executor = getPool(),
): Promise<boolean> {
  if (apiKey === null) {
    const { rows } = await x.query<{ name: string }>(
      `UPDATE ai_provider SET api_key_enc = NULL, status = 'available' WHERE name = $1 RETURNING name`,
      [provider],
    );
    return rows.length > 0;
  }
  const { rows } = await x.query<{ name: string }>(SET_KEY_SQL, [
    provider,
    encryptKey(apiKey),
  ]);
  return rows.length > 0;
}
