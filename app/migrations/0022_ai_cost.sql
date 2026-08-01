-- Spend becomes DERIVED. `ai_budget.spend_usd` was a stored number nothing ever
-- wrote, and `ai_usage` was a rollup nothing ever measured — both fixtures. The
-- replacement is a per-call ledger written by `complete()` (src/lib/ai/complete.ts),
-- the one place model, provider and token counts are all in scope. Every number
-- the Budget card and the Billing page render is now a SUM over that ledger, so
-- there is exactly one source of truth (THE LAW: the fixtures are dropped here).

-- Price per MILLION tokens, NULLABLE on purpose: NULL means unpriced, and
-- unpriced means FREE. That is the local-model case (Ollama) falling out of the
-- schema instead of a `provider = 'Ollama'` special case somewhere in the code.
-- NUMERIC, not float: this is money.
ALTER TABLE provider_model
  ADD COLUMN input_usd_per_mtok  NUMERIC CHECK (input_usd_per_mtok >= 0),
  ADD COLUMN output_usd_per_mtok NUMERIC CHECK (output_usd_per_mtok >= 0);

-- One row per model call. Cost is FROZEN at write time from the prices in force:
-- re-pricing a model must not silently rewrite last month's bill.
--
-- No FK to provider_model. The ledger is history and history outlives its
-- subject — disconnecting a provider CASCADEs its catalogue away (0021) and the
-- calls it already served still happened, still cost money, and still have to
-- appear in this period's spend.
CREATE TABLE ai_call (
  id            BIGSERIAL   PRIMARY KEY,
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  provider      TEXT        NOT NULL,
  model         TEXT        NOT NULL,
  tier          TEXT        NOT NULL CHECK (tier IN ('high', 'fast')),
  input_tokens  INT         NOT NULL CHECK (input_tokens >= 0),
  output_tokens INT         NOT NULL CHECK (output_tokens >= 0),
  cost_usd      NUMERIC     NOT NULL CHECK (cost_usd >= 0)
);
-- Every read of this table is "the current period" or "the trailing 30 days".
CREATE INDEX ai_call_at ON ai_call (at DESC);

DROP TABLE ai_usage;

-- Budgeting is switchable, because an all-local deployment has no costs to cap:
-- with `enabled = false` there is no enforcement, no alert, and no cap to demand
-- — hence the cap goes NULLABLE, with the CHECK making "enabled needs a cap" the
-- database's problem rather than the save route's.
ALTER TABLE ai_budget
  DROP COLUMN spend_usd,
  -- `resets_on` was a display label ('Aug 1') with no period behind it. The
  -- period is now the calendar month, and the label is derived from it.
  DROP COLUMN resets_on,
  ADD COLUMN enabled BOOLEAN NOT NULL DEFAULT true,
  ALTER COLUMN monthly_cap_usd DROP NOT NULL,
  ADD CONSTRAINT ai_budget_enabled_needs_cap
    CHECK (NOT enabled OR monthly_cap_usd IS NOT NULL);
