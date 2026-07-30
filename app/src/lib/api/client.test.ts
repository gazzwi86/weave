// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import { api, ApiError, parseLinkHeader, toProblem } from "./client";

describe("parseLinkHeader", () => {
  it("parses RFC 5988 rels", () => {
    const links = parseLinkHeader(
      '</api/v1/entities?page=1>; rel="first", </api/v1/entities?page=2>; rel="next", </api/v1/entities?page=3>; rel="last"',
    );
    expect(links.next).toBe("/api/v1/entities?page=2");
    expect(links.first).toBe("/api/v1/entities?page=1");
    expect(links.prev).toBeUndefined();
  });

  it("handles a missing header", () => {
    expect(parseLinkHeader(null)).toEqual({});
  });
});

describe("api()", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns data + pagination metadata", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        Response.json([{ id: "x" }], {
          headers: { Link: '</next>; rel="next"', "X-Total-Count": "43" },
        }),
      ),
    );
    const result = await api<{ id: string }[]>("/api/v1/entities");
    expect(result.data).toEqual([{ id: "x" }]);
    expect(result.links.next).toBe("/next");
    expect(result.total).toBe(43);
  });

  it("throws a typed ApiError carrying the parsed problem", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        Response.json(
          {
            type: "https://weave.dev/problems/not-found",
            title: "Resource not found",
            status: 404,
            chaos: false,
          },
          { status: 404, headers: { "content-type": "application/problem+json" } },
        ),
      ),
    );
    const err = await api("/api/v1/entities/nope").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.status).toBe(404);
    expect(apiErr.problem.type).toBe("https://weave.dev/problems/not-found");
    expect(apiErr.isChaos).toBe(false);
  });
});

describe("toProblem", () => {
  it("passes an ApiError's own problem through untouched", () => {
    const problem = { type: "about:blank", title: "Nope", status: 403 };
    expect(toProblem(new ApiError(problem))).toBe(problem);
  });

  it("wraps a plain Error and a non-Error as an RFC 9457 shape", () => {
    expect(toProblem(new Error("network down")).detail).toBe("network down");
    expect(toProblem("boom")).toMatchObject({ status: 0, detail: "boom" });
  });
});
