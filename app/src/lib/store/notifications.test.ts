// @vitest-environment node
/**
 * DB-free unit tests for `createNotification` — the shared write path every
 * notification-firing store function (proposals.ts, merge.ts, versions.ts) calls.
 * `x` is a fake `Executor` matched by SQL substring, same pattern as
 * proposals-stage.test.ts.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { createNotification, type NewNotification } from "./notifications";

const INPUT: NewNotification = {
  category: "approval",
  title: "Your change was accepted",
  body: "Rod Sampera accepted it.",
  context: "Versions",
  when: "Just now",
  link: { section: "constitution", sub: "versions" },
};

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

describe("createNotification", () => {
  it("inserts when the recipient has no saved preference (default-on)", async () => {
    const x = fakeExecutor([["SELECT np.enabled", () => ({ rows: [] })]]);
    await createNotification("Priya Osei", "proposal-reviews", INPUT, x);
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [string][];
    expect(calls.some(([sql]) => sql.includes("INSERT INTO notification"))).toBe(true);
  });

  it("inserts when the recipient's preference is explicitly enabled", async () => {
    const x = fakeExecutor([
      ["SELECT np.enabled", () => ({ rows: [{ enabled: true }] })],
    ]);
    await createNotification("Priya Osei", "proposal-reviews", INPUT, x);
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [string][];
    expect(calls.some(([sql]) => sql.includes("INSERT INTO notification"))).toBe(true);
  });

  it("skips the insert when the recipient turned this preference off", async () => {
    const x = fakeExecutor([
      ["SELECT np.enabled", () => ({ rows: [{ enabled: false }] })],
    ]);
    await createNotification("Priya Osei", "proposal-reviews", INPUT, x);
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [string][];
    expect(calls.some(([sql]) => sql.includes("INSERT INTO notification"))).toBe(false);
  });

  it("looks the preference up by recipient name and pref id", async () => {
    const x = fakeExecutor([["SELECT np.enabled", () => ({ rows: [] })]]);
    await createNotification("Priya Osei", "version-published", INPUT, x);
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    const [, params] = calls.find(([sql]) => sql.includes("SELECT np.enabled")) ?? [
      "",
      [],
    ];
    expect(params).toEqual(["Priya Osei", "version-published"]);
  });
});
