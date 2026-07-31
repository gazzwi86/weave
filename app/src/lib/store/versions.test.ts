// @vitest-environment node
/**
 * DB-free unit tests for `publishVersion` — the route test
 * (../../app/api/v1/versions/route.test.ts) runs against the store-fixture stand-in,
 * never this real Postgres-backed implementation, so it was 0% before this file.
 * `internTerm` (db/terms.ts, its own tests) and `recordActivity`
 * (./provenance.ts, its own tests) are mocked out so this exercises only what
 * versions.ts itself decides: the next version id and the row it writes.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

const internTerm = vi.hoisted(() => vi.fn(() => Promise.resolve("graph-term-1")));
vi.mock("../db/terms", () => ({ internTerm }));

const recordActivity = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
vi.mock("./provenance", () => ({ recordActivity }));

const withTransaction = vi.hoisted(() => vi.fn());
vi.mock("../db/pool", () => ({ getPool: () => ({}), withTransaction }));

const { publishNotification, publishVersion } = await import("./versions");

type Handler = (params: readonly unknown[]) => { rows: unknown[] };

function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return Promise.resolve(handler(params));
    }
    return Promise.resolve({ rows: [] });
  });
  return { query } as unknown as Executor;
}

describe("publishNotification", () => {
  it("titles on the new version id and bodies on the release note verbatim", () => {
    const n = publishNotification("v15", "Allergen matrix fixes.");
    expect(n.title).toBe("v15 published");
    expect(n.body).toBe("Allergen matrix fixes.");
    expect(n.category).toBe("system");
  });
});

describe("publishVersion", () => {
  it("mints v(n+1) off the current version, flips is_current, and records the activity", async () => {
    const x = fakeExecutor([
      ["SELECT id FROM model_version", () => ({ rows: [{ id: "v14" }] })],
    ]);
    const version = await publishVersion("Allergen matrix fixes.", "Rod Sampera", x);
    expect(version).toEqual({
      id: "v15",
      publishedAt: expect.any(String) as string,
      by: "Rod Sampera",
      current: true,
      releaseNote: "Allergen matrix fixes.",
    });
    expect(recordActivity).toHaveBeenCalledWith(
      x,
      expect.objectContaining({
        actorId: "Rod Sampera",
        activity: "publish",
        generated: ["v15"],
      }),
    );
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [string][];
    expect(
      calls.some(([sql]) => sql.includes("UPDATE model_version SET is_current = false")),
    ).toBe(true);
    expect(calls.some(([sql]) => sql.includes("INSERT INTO model_version"))).toBe(true);
  });

  it("mints v0 when no row is current yet (fresh install)", async () => {
    const x = fakeExecutor([["SELECT id FROM model_version", () => ({ rows: [] })]]);
    const version = await publishVersion("First cut.", "Owner", x);
    expect(version.id).toBe("v1");
  });

  it("falls back to 'next' when the current id does not parse as vN", async () => {
    const x = fakeExecutor([
      ["SELECT id FROM model_version", () => ({ rows: [{ id: "not-a-version" }] })],
    ]);
    const version = await publishVersion("Odd seed row.", "Owner", x);
    expect(version.id).toBe("next");
  });

  it("notifies each stamped proposal's author once, skipping the publishing actor", async () => {
    const x = fakeExecutor([
      ["SELECT id FROM model_version", () => ({ rows: [{ id: "v14" }] })],
      [
        "UPDATE proposal SET published_in_version_id",
        () => ({
          rows: [{ author_id: "Alice" }, { author_id: "Bob" }, { author_id: "Bob" }],
        }),
      ],
    ]);
    await publishVersion("Allergen matrix fixes.", "Bob", x);
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    const prefLookups = calls
      .filter(([sql]) => sql.includes("notification_preference"))
      .map(([, params]) => params[0]);
    // Bob is the publishing actor (self) and is excluded even though two of the
    // stamped proposals are his; Alice is notified exactly once.
    expect(prefLookups).toEqual(["Alice"]);
    const inserted = calls.filter(([sql]) => sql.includes("INSERT INTO notification"));
    expect(inserted).toHaveLength(1);
  });

  it("without a caller-supplied executor, opens its own transaction over the pool", async () => {
    const x = fakeExecutor([
      ["SELECT id FROM model_version", () => ({ rows: [{ id: "v2" }] })],
    ]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(x),
    );
    const version = await publishVersion("No explicit executor.", "Owner");
    expect(version.id).toBe("v3");
    expect(withTransaction).toHaveBeenCalledTimes(1);
  });
});
