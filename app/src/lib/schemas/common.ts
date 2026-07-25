import { z } from "zod";

/**
 * RFC 9457 problem details. Every non-2xx response from the BFF is one of
 * these, with `content-type: application/problem+json`.
 */
export const ProblemSchema = z.object({
  type: z
    .string()
    .describe("URI identifying the problem type (see error catalogue in .SPEC.md)"),
  title: z.string().describe("Human-readable summary, stable per type"),
  status: z.number().int().describe("HTTP status code"),
  detail: z.string().optional().describe("Occurrence-specific explanation"),
  instance: z.string().optional().describe("URI of the request that raised the problem"),
  errors: z
    .array(z.object({ path: z.string(), message: z.string() }))
    .optional()
    .describe("Field-level validation errors (extension member)"),
  chaos: z
    .boolean()
    .optional()
    .describe(
      "True when the fault was injected by the chaos middleware (extension member)",
    ),
});
export type Problem = z.infer<typeof ProblemSchema>;

/** Query params for RFC 5988 Link-header pagination. */
export const PageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  perPage: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQuery = z.infer<typeof PageQuerySchema>;
