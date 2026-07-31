import { z } from "zod";

export const TermStatusSchema = z.enum(["published", "unconfirmed"]);

/** SKOS-flavoured glossary term — separate concept, linked to entities. */
export const TermSchema = z.object({
  term: z.string().describe("skos:prefLabel"),
  definition: z.string().describe("skos:definition"),
  aka: z.array(z.string()).describe("skos:altLabel"),
  broader: z.string().describe("skos:broader term name, empty when none"),
  narrower: z.array(z.string()).describe("skos:narrower term names"),
  related: z.array(z.string()).describe("skos:related term names"),
  entities: z.array(z.string()).describe("Graph node ids this term describes"),
  status: TermStatusSchema,
});
export type Term = z.infer<typeof TermSchema>;

/** Glossary page slice: terms + coverage gaps, both from one dataset. */
export const GlossaryResponseSchema = z.object({
  terms: z.array(TermSchema),
  gaps: z
    .array(z.object({ id: z.string(), name: z.string(), kind: z.string() }))
    .describe("Entities no glossary term describes — the coverage workflow"),
});
export type GlossaryResponse = z.infer<typeof GlossaryResponseSchema>;

/** POST /glossary/terms body — created terms always land `unconfirmed`. */
export const NewTermSchema = z.object({
  term: z.string().min(1),
  definition: z.string().min(1),
  aka: z.array(z.string()).default([]),
  broader: z.string().default(""),
  narrower: z.array(z.string()).default([]),
  related: z.array(z.string()).default([]),
  entities: z.array(z.string()).default([]),
});
export type NewTerm = z.infer<typeof NewTermSchema>;

/** PATCH /glossary/terms/[id] body — every editable field but `term`/`status`. */
export const UpdateTermSchema = z.object({
  definition: z.string().min(1),
  aka: z.array(z.string()).default([]),
  broader: z.string().default(""),
  narrower: z.array(z.string()).default([]),
  related: z.array(z.string()).default([]),
  entities: z.array(z.string()).default([]),
});
export type UpdateTerm = z.infer<typeof UpdateTermSchema>;
