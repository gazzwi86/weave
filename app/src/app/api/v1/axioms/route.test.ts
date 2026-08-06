// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import type { AxiomsResponse } from "@/lib/schemas/reason";

const listAxioms = vi.hoisted(() => vi.fn());
vi.mock("@/lib/reason/store", () => ({ listAxioms }));

import { GET } from "./route";

describe("GET /api/v1/axioms", () => {
  it("lists axioms, ungated", async () => {
    const axioms: AxiomsResponse["axioms"] = [
      {
        iri: "urn:weave:axiom:1",
        kind: "check",
        label: "example",
        graph: "urn:weave:policy:core",
        enabled: true,
        severity: "blocking",
        source: null,
        quote: null,
        bodyHash: null,
      },
    ];
    listAxioms.mockResolvedValueOnce(axioms);
    const res = await GET(req("/api/v1/axioms"));
    expect(listAxioms).toHaveBeenCalledWith({ kind: undefined, enabled: undefined });
    const body = await jsonOf<AxiomsResponse>(res);
    expect(body.axioms).toEqual(axioms);
  });

  it("forwards kind and enabled query params", async () => {
    listAxioms.mockResolvedValueOnce([]);
    await GET(req("/api/v1/axioms?kind=derivation&enabled=true"));
    expect(listAxioms).toHaveBeenCalledWith({ kind: "derivation", enabled: true });
  });

  it("drops an unrecognised kind rather than erroring", async () => {
    listAxioms.mockResolvedValueOnce([]);
    await GET(req("/api/v1/axioms?kind=not-a-kind"));
    expect(listAxioms).toHaveBeenCalledWith({ kind: undefined, enabled: undefined });
  });
});
