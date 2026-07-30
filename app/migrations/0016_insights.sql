-- Insights advisor (decided 2026-07-31). Insights is an AI advisor over the whole
-- corpus, not a reasoner readout: code gathers bounded, cited evidence from the graph,
-- the wiki, ingested documents and interview claims, and a model turns that evidence
-- into advisory cards.
--
-- Shaped after drift (0014_drift.sql) on purpose, because the lifecycle is the same
-- one: an on-demand pg-boss job writes a run plus its rows, and `status` carries the
-- degraded state ('degraded' means no model key, so the run has evidence and no cards).
-- A card is advice, never a change. Promotion goes through
-- POST /api/v1/proposals/{id}/changes like every other staged change.
CREATE TABLE insight_run (
  id            TEXT PRIMARY KEY,
  requested_by  TEXT NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at   TIMESTAMPTZ,
  status        TEXT NOT NULL
);

-- `kind`: 'suggested-link' | 'new-entity' | 'structure' | 'description-gap'.
--
-- `citations` is jsonb, not a child table: a citation is a list of
-- {source, ref, label} objects read back verbatim in one response and never queried
-- by ref, which is the same reason proposal_change.payload is jsonb one table over.
--
-- `change` holds the staged-change payload a human may promote, or NULL for an
-- advisory-only card. It is built by code from the model's answer after every IRI,
-- connector and kind in it is checked against the evidence pack, so it can never
-- carry a term the graph does not define.
CREATE TABLE insight_card (
  id         TEXT PRIMARY KEY,
  run_id     TEXT NOT NULL REFERENCES insight_run(id),
  kind       TEXT NOT NULL,
  title      TEXT NOT NULL,
  rationale  TEXT NOT NULL,
  citations  JSONB NOT NULL DEFAULT '[]',
  change     JSONB
);

CREATE INDEX insight_card_run_id ON insight_card (run_id);
