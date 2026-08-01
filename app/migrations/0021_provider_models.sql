-- Tier options become "the models of connected providers" (elicitation
-- 2026-08-01): connecting Ollama lists the models INSTALLED on that machine,
-- connecting OpenAI/Anthropic lists what the key can reach, and the tier
-- pickers offer exactly that union. A static per-tier allow-list cannot say
-- that, so model_tier_option is superseded (THE LAW: deleted here, not kept).

-- The per-provider catalogue, refreshed on every successful connect and
-- cleared on disconnect (ON DELETE CASCADE covers provider deletion).
CREATE TABLE provider_model (
  provider TEXT NOT NULL REFERENCES ai_provider (name) ON DELETE CASCADE,
  model    TEXT NOT NULL,
  PRIMARY KEY (provider, model)
);

-- `selected` moves onto the tier row. The old design made "selected is one of
-- the options" true by construction; with options now derived from live
-- provider catalogues that invariant is the save route's validation instead,
-- and NULL is the honest "nothing connected offers a model yet" state.
ALTER TABLE model_tier ADD COLUMN selected TEXT;
UPDATE model_tier SET selected =
  (SELECT model FROM model_tier_option o WHERE o.tier = model_tier.tier AND o.is_selected);
DROP TABLE model_tier_option;
