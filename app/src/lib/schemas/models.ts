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
  selected: z
    .string()
    .nullable()
    .describe("Null while no connected provider offers a model"),
  options: z
    .array(z.string())
    .describe("The union of connected providers' model catalogues (0021)"),
  hint: z.string(),
});

/** POST /api/v1/models-config/tiers — persist the tier pickers. */
export const SetTiersRequestSchema = z.object({
  high: z.string().min(1),
  fast: z.string().min(1),
});
export type SetTiersRequest = z.infer<typeof SetTiersRequestSchema>;

const UsageRowSchema = z.object({
  group: z.string(),
  tokens: z.number().int(),
  runs: z.number().int(),
});

/** Price per MILLION tokens. Null is unpriced, and unpriced is free (0022). */
const ModelPriceSchema = z.object({
  provider: z.string(),
  model: z.string(),
  inputUsdPerMTok: z.number().nullable(),
  outputUsdPerMTok: z.number().nullable(),
});

/** POST /api/v1/models-config/budget — the budget policy, never the spend. */
export const SetBudgetRequestSchema = z
  .object({
    enabled: z.boolean(),
    monthlyCapUsd: z
      .number()
      .positive()
      .nullable()
      .describe("Null only while disabled — mirrors ai_budget's CHECK (0022)"),
    alertAtPct: z.number().gt(0).max(100),
    hardStop: z.boolean(),
  })
  .refine((b) => !b.enabled || b.monthlyCapUsd !== null, {
    path: ["monthlyCapUsd"],
    message: "A cap is required while budgeting is enabled.",
  });
export type SetBudgetRequest = z.infer<typeof SetBudgetRequestSchema>;

/** POST /api/v1/models-config/prices — blank price means NULL means free. */
export const SetPricesRequestSchema = z.object({
  prices: z.array(
    z.object({
      provider: z.string().min(1),
      model: z.string().min(1),
      inputUsdPerMTok: z.number().nonnegative().nullable(),
      outputUsdPerMTok: z.number().nonnegative().nullable(),
    }),
  ),
});
export type SetPricesRequest = z.infer<typeof SetPricesRequestSchema>;

/**
 * Models & AI + Billing slice. Every number here is DERIVED (0022): `spendUsd`
 * is a SUM over the `ai_call` ledger for the current calendar month, and the
 * usage rollups are the same ledger grouped three ways. The ledger records what
 * `complete()` calls, so the dimensions are the ones it actually knows —
 * model, provider, tier — not a per-user or per-feature attribution nothing
 * measures.
 */
export const ModelsConfigSchema = z.object({
  providers: z.array(AiProviderSchema),
  tiers: z.object({ high: TierSchema, fast: TierSchema }),
  prices: z.array(ModelPriceSchema),
  budget: z.object({
    enabled: z.boolean(),
    monthlyCapUsd: z.number().nullable(),
    spendUsd: z.number(),
    alertAtPct: z.number(),
    hardStop: z.boolean(),
    resetsOn: z.string().describe("Derived label for the next month boundary"),
  }),
  usage30d: z.object({
    model: z.array(UsageRowSchema),
    provider: z.array(UsageRowSchema),
    tier: z.array(UsageRowSchema),
  }),
});
export type ModelsConfig = z.infer<typeof ModelsConfigSchema>;
