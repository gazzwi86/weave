// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";

import { DEFAULT_ROLE, ensureMembership, FOUNDER_ROLE } from "./bootstrap";

/*
 * `pnpm quality` runs with no DATABASE_URL, so the Executor is a stub that answers each
 * statement from a tiny in-memory world. That is enough for what is worth checking here
 * — WHICH role the bootstrap decides on, and whether it writes at all — because the SQL
 * itself is exercised for real by `pnpm seed` and by the sign-up path in `pnpm e2e`.
 */
interface World {
  members: { id: string; userId: string; role: string }[];
  organizations: string[];
}

function fakeExecutor(world: World): { x: Executor; statements: string[] } {
  const statements: string[] = [];
  const rows = (r: unknown[]) => ({ rows: r, rowCount: r.length }) as never;
  const x: Executor = {
    query: (sql: string, params: readonly unknown[] = []) => {
      statements.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
      if (sql.includes("SELECT id, role FROM member")) {
        return Promise.resolve(rows(world.members.filter((m) => m.userId === params[0])));
      }
      if (sql.includes("SELECT 1 FROM member")) {
        return Promise.resolve(
          rows(world.members.filter((m) => m.role.split(",").includes("owner"))),
        );
      }
      if (sql.includes("INSERT INTO organization")) {
        // The statement is a no-op when a row already exists; the stub says the same.
        if (world.organizations.length === 0) world.organizations.push("org-1");
        return Promise.resolve(rows([]));
      }
      if (sql.includes("SELECT id FROM organization")) {
        return Promise.resolve(rows(world.organizations.map((id) => ({ id }))));
      }
      if (sql.includes("INSERT INTO member")) {
        world.members.push({
          id: params[0] as string,
          userId: params[2] as string,
          role: params[3] as string,
        });
        return Promise.resolve(rows([]));
      }
      if (sql.includes("UPDATE member")) {
        const target = world.members.find((m) => m.id === params[0]);
        if (target) target.role = params[1] as string;
        return Promise.resolve(rows([]));
      }
      return Promise.resolve(rows([])); // pg_advisory_xact_lock
    },
  };
  return { x, statements };
}

const empty = (): World => ({ members: [], organizations: [] });

describe("ensureMembership", () => {
  it("makes the first user Owner — alone — and creates the organization", async () => {
    const world = empty();
    const { x } = fakeExecutor(world);

    expect(await ensureMembership(x, "u1")).toBe(FOUNDER_ROLE);
    expect(world.organizations).toEqual(["org-1"]);
    // `owner` and NOT `"owner,steward"`: the pair carried no extra capability under the
    // rank and was not a value MemberRoleSchema could put back once edited away.
    expect(world.members).toEqual([
      { id: expect.any(String) as string, userId: "u1", role: "owner" },
    ]);
  });

  it("still counts a legacy comma grant as an owner, so it cannot re-found", async () => {
    // A database bootstrapped before 2026-07-30 holds "owner,steward". The next sign-up
    // must land `reader`, not FOUNDER_ROLE — the ownerless test below is the only case
    // that may promote.
    const world: World = {
      members: [{ id: "m1", userId: "u1", role: "owner,steward" }],
      organizations: ["org-1"],
    };
    const { x } = fakeExecutor(world);

    expect(await ensureMembership(x, "u2")).toBe(DEFAULT_ROLE);
  });

  it("makes everyone after them a Reader — least privilege, promoted by an Owner", async () => {
    const world = empty();
    const { x } = fakeExecutor(world);
    await ensureMembership(x, "u1");

    expect(await ensureMembership(x, "u2")).toBe(DEFAULT_ROLE);
    expect(world.organizations).toHaveLength(1); // one organization per deployment
  });

  it("takes the ownerless case seriously — a second user is founder if the first is gone", async () => {
    const world: World = { members: [], organizations: ["org-1"] };
    const { x } = fakeExecutor(world);

    expect(await ensureMembership(x, "u2")).toBe(FOUNDER_ROLE);
  });

  it("honours an explicit role — the seeded personas", async () => {
    const world = empty();
    const { x } = fakeExecutor(world);

    expect(await ensureMembership(x, "u1", "steward")).toBe("steward");
    expect(world.members[0].role).toBe("steward");
  });

  it("leaves an existing membership alone when no role is asked for", async () => {
    const world = empty();
    const { x, statements } = fakeExecutor(world);
    await ensureMembership(x, "u1", "contributor");
    const before = statements.length;

    expect(await ensureMembership(x, "u1")).toBe("contributor");
    expect(statements.slice(before)).toEqual(["SELECT id,"]); // read only, no write
  });

  it("corrects an existing membership to an explicit role — the seed is authoritative", async () => {
    const world = empty();
    const { x, statements } = fakeExecutor(world);
    await ensureMembership(x, "u1", "reader");

    expect(await ensureMembership(x, "u1", "steward")).toBe("steward");
    expect(world.members[0].role).toBe("steward");
    expect(statements).toContain("UPDATE member");
  });
});
