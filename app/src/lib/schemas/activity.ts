import { z } from "zod";

export const ProvAgentSchema = z.object({
  initials: z.string(),
  type: z.enum(["Person", "SoftwareAgent"]),
  mcp: z.boolean().optional().describe("External client acting over MCP"),
});

export const ActivityTypeSchema = z.enum([
  "publish",
  "edit",
  "ai",
  "reasoning",
  "term",
  "ingest",
  "member",
  "merge",
  "interview",
]);

/** One PROV-O activity row in the ledger. */
export const ActivitySchema = z.object({
  id: z.string(),
  activity: z.string(),
  type: ActivityTypeSchema,
  agent: z.string(),
  onBehalfOf: z.string().optional().describe("prov:actedOnBehalfOf"),
  when: z.string(),
  date: z.string().describe("ISO date, filterable"),
  day: z.number().int().describe("Index on the 7-day timeline axis"),
  dayFraction: z.number(),
  used: z.array(z.string()).describe("prov:used"),
  generated: z.array(z.string()).describe("prov:generated"),
  revisionOf: z.string().optional().describe("prov:wasRevisionOf"),
  plan: z.string().optional().describe("prov:hadPlan — the prompt the agent followed"),
});
export type Activity = z.infer<typeof ActivitySchema>;

/** Activity page slice (paginated via Link headers). */
export const ActivityResponseSchema = z.object({
  agents: z.record(z.string(), ProvAgentSchema),
  items: z.array(ActivitySchema),
});
export type ActivityResponse = z.infer<typeof ActivityResponseSchema>;
