-- Phase 3b of the axioms epic (axioms-and-reasoner.md §16.2, §19.6 task 4). DDL
-- only. `competency_question` was deferred from 0024_axioms.sql on purpose (that
-- migration's header says so): a CQ is a fourth axiom kind, but it is a stored
-- SPARQL ASK/SELECT plus an expected shape, not a `urn:weave:policy:*` graph body
-- like a check or a derivation rule — it earns its own table rather than a row in
-- `axiom` (whose CHECK constraint only knows 'check'/'derivation'/'vocabulary').
--
-- `expect_kind`/`expect_value` are a tiny discriminated union spelled as two plain
-- columns rather than a JSONB blob, because `runQuestions` (lib/store/competency.ts)
-- only ever needs a boolean-vs-string compare per row and a second table column costs
-- less than parsing JSON on every run.

CREATE TABLE competency_question (
  id          TEXT PRIMARY KEY,
  question    TEXT NOT NULL,
  sparql      TEXT NOT NULL,
  expect_kind TEXT NOT NULL CHECK (expect_kind IN ('ask', 'rows_min')),
  expect_value TEXT NOT NULL,
  enabled     BOOLEAN NOT NULL DEFAULT TRUE,
  source      TEXT,
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
