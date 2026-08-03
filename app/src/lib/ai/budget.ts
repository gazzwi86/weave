/**
 * The money side of `complete()` (0022). Two jobs, both about the SAME ledger:
 * refuse or warn BEFORE a call, and record the call after it.
 *
 * Spend is never stored. `ai_budget` holds the policy (cap, alert %, hard stop,
 * on/off) and `ai_call` holds the facts; "spent this month" is a SUM over the
 * calendar month, which is the real period boundary — the old `resets_on` text
 * label ('Aug 1') was never one.
 *
 * Prices are per MILLION tokens and live on `provider_model`, NULLABLE. NULL is
 * unpriced and unpriced is FREE, so an all-Ollama deployment adds 0.00 to every
 * call and can never trip a cap without a single `provider = 'Ollama'` branch
 * anywhere. All of the arithmetic stays in Postgres `numeric` — money in a
 * float is a rounding bug with a due date.
 */
import { getPool, type Executor } from "../db/pool";
import { createWorkspaceNotification } from "../store/notifications";

/**
 * The cap is spent and the hard stop is on, so this run does not happen. Loud
 * and distinct like NoModelKeyError, and in the same 4xx family (`isAiConfigError`):
 * the workspace has to change something, there is nothing to retry.
 */
export class BudgetExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetExceededError";
  }
}

/**
 * Policy plus the derived spend, with both thresholds evaluated in SQL so the
 * comparison happens in `numeric` rather than after a lossy trip through a JS
 * float. A null cap (only legal while disabled) makes both flags null.
 */
const STATE_SQL = `
  SELECT b.enabled, b.hard_stop, b.alert_at_pct,
         b.monthly_cap_usd::float8 AS cap,
         s.total::float8            AS spend,
         (s.total >= b.monthly_cap_usd)                         AS over_cap,
         (s.total >= b.monthly_cap_usd * b.alert_at_pct / 100)   AS over_alert
  FROM ai_budget b
  CROSS JOIN LATERAL (
    SELECT COALESCE(SUM(cost_usd), 0) AS total
    FROM ai_call WHERE at >= date_trunc('month', now())) s
  LIMIT 1`;

interface StateRow {
  enabled: boolean;
  hard_stop: boolean;
  alert_at_pct: string;
  cap: number | null;
  spend: number;
  over_cap: boolean | null;
  over_alert: boolean | null;
}

/** Null when budgeting is off — every caller reads that as "no enforcement". */
async function budgetState(x: Executor): Promise<StateRow | null> {
  const { rows } = await x.query<StateRow>(STATE_SQL);
  const row = rows[0] as StateRow | undefined;
  if (row === undefined || !row.enabled) return null;
  return row;
}

const money = (n: number): string => `$${n.toFixed(2)}`;

/**
 * Called before every model call. Throws when the cap is spent and the hard
 * stop is on; returns the state so the recording step can tell whether ITS call
 * is the one that crossed the alert threshold. Null means no enforcement.
 */
export async function checkBudget(x: Executor = getPool()): Promise<StateRow | null> {
  const state = await budgetState(x);
  if (state === null) return null;
  if (state.over_cap === true && state.hard_stop) {
    throw new BudgetExceededError(
      `AI is paused: this month's spend (${money(state.spend)}) has reached the ` +
        `workspace budget of ${money(state.cap ?? 0)}. Raise the cap in ` +
        `Settings → Models & AI, or wait for the budget to reset.`,
    );
  }
  return state;
}

// Cost is FROZEN here from the prices in force. A model nobody priced
// contributes 0 — the COALESCEs are the whole of "unpriced means free".
const RECORD_SQL = `
  INSERT INTO ai_call (provider, model, tier, input_tokens, output_tokens, cost_usd)
  VALUES ($1, $2, $3, $4::int, $5::int, COALESCE((
    SELECT (($4::int)::numeric * COALESCE(input_usd_per_mtok, 0)
          + ($5::int)::numeric * COALESCE(output_usd_per_mtok, 0)) / 1000000
    FROM provider_model WHERE provider = $1 AND model = $2), 0))`;

export interface CallRecord {
  provider: string;
  model: string;
  tier: "high" | "fast";
  inputTokens: number;
  outputTokens: number;
}

/**
 * Writes the ledger row, then raises a budget alert if — and only if — this
 * call is the one that pushed spend over `alert_at_pct`. Crossing is what makes
 * it news; re-checking "are we over?" on every call afterwards would post the
 * same warning all month, so the before/after comparison IS the de-duplication.
 */
export async function recordCall(
  before: StateRow | null,
  call: CallRecord,
  x: Executor = getPool(),
): Promise<void> {
  await x.query(RECORD_SQL, [
    call.provider,
    call.model,
    call.tier,
    call.inputTokens,
    call.outputTokens,
  ]);
  if (before === null || before.over_alert !== false) return;
  const after = await budgetState(x);
  if (after === null || after.over_alert !== true) return;
  const pct = Math.round((after.spend / (after.cap ?? 1)) * 100);
  await createWorkspaceNotification(
    "budget-alerts",
    {
      category: "budget",
      title: `AI budget at ${String(pct)}%`,
      body:
        `${money(after.spend)} of the ${money(after.cap ?? 0)} monthly cap is spent. ` +
        (after.hard_stop
          ? "AI actions stop at 100% until the budget resets or the cap rises."
          : "The hard stop is off, so spend can continue past the cap."),
      context: "Settings · Models & AI",
      when: "Just now",
      link: { section: "settings", sub: "set-billing" },
    },
    x,
  );
}
