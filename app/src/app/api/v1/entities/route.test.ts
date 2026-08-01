// @vitest-environment node
import { describe, expect, it } from "vitest";

import { ctx, expectProblem, jsonOf, req } from "@/lib/api/test-utils";
import { firstChaosFault } from "@/lib/chaos/testing";
import type { EntityDetail, GraphNode } from "@/lib/schemas/graph";

import { GET as detail } from "./[id]/route";
import { GET as list } from "./route";

describe("GET /api/v1/entities", () => {
  it("paginates with RFC 5988 Link headers", async () => {
    const res = await list(req("/api/v1/entities?page=1&perPage=10"));
    expect(res.status).toBe(200);
    const body = await jsonOf<GraphNode[]>(res);
    expect(body).toHaveLength(10);
    // Every row carries its violation counts — the column the Entities page renders.
    expect(body.every((n) => n.violations !== undefined)).toBe(true);
    expect(res.headers.get("x-total-count")).toBe("45");
    const link = res.headers.get("link") ?? "";
    expect(link).toContain('rel="next"');
    expect(link).toContain('rel="last"');
    expect(link).not.toContain('rel="prev"');
  });

  it("applies RFC 7644-style filters", async () => {
    const res = await list(req('/api/v1/entities?filter=kind eq "task"'));
    const body = await jsonOf<GraphNode[]>(res);
    expect(body).toHaveLength(4);
    expect(body.every((n) => n.kind === "task")).toBe(true);

    const combined = await list(
      req('/api/v1/entities?filter=kind eq "task" and name co "drink"'),
    );
    expect((await jsonOf<GraphNode[]>(combined)).map((n) => n.id)).toEqual([
      "task-drink",
    ]);
  });

  it("400 problem+json on an unparseable filter", async () => {
    const res = await list(req('/api/v1/entities?filter=kind gt "task"'));
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/invalid-filter",
    );
    expect(body.detail).toContain("Unparseable");
  });

  it("400 problem+json on bad pagination", async () => {
    const res = await list(req("/api/v1/entities?perPage=9999"));
    const problemBody = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/invalid-pagination",
    );
    expect(problemBody.status).toBe(400);
  });

  it("carries a violating entity's counts, and a clean one's zeroes", async () => {
    // seed/data/governance.json: ComponentOwnerShape (violation) fails cmp-deputy.
    const res = await list(req('/api/v1/entities?filter=id eq "cmp-deputy"'));
    const [row] = await jsonOf<GraphNode[]>(res);
    expect(row.violations).toEqual({ violations: 1, warnings: 0 });

    const clean = await list(req('/api/v1/entities?filter=id eq "cmp-square"'));
    const [cleanRow] = await jsonOf<GraphNode[]>(clean);
    expect(cleanRow.violations).toEqual({ violations: 0, warnings: 0 });
  });

  it("chaos-seeded: injects an annotated fault", async () => {
    const res = await firstChaosFault(() => list(req("/api/v1/entities")));
    // THE FAULT, not merely "a header": the seeded sequence's first injection on this
    // path is a validation fault, so the 400 problem document and its `chaos: true`
    // marker are the assertion. `toBeTruthy()` here could not fail — the helper only
    // returns when the header is set.
    expect(res.headers.get("x-chaos")).toBe("validation");
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.chaos).toBe(true);
  });
});

describe("GET /api/v1/entities/{id}", () => {
  it("returns the inspector slice with typed relations", async () => {
    const res = await detail(
      req("/api/v1/entities/cmp-square"),
      ctx({ id: "cmp-square" }),
    );
    const body = await jsonOf<EntityDetail>(res);
    expect(body.entity.name).toBe("Square POS");
    expect(body.kind.stratum).toBe("technology");
    expect(body.relations.length).toBeGreaterThan(0);
    expect(body.relations.every((r) => r.connectorLabel.length > 0)).toBe(true);
    expect(body.terms.map((t) => t.term)).toContain("Cash-up");
    expect(body.violations).toEqual([]);
  });

  it("carries the failing rule's message, path and severity, verbatim", async () => {
    const res = await detail(
      req("/api/v1/entities/cmp-deputy"),
      ctx({ id: "cmp-deputy" }),
    );
    const body = await jsonOf<EntityDetail>(res);
    expect(body.violations).toEqual([
      {
        severity: "violation",
        path: "https://ont.bellbird.coffee/owns",
        message: "Every component must have a domain or an actor accountable for it.",
        sourceShape: "ComponentOwnerShape",
      },
    ]);
  });

  it("404 problem+json for an unknown id", async () => {
    const res = await detail(req("/api/v1/entities/nope"), ctx({ id: "nope" }));
    const problemBody = await expectProblem(
      res,
      404,
      "https://weave.dev/problems/not-found",
    );
    expect(problemBody.status).toBe(404);
  });
});
