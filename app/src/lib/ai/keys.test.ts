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
