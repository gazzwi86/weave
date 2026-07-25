import { z } from "zod";

export const AiProviderSchema = z.object({
  name: z.string(),
  status: z.enum(["connected", "invalid-key", "available"]),
  latencyMs: z.number().int().optional(),
  host: z.string().optional(),
  baseUrl: z
    .string()
    .optional()
    .describe("Gateways/local providers route via a base URL"),
});

const TierSchema = z.object({
  selected: z.string(),
  options: z
    .array(z.string())
    .describe("Validated allow-list — unknown models halt the run"),
  hint: z.string(),
});

const UsageRowSchema = z.object({
  group: z.string(),
  tokens: z.number().int(),
  runs: z.number().int(),
});

/** Models & AI + Billing slice. KPI totals are SUMS of usage rows — derive, never hardcode. */
export const ModelsConfigSchema = z.object({
  providers: z.array(AiProviderSchema),
  tiers: z.object({ high: TierSchema, fast: TierSchema }),
  budget: z.object({
    monthlyCapUsd: z.number(),
    spendUsd: z.number(),
    alertAtPct: z.number(),
    hardStop: z.boolean(),
    resetsOn: z.string(),
  }),
  usage30d: z.object({
    engine: z.array(UsageRowSchema),
    user: z.array(UsageRowSchema),
    activity: z.array(UsageRowSchema),
  }),
});
export type ModelsConfig = z.infer<typeof ModelsConfigSchema>;
