// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import type { VocabularyResponse } from "@/lib/schemas/vocabulary";

const vocabularyAxioms = vi.hoisted(() => vi.fn());
const vocabResolution = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/ontology", () => ({ vocabularyAxioms, vocabResolution }));

import { GET } from "./route";

describe("GET /api/v1/axioms/vocabulary", () => {
  it("returns axioms and the resolution sets, ungated", async () => {
    const axioms: VocabularyResponse["axioms"] = [
      {
        type: "disjointWith",
        sIri: "https://ont.bellbird.coffee/Roastery",
        sLabel: "Roastery",
        oIri: "https://ont.bellbird.coffee/Cafe",
        oLabel: "Cafe",
        catches: 4,
      },
    ];
    const resolution: VocabularyResponse["resolution"] = {
      types: ["https://ont.bellbird.coffee/Roastery"],
      properties: [],
      entities: [],
    };
    vocabularyAxioms.mockResolvedValueOnce(axioms);
    vocabResolution.mockResolvedValueOnce(resolution);

    const res = await GET(req("/api/v1/axioms/vocabulary"));

    const body = await jsonOf<VocabularyResponse>(res);
    expect(body.axioms).toEqual(axioms);
    expect(body.resolution).toEqual(resolution);
  });
});
