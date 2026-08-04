import { z } from "zod";

/**
 * Wire contract for GET /api/v1/axioms/vocabulary (Phase 3b task 3,
 * axioms-and-reasoner.md §19.6). Mirrors `lib/store/ontology.ts`'s
 * `VocabularyAxiom`/`VocabResolution` TypeScript interfaces field-for-field,
 * same convention as `reason.ts`.
 */

export const VocabAxiomTypeSchema = z.enum([
  "inverseOf",
  "disjointWith",
  "functionalProperty",
  "subClassOf",
  "equivalentClass",
]);
export type VocabAxiomType = z.infer<typeof VocabAxiomTypeSchema>;

export const VocabularyAxiomSchema = z.object({
  type: VocabAxiomTypeSchema,
  sIri: z.string(),
  sLabel: z.string(),
  oIri: z.string().nullable(),
  oLabel: z.string().nullable(),
  catches: z.number().int().nonnegative(),
});
export type VocabularyAxiom = z.infer<typeof VocabularyAxiomSchema>;

/** The type/property/entity IRIs a typed vocabulary term can resolve
 *  against — §8.6's three-tier resolution order. */
export const VocabResolutionSchema = z.object({
  types: z.array(z.string()),
  properties: z.array(z.string()),
  entities: z.array(z.string()),
});
export type VocabResolution = z.infer<typeof VocabResolutionSchema>;

export const VocabularyResponseSchema = z.object({
  axioms: z.array(VocabularyAxiomSchema),
  resolution: VocabResolutionSchema,
});
export type VocabularyResponse = z.infer<typeof VocabularyResponseSchema>;
