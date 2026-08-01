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
  return [iv, enc, cipher.getAuthTag()].map((b) => b.toString("base64url")).join(".");
}

export function decryptKey(stored: string): string {
  const [iv, enc, tag] = stored.split(".").map((part) => Buffer.from(part, "base64url"));
  // authTagLength: a truncated tag must fail loudly, not verify weakly (semgrep gcm-no-tag-length).
  const decipher = createDecipheriv("aes-256-gcm", derivedKey(), iv, {
    authTagLength: 16,
  });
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

// The ::casts matter: these parameters are often null, and Postgres cannot
// infer a type for a bare null parameter (42P08).
const SET_KEY_SQL = `
  UPDATE ai_provider SET api_key_enc = $2, status = 'connected',
    base_url = COALESCE($3::text, base_url), latency_ms = $4::int
  WHERE name = $1 RETURNING name`;

// Keyless connect is only meaningful when the request or the row supplies a
// base URL — the endpoint is the credential boundary (Ollama, gateways).
const CONNECT_KEYLESS_SQL = `
  UPDATE ai_provider SET api_key_enc = NULL, status = 'connected',
    base_url = COALESCE($2::text, base_url), latency_ms = $3::int
  WHERE name = $1 AND ($2::text IS NOT NULL OR base_url IS NOT NULL) RETURNING name`;

/**
 * Stores (or with null, disconnects) a provider's key; `undefined` connects
 * keyless (base-URL providers only). Owner-gated at the route.
 */
export async function setProviderKey(
  provider: string,
  apiKey: string | null | undefined,
  opts: { baseUrl?: string; latencyMs?: number } = {},
  x: Executor = getPool(),
): Promise<boolean> {
  if (apiKey === null) {
    const { rows } = await x.query<{ name: string }>(
      // latency_ms must go too: the 0003 CHECK allows latency only while
      // connected, so leaving a seeded measurement behind 500s the disconnect.
      `UPDATE ai_provider SET api_key_enc = NULL, status = 'available', latency_ms = NULL WHERE name = $1 RETURNING name`,
      [provider],
    );
    if (rows.length > 0) {
      await x.query(`DELETE FROM provider_model WHERE provider = $1`, [provider]);
    }
    return rows.length > 0;
  }
  const params = [provider, opts.baseUrl ?? null, opts.latencyMs ?? null];
  const { rows } = await x.query<{ name: string }>(
    apiKey === undefined ? CONNECT_KEYLESS_SQL : SET_KEY_SQL,
    apiKey === undefined
      ? params
      : [provider, encryptKey(apiKey), opts.baseUrl ?? null, opts.latencyMs ?? null],
  );
  return rows.length > 0;
}

/** The stored base URL, for probing when the request carries no override. */
export async function getProviderBaseUrl(
  provider: string,
  x: Executor = getPool(),
): Promise<string | null> {
  const { rows } = await x.query<{ base_url: string | null }>(
    `SELECT base_url FROM ai_provider WHERE name = $1`,
    [provider],
  );
  return rows[0]?.base_url ?? null;
}

/** Replaces a provider's live catalogue (0021) after a successful connect. */
export async function replaceProviderModels(
  provider: string,
  models: readonly string[],
  x: Executor = getPool(),
): Promise<void> {
  await x.query(`DELETE FROM provider_model WHERE provider = $1`, [provider]);
  if (models.length === 0) return;
  await x.query(
    `INSERT INTO provider_model (provider, model)
     SELECT $1, unnest($2::text[]) ON CONFLICT DO NOTHING`,
    [provider, [...new Set(models)]],
  );
}
