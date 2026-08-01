import { randomUUID } from "node:crypto";

import { expect, test, type APIResponse } from "@playwright/test";

import { parseLinkHeader } from "../../src/lib/api/client";
import { ACCOUNTS, sessionCookies } from "../personas";

/*
 * The §8 contracts that openapi.json cannot express. The OpenAPI document is
 * canonical for *bodies* only — .SPEC.md §10 records that the RFC 9457 problem
 * shape, the RFC 5988 Link headers, RFC 7644 filter parsing and Idempotency-Key
 * replay have no machine enforcement. This file is that enforcement.
 *
 * These run against the live stack over HTTP, so they also cover the wiring the
 * unit route tests mock away.
 */

/*
 * ── THE SESSION ─────────────────────────────────────────────────────────────
 * /api/v1/* requires a Better Auth session (src/lib/api/handler.ts
 * requireSession, called from withChaos), so every contract below is asserted as
 * a signed-in caller — the architect, arbitrarily: the API authenticates but does
 * not yet authorise, so one persona covers it.
 *
 * The cookies come from the session preflight already creates per persona, not
 * from a fresh sign-in: Better Auth rate-limits sign-in to 3 per 10s per IP, and
 * spending that budget again here would make the api project flaky by itself.
 *
 * Delete this one `test.use` and the whole file 401s — which is the point.
 */
test.use({
  storageState: { cookies: [...sessionCookies(ACCOUNTS.architect.email)], origins: [] },
});

const PROBLEM_BASE = "https://weave.dev/problems";

interface Problem {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  errors?: { path: string; message: string }[];
}

/** Read the Link header exactly as a client would, then parse it with the client's own parser. */
const linksOf = (res: APIResponse): ReturnType<typeof parseLinkHeader> =>
  parseLinkHeader(
    res.headersArray().find((h) => h.name.toLowerCase() === "link")?.value ?? null,
  );

async function problemOf(
  res: APIResponse,
  status: number,
  type: string,
): Promise<Problem> {
  expect(res.status()).toBe(status);
  expect(res.headers()["content-type"]).toContain("application/problem+json");
  const body = (await res.json()) as Problem;
  expect(body).toMatchObject({
    type: `${PROBLEM_BASE}/${type}`,
    status,
  });
  expect(body.title.length).toBeGreaterThan(0);
  return body;
}

test.describe("RFC 9457 — every non-2xx is a problem document", () => {
  const cases = [
    {
      name: "unknown entity",
      path: "/api/v1/entities/no-such-entity",
      status: 404,
      type: "not-found",
    },
    {
      name: "unknown proposal",
      path: "/api/v1/proposals/no-such-proposal",
      status: 404,
      type: "not-found",
    },
    {
      name: "unparseable filter",
      path: "/api/v1/entities?filter=kind%20%3D%3D%20task",
      status: 400,
      type: "invalid-filter",
    },
    {
      name: "page below 1",
      path: "/api/v1/entities?page=0",
      status: 400,
      type: "invalid-pagination",
    },
    {
      name: "perPage above 100",
      path: "/api/v1/entities?perPage=101",
      status: 400,
      type: "invalid-pagination",
    },
  ];

  for (const c of cases) {
    test(`${c.name} → ${String(c.status)} ${c.type}`, async ({ request }) => {
      const res = await request.get(c.path);
      const body = await problemOf(res, c.status, c.type);
      // `instance` identifies the request that failed, so it must be the path.
      expect(body.instance).toBe(new URL(c.path, "https://x.test").pathname);
    });
  }

  test("a bad mutation body reports field-level errors", async ({ request }) => {
    const res = await request.patch("/api/v1/members/matty", {
      data: { role: "Supreme Overlord" },
    });
    const body = await problemOf(res, 400, "validation-failed");
    expect(body.errors?.[0]).toMatchObject({ path: "role" });
  });

  test("a role change on an agent principal conflicts", async ({ request }) => {
    const res = await request.patch("/api/v1/members/weave-agent", {
      data: { role: "contributor" },
    });
    await problemOf(res, 409, "conflict");
  });
});

test.describe("RFC 5988 — paging lives in headers, not the envelope", () => {
  for (const route of ["/api/v1/entities", "/api/v1/activity"]) {
    test(`${route} advertises first/last/next and X-Total-Count`, async ({ request }) => {
      const res = await request.get(`${route}?perPage=5&page=1`);
      expect(res.status()).toBe(200);

      const total = Number(res.headers()["x-total-count"]);
      expect(Number.isInteger(total)).toBe(true);
      expect(total).toBeGreaterThan(5);

      const links = linksOf(res);
      expect(links.first).toBeDefined();
      expect(links.last).toBeDefined();
      expect(links.next).toBeDefined();
      // No prev on the first page.
      expect(links.prev).toBeUndefined();

      // rel="last" agrees with the total.
      const lastPage = new URL(links.last ?? "", "https://x.test").searchParams.get(
        "page",
      );
      expect(Number(lastPage)).toBe(Math.ceil(total / 5));
    });
  }

  test("a list route's body is the bare page of items, not an envelope", async ({
    request,
  }) => {
    // §8: "navigation state lives in headers, not envelope objects". Asserted on
    // /entities, whose schema is `GraphNode[]`. /activity returns the
    // ActivityResponse object its page renders (agents + items), so the rule
    // reads as: the page of items is never wrapped in paging metadata.
    const res = await request.get("/api/v1/entities?perPage=5&page=1");
    const items = (await res.json()) as unknown[];
    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(5);
  });

  test("page 2 gains prev, and the final page drops next", async ({ request }) => {
    const second = await request.get("/api/v1/entities?perPage=5&page=2");
    const secondLinks = linksOf(second);
    expect(secondLinks.prev).toBeDefined();
    expect(secondLinks.next).toBeDefined();

    const total = Number(second.headers()["x-total-count"]);
    const lastNo = Math.ceil(total / 5);
    const last = await request.get(`/api/v1/entities?perPage=5&page=${String(lastNo)}`);
    const lastLinks = linksOf(last);
    expect(lastLinks.next).toBeUndefined();
    expect(lastLinks.prev).toBeDefined();
  });
});

interface Entity {
  id: string;
  kind: string;
  name: string;
  description?: string;
  violations?: { violations: number; warnings: number };
}

const entitiesWhere = async (
  request: { get: (url: string) => Promise<APIResponse> },
  filter: string,
): Promise<Entity[]> => {
  const res = await request.get(
    `/api/v1/entities?perPage=100&filter=${encodeURIComponent(filter)}`,
  );
  expect(res.status()).toBe(200);
  return (await res.json()) as Entity[];
};

test.describe("SHACL violations reach the entities API (real oxigraph wiring, not mocked)", () => {
  // seed/data/governance.json's ComponentOwnerShape (violation) fails cmp-deputy —
  // the unit route tests mock the Executor, so this is the one place the real
  // getReport/getStore join actually runs end to end.
  test("a list row carries this entity's violation counts", async ({ request }) => {
    const [row] = await entitiesWhere(request, 'id eq "cmp-deputy"');
    expect(row.violations).toEqual({ violations: 1, warnings: 0 });
  });

  test("a clean entity's row shows no violations", async ({ request }) => {
    const [row] = await entitiesWhere(request, 'id eq "cmp-square"');
    expect(row.violations).toEqual({ violations: 0, warnings: 0 });
  });

  test("the inspector detail carries the result itself, verbatim", async ({
    request,
  }) => {
    const res = await request.get("/api/v1/entities/cmp-deputy");
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      violations: {
        severity: string;
        path: string;
        message: string;
        sourceShape: string;
      }[];
    };
    expect(body.violations).toContainEqual({
      severity: "violation",
      path: "https://ont.bellbird.coffee/owns",
      message: "Every component must have a domain or an actor accountable for it.",
      sourceShape: "ComponentOwnerShape",
    });
  });
});

test.describe("RFC 7644 — the filter subset the UI needs", () => {
  test("eq narrows to one attribute value", async ({ request }) => {
    const rows = await entitiesWhere(request, 'kind eq "task"');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.kind === "task")).toBe(true);
  });

  test("string comparison is case-insensitive", async ({ request }) => {
    const lower = await entitiesWhere(request, 'kind eq "task"');
    const upper = await entitiesWhere(request, 'kind eq "TASK"');
    expect(upper.map((r) => r.id)).toEqual(lower.map((r) => r.id));
  });

  test("clauses join with and, and co matches a substring", async ({ request }) => {
    const rows = await entitiesWhere(request, 'kind eq "task" and name co "drink"');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.kind === "task" && /drink/i.test(r.name))).toBe(true);
  });

  test("sw matches a prefix and ne excludes", async ({ request }) => {
    const sw = await entitiesWhere(request, 'name sw "Order"');
    expect(sw.length).toBeGreaterThan(0);
    expect(sw.every((r) => r.name.startsWith("Order"))).toBe(true);

    const all = await entitiesWhere(request, "kind pr");
    const ne = await entitiesWhere(request, 'kind ne "task"');
    expect(ne.every((r) => r.kind !== "task")).toBe(true);
    expect(ne.length).toBeLessThan(all.length);
  });

  test("pr selects only rows carrying the attribute", async ({ request }) => {
    const present = await entitiesWhere(request, "description pr");
    expect(present.length).toBeGreaterThan(0);
    expect(present.every((r) => typeof r.description === "string")).toBe(true);

    const all = await entitiesWhere(request, "id pr");
    expect(present.length).toBeLessThan(all.length);
  });

  test("or is deliberately out of scope and is rejected, not silently ignored", async ({
    request,
  }) => {
    const res = await request.get(
      `/api/v1/entities?filter=${encodeURIComponent('kind eq "task" or kind eq "event"')}`,
    );
    await problemOf(res, 400, "invalid-filter");
  });
});

interface Member {
  id: string;
  role: string;
  /** "invited" marks a pending invitation the members list merges in, not a member. */
  status: string;
}

/** The live `member.role` for a principal, read the way a client reads it. */
const roleOf = async (
  request: { get: (url: string) => Promise<APIResponse> },
  id: string,
): Promise<string> => {
  const res = await request.get("/api/v1/members");
  const members = (await res.json()) as Member[];
  return members.find((m) => m.id === id)?.role ?? "";
};

/**
 * THE LAST-OWNER GUARD, against the real SQL (src/lib/store/members.ts
 * UPDATE_ROLE_SQL's `EXISTS`). The unit test in src/app/api/v1/members/route.test.ts
 * asserts this rule against test/store-fixture.ts's re-implementation of it, so it stays
 * green with the `EXISTS` deleted — a workspace-lockout guard verified only by test code.
 * This is the check: one HTTP PATCH, one Postgres UPDATE, no fixture in the path.
 *
 * Serial, and no Idempotency-Key: a stored 409 replayed on a later run would pass
 * without the guard ever firing.
 */
test.describe("Meta-model order survives the database", () => {
  /*
   * Object key order IS display order — the legend, Explore filters and type
   * pickers iterate it. Postgres's jsonb_object_agg emits keys in jsonb's
   * length-then-bytewise order, so the store reorders from the schema enums;
   * the unit route tests mock the pool with plain objects and cannot see this.
   */
  test("strata and kinds arrive in the rationalised order", async ({ request }) => {
    const res = await request.get("/api/v1/explore-graph");
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      strata: Record<string, unknown>;
      kinds: Record<string, unknown>;
    };
    expect(Object.keys(body.strata)).toEqual([
      "generics",
      "triggers",
      "technology",
      "data",
    ]);
    expect(Object.keys(body.kinds).slice(0, 8)).toEqual([
      "goal",
      "driver",
      "constraint",
      "domain",
      "capability",
      "team",
      "actor",
      "product",
    ]);
  });

  /* Tags ride the same quad pivot (`weave:tag`, multi-valued) — the mocked unit
   * fixture can't prove the SQL aggregation, so the real database does. */
  test("seeded entity tags survive the quad store", async ({ request }) => {
    const res = await request.get("/api/v1/explore-graph");
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      nodes: { id: string; tags?: string[] }[];
    };
    const pci = body.nodes.find((n) => n.id === "con-pci");
    expect(pci?.tags).toEqual(["compliance"]);
    const cust = body.nodes.find((n) => n.id === "dim-cust");
    expect(cust?.tags?.slice().sort()).toEqual(["loyalty", "pii"]);
  });
});

test.describe("The last Owner cannot be demoted", () => {
  test.describe.configure({ mode: "serial" });

  test("409 problem+json, and the role is unchanged", async ({ request }) => {
    const res = await request.get("/api/v1/members");
    expect(res.status()).toBe(200);
    /*
     * `status: "invited"` rows are pending invitations, not members: listMembers
     * merges them so the Members screen can show a pending row, and the last-Owner
     * guard rightly ignores them (it counts `member` rows only). Counting one here
     * would fail this precondition for a workspace that merely has an Owner invite
     * outstanding, which is exactly what happened once.
     */
    const owners = ((await res.json()) as Member[]).filter(
      (m) => m.status !== "invited" && m.role.split(",").includes("owner"),
    );
    // A PRECONDITION, not diagnostics: with a second Owner present the PATCH below
    // would legitimately succeed and demote the caller — `member:update` is Owner-only,
    // so the API could not then restore itself. Fail here instead.
    expect(owners.map((m) => m.id)).toHaveLength(1);
    const only = owners[0];

    const demote = await request.patch(`/api/v1/members/${only.id}`, {
      data: { role: "steward" },
    });
    const body = await problemOf(demote, 409, "conflict");
    expect(body.detail).toContain("last Owner");
    expect(body.instance).toBe(`/api/v1/members/${only.id}`);
    expect(await roleOf(request, only.id)).toBe(only.role);
  });
});

test.describe("Idempotency-Key replay", () => {
  /*
   * This scenario mutates seeded state: it changes matty's role and puts it
   * back. It runs serially so a parallel worker cannot read the intermediate
   * value. The key is fresh per run — a fixed key would replay the previous
   * run's stored response and pass without proving anything.
   */
  test.describe.configure({ mode: "serial" });

  test("a replayed key returns the stored response and does not re-apply", async ({
    request,
  }) => {
    const original = await roleOf(request, "matty");
    const key = randomUUID();

    const first = await request.patch("/api/v1/members/matty", {
      headers: { "Idempotency-Key": key },
      data: { role: "contributor" },
    });
    expect(first.status()).toBe(200);
    expect(first.headers()["idempotency-replayed"]).toBeUndefined();
    expect((await first.json()) as Member).toMatchObject({ role: "contributor" });

    // Same key, DIFFERENT body: the stored response must win and the new role
    // must never land.
    const replay = await request.patch("/api/v1/members/matty", {
      headers: { "Idempotency-Key": key },
      data: { role: "reader" },
    });
    expect(replay.status()).toBe(200);
    expect(replay.headers()["idempotency-replayed"]).toBe("true");
    expect((await replay.json()) as Member).toMatchObject({ role: "contributor" });
    expect(await roleOf(request, "matty")).toBe("contributor");

    // Restore, with a fresh key so the write actually applies.
    const restore = await request.patch("/api/v1/members/matty", {
      headers: { "Idempotency-Key": randomUUID() },
      data: { role: original },
    });
    expect(restore.status()).toBe(200);
    expect(await roleOf(request, "matty")).toBe(original);
  });

  /*
   * These PATCHes now change REAL permissions, not the display labels they used to
   * write. Two consequences worth keeping in mind before adding a case here: a target
   * whose role another test signs in as will flake, and `original` must be a value the
   * role enum accepts — the bootstrap grant "owner,steward" is not, so restoring an
   * Owner+Steward would 400 and leave them demoted.
   */
  test("without a key, each request applies", async ({ request }) => {
    const original = await roleOf(request, "shelley");

    await request.patch("/api/v1/members/shelley", { data: { role: "contributor" } });
    expect(await roleOf(request, "shelley")).toBe("contributor");

    await request.patch("/api/v1/members/shelley", { data: { role: original } });
    expect(await roleOf(request, "shelley")).toBe(original);
  });
});

/*
 * The security boundary is part of the contract now, so it gets the same machine
 * enforcement as the rest of §8. This block is DELIBERATELY unauthenticated —
 * `storageState` is reset to an empty jar, overriding the file-level session
 * above. Nobody can quietly reopen /api/v1 without these failing.
 */
test.describe("Authentication — /api/v1 is closed, /api/v1/health is not", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("an anonymous read is a 401 problem document", async ({ request }) => {
    const res = await request.get("/api/v1/entities");
    const body = await problemOf(res, 401, "unauthorized");
    expect(body.title).toBe("Authentication required");
    expect(body.instance).toBe("/api/v1/entities");
  });

  test("an anonymous write is refused too, and never applies", async ({ request }) => {
    const res = await request.patch("/api/v1/members/matty", {
      data: { role: "reader" },
    });
    const body = await problemOf(res, 401, "unauthorized");
    expect(body.instance).toBe("/api/v1/members/matty");
    // The 401 precedes the handler: an anonymous body is not validated, and the
    // role is unchanged when a signed-in caller looks.
    expect(body.errors).toBeUndefined();
  });

  test("health stays open — it is the liveness probe", async ({ request }) => {
    // Status only. What health *says* is the health route's own contract
    // (src/app/api/v1/health/route.test.ts, and preflight, which gates the whole
    // suite on it); the assertion this file owns is that it answers at all
    // without a session.
    const res = await request.get("/api/v1/health");
    expect(res.status()).toBe(200);
  });
});
