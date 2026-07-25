import { z } from "zod";

export const IntegrationSchema = z.object({
  name: z.string(),
  category: z.string(),
  monogram: z.string(),
  color: z.string(),
  status: z.enum(["connected", "error", "available"]),
  lastSync: z.string().optional(),
  host: z.string().optional(),
  description: z.string(),
});
export type Integration = z.infer<typeof IntegrationSchema>;

/** Integrations page slice; ingestSources also drives Import's "scan a system". */
export const IntegrationsResponseSchema = z.object({
  integrations: z.array(IntegrationSchema),
  ingestSources: z.array(z.string()),
});
export type IntegrationsResponse = z.infer<typeof IntegrationsResponseSchema>;
