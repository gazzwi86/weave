// @vitest-environment node
/**
 * DB-free unit tests for the settings slices — 0%/27% before this file, nothing
 * exercises the real Postgres-backed implementation (routes run against the
 * store-fixture). Covers the branches with real logic: markNotificationRead's
 * found-vs-not-found fallback query, and workspaceSlice's bootstrap guard +
 * metadata parsing/defaults.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import {
  markNotificationRead,
  notificationPreferencesSlice,
  setNotificationPreference,
  updateWorkspace,
  workspaceSlice,
} from "./settings";

type Handler = (params: readonly unknown[]) => { rows: unknown[]; rowCount?: number };

function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return Promise.resolve(handler(params));
    }
    return Promise.resolve({ rows: [], rowCount: 0 });
  });
  return { query } as unknown as Executor;
}

describe("markNotificationRead", () => {
  it("true when the insert lands a fresh read row", async () => {
    const x = fakeExecutor([
      ["INSERT INTO notification_read", () => ({ rows: [{ notification_id: "n1" }] })],
    ]);
    await expect(markNotificationRead("n1", "m1", x)).resolves.toBe(true);
  });

  it("true on a re-mark (ON CONFLICT DO NOTHING returns no row) when the notification exists", async () => {
    const x = fakeExecutor([
      ["INSERT INTO notification_read", () => ({ rows: [] })],
      ["SELECT id FROM notification WHERE id", () => ({ rows: [{ id: "n1" }] })],
    ]);
    await expect(markNotificationRead("n1", "m1", x)).resolves.toBe(true);
  });

  it("false when there is no such notification at all", async () => {
    const x = fakeExecutor([
      ["INSERT INTO notification_read", () => ({ rows: [] })],
      ["SELECT id FROM notification WHERE id", () => ({ rows: [] })],
    ]);
    await expect(markNotificationRead("gone", "m1", x)).resolves.toBe(false);
  });
});

describe("workspaceSlice", () => {
  it("throws when the bootstrap hook has not run yet (no organization row)", async () => {
    const x = fakeExecutor();
    await expect(workspaceSlice(x)).rejects.toThrow(/bootstrap hook has not run/);
  });

  it("defaults description and region when metadata is null", async () => {
    const x = fakeExecutor([
      [
        "FROM organization",
        () => ({ rows: [{ name: "Bellbird", metadata: null }], rowCount: 1 }),
      ],
    ]);
    await expect(workspaceSlice(x)).resolves.toEqual({
      name: "Bellbird",
      description: "",
      region: "Australia (ap-southeast-2)",
    });
  });

  it("parses stored metadata and defaults only the missing keys", async () => {
    const x = fakeExecutor([
      [
        "FROM organization",
        () => ({
          rows: [
            { name: "Bellbird", metadata: JSON.stringify({ description: "Coffee co." }) },
          ],
          rowCount: 1,
        }),
      ],
    ]);
    await expect(workspaceSlice(x)).resolves.toEqual({
      name: "Bellbird",
      description: "Coffee co.",
      region: "Australia (ap-southeast-2)",
    });
  });
});

describe("updateWorkspace", () => {
  it("writes name + metadata and echoes back what was asked", async () => {
    const x = fakeExecutor();
    const next = { name: "New name", description: "d", region: "r" };
    await expect(updateWorkspace(next, x)).resolves.toBe(next);
    const [sql, params] = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(sql).toContain("UPDATE organization");
    expect(params).toEqual([
      "New name",
      JSON.stringify({ description: "d", region: "r" }),
    ]);
  });
});

describe("notification preferences", () => {
  it("reads the sparse override map", async () => {
    const x = fakeExecutor([
      ["FROM notification_preference", () => ({ rows: [{ prefs: { digest: false } }] })],
    ]);
    await expect(notificationPreferencesSlice("u1", x)).resolves.toEqual({
      digest: false,
    });
  });

  it("setNotificationPreference upserts then returns the full map", async () => {
    const x = fakeExecutor([
      ["FROM notification_preference", () => ({ rows: [{ prefs: { digest: true } }] })],
    ]);
    await expect(setNotificationPreference("u1", "digest", true, x)).resolves.toEqual({
      digest: true,
    });
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    expect(calls[0][0]).toContain("INSERT INTO notification_preference");
    expect(calls[0][1]).toEqual(["u1", "digest", true]);
  });
});
