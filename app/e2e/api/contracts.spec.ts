import { randomUUID } from "node:crypto";

import { expect, test, type APIResponse } from "@playwright/test";

import { parseLinkHeader } from "../../src/lib/api/client";

/*
 * The §8 contracts that openapi.json cannot express. The OpenAPI document is
 * canonical for *bodies* only — .SPEC.md §10 records that the RFC 9457 problem
 * shape, the RFC 5988 Link headers, RFC 7644 filter parsing and Idempotency-Key
 * replay have no machine enforcement. This file is that enforcement.
 *
 * These run against the live stack over HTTP, so they also cover the wiring the
 * unit route tests mock away.
 */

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
      data: { role: "Modeller" },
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
}

test.describe("Idempotency-Key replay", () => {
  /*
   * This scenario mutates seeded state: it changes matty's role and puts it
   * back. It runs serially so a parallel worker cannot read the intermediate
   * value. The key is fresh per run — a fixed key would replay the previous
   * run's stored response and pass without proving anything.
   */
  test.describe.configure({ mode: "serial" });

  const roleOf = async (
    request: { get: (url: string) => Promise<APIResponse> },
    id: string,
  ): Promise<string> => {
    const res = await request.get("/api/v1/members");
    const members = (await res.json()) as Member[];
    return members.find((m) => m.id === id)?.role ?? "";
  };

  test("a replayed key returns the stored response and does not re-apply", async ({
    request,
  }) => {
    const original = await roleOf(request, "matty");
    const key = randomUUID();

    const first = await request.patch("/api/v1/members/matty", {
      headers: { "Idempotency-Key": key },
      data: { role: "Reviewer" },
    });
    expect(first.status()).toBe(200);
    expect(first.headers()["idempotency-replayed"]).toBeUndefined();
    expect((await first.json()) as Member).toMatchObject({ role: "Reviewer" });

    // Same key, DIFFERENT body: the stored response must win and the new role
    // must never land.
    const replay = await request.patch("/api/v1/members/matty", {
      headers: { "Idempotency-Key": key },
      data: { role: "Workspace admin" },
    });
    expect(replay.status()).toBe(200);
    expect(replay.headers()["idempotency-replayed"]).toBe("true");
    expect((await replay.json()) as Member).toMatchObject({ role: "Reviewer" });
    expect(await roleOf(request, "matty")).toBe("Reviewer");

    // Restore, with a fresh key so the write actually applies.
    const restore = await request.patch("/api/v1/members/matty", {
      headers: { "Idempotency-Key": randomUUID() },
      data: { role: original },
    });
    expect(restore.status()).toBe(200);
    expect(await roleOf(request, "matty")).toBe(original);
  });

  test("without a key, each request applies", async ({ request }) => {
    const original = await roleOf(request, "shelley");

    await request.patch("/api/v1/members/shelley", { data: { role: "Reviewer" } });
    expect(await roleOf(request, "shelley")).toBe("Reviewer");

    await request.patch("/api/v1/members/shelley", { data: { role: original } });
    expect(await roleOf(request, "shelley")).toBe(original);
  });
});
