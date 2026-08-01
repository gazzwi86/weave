// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { decryptKey, encryptKey } from "./keys";

describe("model-key encryption", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("round-trips under BETTER_AUTH_SECRET", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "test-secret");
    const stored = encryptKey("sk-ant-abc123");
    expect(stored).not.toContain("sk-ant");
    expect(decryptKey(stored)).toBe("sk-ant-abc123");
  });

  it("refuses to decrypt under a different secret (auth tag)", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "secret-one");
    const stored = encryptKey("sk-ant-abc123");
    vi.stubEnv("BETTER_AUTH_SECRET", "secret-two");
    expect(() => decryptKey(stored)).toThrow();
  });

  it("throws without a secret rather than encrypting weakly", () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "");
    expect(() => encryptKey("k")).toThrow(/BETTER_AUTH_SECRET/);
  });
});

// -- getAnthropicKey ---------------------------------------------------------
import type { Executor } from "../db/pool";

import { getAnthropicKey } from "./keys";

const executorWith = (api_key_enc: string | null): Executor =>
  ({ query: () => Promise.resolve({ rows: [{ api_key_enc }] }) }) as unknown as Executor;

describe("getAnthropicKey", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("prefers the env override", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "sk-env");
    expect(await getAnthropicKey(executorWith(null))).toBe("sk-env");
  });

  it("is null (the connect-a-key state) without env or database", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("DATABASE_URL", "");
    delete process.env.DATABASE_URL;
    expect(await getAnthropicKey(executorWith(null))).toBeNull();
  });

  it("decrypts the stored key when the database holds one", async () => {
    vi.stubEnv("BETTER_AUTH_SECRET", "s3cret");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("DATABASE_URL", "postgres://x");
    expect(await getAnthropicKey(executorWith(encryptKey("sk-db-key")))).toBe(
      "sk-db-key",
    );
  });

  it("is null when the row holds no key", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    vi.stubEnv("DATABASE_URL", "postgres://x");
    expect(await getAnthropicKey(executorWith(null))).toBeNull();
  });
});

// -- setProviderKey ----------------------------------------------------------
import { setProviderKey } from "./keys";

describe("setProviderKey", () => {
  // A seeded connected row (Anthropic, latency 128) otherwise trips the
  // ai_provider_latency_needs_connection CHECK and the route 500s.
  it("disconnect clears latency_ms and the provider's model catalogue", async () => {
    const sql: string[] = [];
    const x = {
      query: (text: string) => {
        sql.push(text);
        return Promise.resolve({ rows: [{ name: "Anthropic" }] });
      },
    } as unknown as Executor;
    expect(await setProviderKey("Anthropic", null, {}, x)).toBe(true);
    expect(sql[0]).toMatch(/status = 'available'/);
    expect(sql[0]).toMatch(/latency_ms\s*=\s*NULL/i);
    expect(sql[1]).toMatch(/DELETE FROM provider_model/);
  });

  it("keyless connect stays scoped to base-URL providers (SQL guard)", async () => {
    const sql: string[] = [];
    const x = {
      query: (text: string) => {
        sql.push(text);
        return Promise.resolve({ rows: [] });
      },
    } as unknown as Executor;
    expect(await setProviderKey("Google", undefined, {}, x)).toBe(false);
    expect(sql[0]).toMatch(/base_url IS NOT NULL/);
    expect(sql[0]).toMatch(/status = 'connected'/);
  });
});
