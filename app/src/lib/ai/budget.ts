/**
 * The ledger side of `complete()` (0022, attribution added 0029). One job:
 * record what a call cost and WHO it was for, after the call returns.
 *
 * Prices are per MILLION tokens and live on `provider_model`, NULLABLE. NULL is
 * unpriced and unpriced is FREE, so an all-Ollama deployment adds 0.00 to every
 * call. All of the arithmetic stays in Postgres `numeric` — money in a float is
 * a rounding bug with a due date.
 *
 * Enforcement (a monthly cap, an alert threshold, a hard stop) lived here until
 * 0029 and never fired: `provider_model` ships with every price NULL, so spend
 * was always $0.00 against any cap. It is gone rather than fixed — the ledger
 * (this file) is the real, useful part; a cap nothing can trip is not.
 */
import { getPool, type Executor } from "../db/pool";
import type { AgentPrincipal } from "../mcp/tokens";

// Cost is FROZEN here from the prices in force. A model nobody priced
// contributes 0 — the COALESCEs are the whole of "unpriced means free".
//
// `surface` and the `principal_*` columns are attribution, not enforcement
// (0029): which run this call belongs to, and which human or agent token
// asked for it. All four are nullable — a call with no caller in scope (a
// script, a test) still gets a ledger row, just an unattributed one.
const RECORD_SQL = `
  INSERT INTO ai_call (
    provider, model, tier, input_tokens, output_tokens, cost_usd,
    surface, principal_user_id, principal_token_id, principal_label
  )
  VALUES ($1, $2, $3, $4::int, $5::int, COALESCE((
    SELECT (($4::int)::numeric * COALESCE(input_usd_per_mtok, 0)
          + ($5::int)::numeric * COALESCE(output_usd_per_mtok, 0)) / 1000000
    FROM provider_model WHERE provider = $1 AND model = $2), 0),
    $6, $7, $8, $9)`;

export interface CallRecord {
  provider: string;
  model: string;
  tier: "high" | "fast";
  inputTokens: number;
  outputTokens: number;
  /** Which run this call belongs to, e.g. "insights.suggest", "ask". Null when unknown. */
  surface: string | null;
  /** Who asked for the call — a human session, a minted agent token, or the system agent. */
  principal: AgentPrincipal | null;
}

/** Writes one ledger row: cost frozen from the current price, plus attribution. */
export async function recordCall(
  call: CallRecord,
  x: Executor = getPool(),
): Promise<void> {
  await x.query(RECORD_SQL, [
    call.provider,
    call.model,
    call.tier,
    call.inputTokens,
    call.outputTokens,
    call.surface,
    call.principal?.userId ?? null,
    call.principal?.tokenId ?? null,
    call.principal?.label ?? null,
  ]);
}
