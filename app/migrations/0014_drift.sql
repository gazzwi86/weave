-- Ontology self-drift detector (P5, .SPEC.md "P5 decisions" 2026-07-30 + item 6 of
-- .P5-HANDOFF.md). Drift runs on demand — a Steward-visible pg-boss job
-- (src/lib/jobs/boss.ts), no cron. Nothing here auto-merges: a finding is a claim
-- card a Steward reads and can dismiss, never a write to the graph.
--
-- `status` doubles as the degraded-state signal: 'running' | 'done' | 'degraded'.
-- 'degraded' means the LLM contradiction check could not run (no model key) —
-- the mechanical checks still ran and still wrote findings. There is no separate
-- column for this; the DDL was fixed by the brief and this stays inside it.
CREATE TABLE drift_run (
  id            TEXT PRIMARY KEY,
  requested_by  TEXT NOT NULL,
  started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at   TIMESTAMPTZ,
  status        TEXT NOT NULL
);

-- `kind`: 'stale' | 'orphaned-term' | 'no-description' | 'contradiction'. The first
-- three are mechanical (SQL only, no LLM); 'contradiction' is the one LLM-backed
-- check and is the only kind that carries `quote`/`wiki_path`.
CREATE TABLE drift_finding (
  id            TEXT PRIMARY KEY,
  run_id        TEXT NOT NULL REFERENCES drift_run(id),
  kind          TEXT NOT NULL,
  subject_iri   TEXT NOT NULL,
  detail        TEXT NOT NULL,
  quote         TEXT,
  wiki_path     TEXT,
  sentence      TEXT,
  dismissed_at  TIMESTAMPTZ
);

CREATE INDEX drift_finding_run_id ON drift_finding (run_id);
