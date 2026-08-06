-- Model floor guidance (2026-08-07): a soft, non-blocking note in Settings →
-- Models when a selected tier model looks likely below the recommended ~35B
-- parameter floor (evidence: local models under ~15B stopped calling tools
-- at all in the eval suite). Nullable by design — only Ollama's native
-- /api/tags (`details.parameter_size`) reports this; hosted providers and
-- other base-URL gateways report nothing, and NULL is the honest "unmeasured"
-- state, never a guess. src/lib/ai/catalog.ts is the parser and threshold.
ALTER TABLE provider_model ADD COLUMN parameter_size_b NUMERIC;
