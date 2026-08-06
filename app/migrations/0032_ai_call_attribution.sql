-- Attribution replaces enforcement (THE LAW: the fixtures are dropped here).
--
-- `ai_budget` (0022) held a cap, an alert threshold and a hard stop. None of it
-- could ever fire: `provider_model.input_usd_per_mtok`/`output_usd_per_mtok`
-- ship NULL, and unpriced means free (0022), so every call cost $0.00 against
-- any cap. The table is gone with the code that read it — nothing else does.
--
-- What is real: which surface a call belongs to (an insights run, a drift
-- check, an ask, an interview turn) and which principal asked for it (a human
-- session, a minted agent token, or the `weave-system` agent). Both are
-- attribution, added to `ai_call` the same way `cost_usd` already is: frozen
-- at write time, no FK to a mutable subject, all four nullable because a call
-- with no caller in scope still gets a ledger row.
ALTER TABLE ai_call
  ADD COLUMN surface            TEXT,
  ADD COLUMN principal_user_id  TEXT,
  ADD COLUMN principal_token_id TEXT,
  ADD COLUMN principal_label    TEXT;

DROP TABLE ai_budget;
