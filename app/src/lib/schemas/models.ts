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
  /** Options measured (0033) below the recommended model floor (~35B
   * parameters) — Settings shows a quiet note when `selected` is one of
   * these. A model this app never measured a size for is never in here:
   * silence, not a guess. */
  belowFloorOptions: z.array(z.string()),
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
 *
 * There is no cap here (0029): a monthly budget cap and hard stop used to live
 * on this slice, but `provider_model` ships with every price NULL, so spend
 * was always $0.00 against any cap — enforcement that could never fire. Spend
 * is still worth showing; it is just not worth gating on.
 */
export const ModelsConfigSchema = z.object({
  providers: z.array(AiProviderSchema),
  tiers: z.object({ high: TierSchema, fast: TierSchema }),
  prices: z.array(ModelPriceSchema),
  /** This calendar month's SUM over the `ai_call` ledger. */
  spendUsd: z.number(),
  usage30d: z.object({
    model: z.array(UsageRowSchema),
    provider: z.array(UsageRowSchema),
    tier: z.array(UsageRowSchema),
  }),
});
export type ModelsConfig = z.infer<typeof ModelsConfigSchema>;
