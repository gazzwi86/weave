// @vitest-environment node
/**
 * DB-free unit tests for `listMembers`/`findMember`/`setMemberRole` — 0%/24%
 * before this file. `recordActivity` and `projectWrite` are mocked (their own
 * tests exist elsewhere); this exercises runSetRole's three failure modes
 * (no-member on lookup, last-owner guard, no-member on the post-write re-read)
 * plus the x-supplied vs opens-its-own-transaction split.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";
import type { Member } from "../schemas/members";

const recordActivity = vi.hoisted(() => vi.fn(() => Promise.resolve({})));
vi.mock("./provenance", () => ({ recordActivity }));

const projectWrite = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("../sparql/sync", () => ({ projectWrite }));

const withTransaction = vi.hoisted(() => vi.fn());
vi.mock("../db/pool", () => ({ getPool: () => ({}), withTransaction }));

const { listMembers, findMember, setMemberRole } = await import("./members");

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

const MEMBER: Member = {
  id: "p1",
  name: "Liam Chapman",
  role: "reader",
  type: "person",
  status: "active",
  lastActive: "Today",
  email: "liam@bellbird.coffee",
} as unknown as Member;

describe("listMembers", () => {
  it("appends pending invitations after real members", async () => {
    const x = fakeExecutor([
      ["SELECT jsonb_strip_nulls", () => ({ rows: [{ member: MEMBER }] })],
      [
        "FROM invitation",
        () => ({ rows: [{ member: { id: "inv1", name: "new@x.com" } }] }),
      ],
    ]);
    const members = await listMembers("liam@bellbird.coffee", x);
    expect(members).toEqual([MEMBER, { id: "inv1", name: "new@x.com" }]);
  });
});

describe("findMember", () => {
  it("returns null when no principal matches", async () => {
    const x = fakeExecutor();
    await expect(findMember("nope", null, x)).resolves.toBeNull();
  });

  it("returns the member row when one matches", async () => {
    const x = fakeExecutor([["SELECT p.type", () => ({ rows: [{ member: MEMBER }] })]]);
    await expect(findMember("p1", "liam@bellbird.coffee", x)).resolves.toEqual(MEMBER);
  });
});

describe("setMemberRole (x supplied — runSetRole directly)", () => {
  it("no-member when the target has no member row at all", async () => {
    const x = fakeExecutor();
    const result = await setMemberRole("gone", "steward", "Owner", null, x);
    expect(result).toEqual({ ok: false, reason: "no-member" });
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("last-owner when the guard's UPDATE matches no row (demoting the last owner)", async () => {
    const x = fakeExecutor([
      [
        "SELECT m.id, m.role",
        () => ({ rows: [{ id: "m1", role: "owner" }], rowCount: 1 }),
      ],
      ["UPDATE member SET role", () => ({ rows: [], rowCount: 0 })],
    ]);
    const result = await setMemberRole("p1", "reader", "Owner", null, x);
    expect(result).toEqual({ ok: false, reason: "last-owner" });
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("no-member when the post-write re-read cannot find the principal (a race)", async () => {
    const x = fakeExecutor([
      [
        "SELECT m.id, m.role",
        () => ({ rows: [{ id: "m1", role: "reader" }], rowCount: 1 }),
      ],
      ["UPDATE member SET role", () => ({ rows: [], rowCount: 1 })],
      ["SELECT p.type", () => ({ rows: [] })],
    ]);
    const result = await setMemberRole("p1", "steward", "Owner", null, x);
    expect(result).toEqual({ ok: false, reason: "no-member" });
    expect(recordActivity).not.toHaveBeenCalled();
  });

  it("ok: writes the role, returns the updated member, and records the before/after activity", async () => {
    const x = fakeExecutor([
      [
        "SELECT m.id, m.role",
        () => ({ rows: [{ id: "m1", role: "reader" }], rowCount: 1 }),
      ],
      ["UPDATE member SET role", () => ({ rows: [], rowCount: 1 })],
      ["SELECT p.type", () => ({ rows: [{ member: MEMBER }] })],
    ]);
    const result = await setMemberRole("p1", "steward", "Owner", null, x);
    expect(result).toEqual({ ok: true, member: MEMBER });
    expect(recordActivity).toHaveBeenCalledWith(
      x,
      expect.objectContaining({
        actorId: "Owner",
        activity: "member",
        target: "urn:weave:principal:p1",
        used: ["member: Liam Chapman (reader)"],
        generated: ["member: Liam Chapman (steward)"],
      }),
    );
    // Runs in the caller's transaction — it must not also refresh the SPARQL cache.
    expect(projectWrite).not.toHaveBeenCalled();
  });
});

describe("setMemberRole (no x — opens its own transaction)", () => {
  it("projects the write once the transaction commits, on success", async () => {
    const x = fakeExecutor([
      [
        "SELECT m.id, m.role",
        () => ({ rows: [{ id: "m1", role: "reader" }], rowCount: 1 }),
      ],
      ["UPDATE member SET role", () => ({ rows: [], rowCount: 1 })],
      ["SELECT p.type", () => ({ rows: [{ member: MEMBER }] })],
    ]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(x),
    );
    const result = await setMemberRole("p1", "steward", "Owner");
    expect(result).toEqual({ ok: true, member: MEMBER });
    expect(projectWrite).toHaveBeenCalledTimes(1);
  });

  it("does not project the write when the guard refuses it", async () => {
    projectWrite.mockClear();
    const x = fakeExecutor([
      [
        "SELECT m.id, m.role",
        () => ({ rows: [{ id: "m1", role: "owner" }], rowCount: 1 }),
      ],
      ["UPDATE member SET role", () => ({ rows: [], rowCount: 0 })],
    ]);
    withTransaction.mockImplementationOnce((fn: (tx: Executor) => Promise<unknown>) =>
      fn(x),
    );
    const result = await setMemberRole("p1", "reader", "Owner");
    expect(result).toEqual({ ok: false, reason: "last-owner" });
    expect(projectWrite).not.toHaveBeenCalled();
  });
});
