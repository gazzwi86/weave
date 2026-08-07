// @vitest-environment node
/** No DATABASE_URL: a fake `Executor` stands in for the pool, per repo convention. */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import {
  getUserName,
  listTokens,
  mintToken,
  resolveToken,
  revokeToken,
  revokeTokenAsAdmin,
} from "./tokens";

function fakeExecutor(
  handler: (sql: string, params?: unknown[]) => { rows: unknown[] },
): Executor {
  return {
    query: vi.fn((sql: string, params?: unknown[]) =>
      Promise.resolve(handler(sql, params)),
    ),
  } as unknown as Executor;
}

describe("mintToken", () => {
  it("returns a wvat_-prefixed plaintext token and inserts only its hash", async () => {
    let inserted: unknown[] = [];
    const x = fakeExecutor((sql, params) => {
      inserted = params ?? [];
      return { rows: [] };
    });
    const minted = await mintToken("user-1", "contributor", "My laptop", x);
    expect(minted.token).toMatch(/^wvat_/);
    expect(minted.label).toBe("My laptop");
    expect(inserted).toContain("contributor");
    expect(inserted).not.toContain(minted.token);
  });
});

describe("listTokens", () => {
  it("never returns the hash", async () => {
    const x = fakeExecutor(() => ({
      rows: [
        {
          id: "t1",
          label: "CI bot",
          created_at: "2026-01-01T00:00:00Z",
          last_used_at: null,
          revoked_at: null,
        },
      ],
    }));
    const rows = await listTokens("user-1", x);
    expect(rows).toEqual([
      {
        id: "t1",
        label: "CI bot",
        createdAt: "2026-01-01T00:00:00Z",
        lastUsedAt: null,
        revoked: false,
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain("hash");
  });
});

describe("revokeToken", () => {
  it("returns false when nothing matched (someone else's token or unknown id)", async () => {
    const x = fakeExecutor(() => ({ rows: [] }));
    expect(await revokeToken("user-1", "not-mine", x)).toBe(false);
  });

  it("returns true when a row was revoked", async () => {
    const x = fakeExecutor(() => ({ rows: [{ id: "t1" }] }));
    expect(await revokeToken("user-1", "t1", x)).toBe(true);
  });
});

describe("resolveToken", () => {
  it("rejects anything not shaped like a wvat_ token without querying", async () => {
    const query = vi.fn();
    const x = { query } as unknown as Executor;
    expect(await resolveToken("not-a-token", x)).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("resolves a live token to its principal", async () => {
    const x = fakeExecutor(() => ({
      rows: [{ id: "t1", user_id: "user-1", role: "steward", label: "CI bot" }],
    }));
    const principal = await resolveToken("wvat_whatever", x);
    expect(principal).toEqual({
      userId: "user-1",
      role: "steward",
      tokenId: "t1",
      label: "CI bot",
    });
  });

  it("returns null for a revoked or unknown token (the UPDATE's WHERE excludes it)", async () => {
    const x = fakeExecutor(() => ({ rows: [] }));
    expect(await resolveToken("wvat_revoked", x)).toBeNull();
  });
});

describe("getUserName", () => {
  it("returns the stored name", async () => {
    const x = fakeExecutor(() => ({ rows: [{ name: "Gareth Williams" }] }));
    expect(await getUserName("user-1", x)).toBe("Gareth Williams");
  });

  it("falls back to the id when the user has no name set", async () => {
    const x = fakeExecutor(() => ({ rows: [{ name: null }] }));
    expect(await getUserName("user-1", x)).toBe("user-1");
  });
});

describe("resolveToken reads the live member role", () => {
  /*
   * The rank used to come from `agent_token.role`, frozen at mint, so a demoted
   * member's agent kept the old rank and a deleted member's token resolved
   * forever (0013 has no foreign key to `"user"`).
   */
  it("returns the member's CURRENT role, not the one frozen at mint", async () => {
    const x = fakeExecutor((sql) => {
      expect(sql).toContain("FROM member m");
      // The member has since been demoted; the token row still says owner.
      return { rows: [{ id: "t1", user_id: "u1", role: "reader", label: "bot" }] };
    });
    const principal = await resolveToken("wvat_abc", x);
    expect(principal?.role).toBe("reader");
  });

  it("refuses a token whose member row is gone, so offboarding kills the agent", async () => {
    const x = fakeExecutor(() => ({
      rows: [{ id: "t1", user_id: "gone", role: null, label: "bot" }],
    }));
    expect(await resolveToken("wvat_abc", x)).toBeNull();
  });
});

describe("revokeTokenAsAdmin", () => {
  it("revokes by id alone, so an Owner can kill a departed member's agents", async () => {
    let params: unknown[] = [];
    const x = fakeExecutor((sql, p) => {
      params = p ?? [];
      expect(sql).not.toContain("user_id");
      return { rows: [{ id: "t1" }] };
    });
    expect(await revokeTokenAsAdmin("t1", x)).toBe(true);
    expect(params).toEqual(["t1"]);
  });

  it("reports false for an unknown or already-revoked id", async () => {
    expect(
      await revokeTokenAsAdmin(
        "nope",
        fakeExecutor(() => ({ rows: [] })),
      ),
    ).toBe(false);
  });
});
