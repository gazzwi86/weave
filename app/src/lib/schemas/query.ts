import { z } from "zod";

/**
 * POST /api/v1/query — the §5 "SPARQL escape hatch for experts", executed on the
 * READ-ONLY path (`src/lib/sparql/store.ts`). NL→SPARQL generation is a separate,
 * later surface; this endpoint takes the query the caller already has.
 */
export const QueryRequestSchema = z.object({
  sparql: z
    .string()
    .min(1)
    .max(4000)
    .describe(
      "SELECT / ASK / CONSTRUCT / DESCRIBE only — an update string is rejected before it reaches the store",
    ),
});
export type QueryRequest = z.infer<typeof QueryRequestSchema>;

export const QueryFormSchema = z.enum(["SELECT", "ASK", "CONSTRUCT", "DESCRIBE"]);
export type QueryForm = z.infer<typeof QueryFormSchema>;

const TripleSchema = z.object({
  s: z.string(),
  p: z.string(),
  o: z.string(),
});

/**
 * One flat shape rather than a discriminated union: `form` says which members are
 * populated, and a flat object is what the OpenAPI generator renders legibly.
 * SELECT → vars+rows, ASK → boolean, CONSTRUCT/DESCRIBE → triples.
 */
export const QueryResponseSchema = z.object({
  form: QueryFormSchema,
  tookMs: z.number().int(),
  vars: z.array(z.string()).optional().describe("SELECT: bound variable names"),
  rows: z
    .array(z.record(z.string(), z.string()))
    .optional()
    .describe("SELECT: variable → lexical value; an unbound variable is absent"),
  boolean: z.boolean().optional().describe("ASK: the answer"),
  triples: z.array(TripleSchema).optional().describe("CONSTRUCT/DESCRIBE: the graph"),
  truncated: z.boolean().describe("true when the result was cut at the row cap"),
});
export type QueryResponse = z.infer<typeof QueryResponseSchema>;
