import { withChaos } from "@/lib/chaos";
import type { VocabularyResponse } from "@/lib/schemas/vocabulary";
import { vocabResolution, vocabularyAxioms } from "@/lib/store/ontology";

/**
 * GET /api/v1/axioms/vocabulary — OWL vocabulary axioms rendered as
 * sentences (Phase 3b task 3, axioms-and-reasoner.md §19.6), plus the
 * `resolution` block the Vocabulary panel's live enforceability check
 * (§8.6's type → property → entity order) runs against. Ungated, same as
 * GET /api/v1/axioms: every role reads everything.
 */
export const GET = withChaos(async (): Promise<Response> => {
  const [axioms, resolution] = await Promise.all([vocabularyAxioms(), vocabResolution()]);
  const body: VocabularyResponse = { axioms, resolution };
  return Response.json(body);
});
