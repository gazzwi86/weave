-- Phase 2 of the axioms epic (axioms-and-reasoner.md §6.2, §19.3 task 8). DDL
-- only. `derivation_run`/`derived_fact` were deferred from 0024_axioms.sql on
-- purpose (that migration's header says so): Phase 1 shipped the axiom
-- registry, Phase 2 is what actually runs a derivation and needs somewhere to
-- persist it. `axiom_exception` (0024) already exists and this migration only
-- reads it.
--
-- `derived_fact.premises` is the SPARQL binding row that fired the rule — the
-- justification `lib/reason/justify.ts` walks. Format is a JSON object mapping
-- variable name to a StagedTerm-shaped object (lib/reason/store.ts's
-- `PremiseTerm`), pinned in the Phase 2 guide task 8.

CREATE TABLE derivation_run (
  id           TEXT PRIMARY KEY,
  graph        TEXT NOT NULL,
  status       TEXT NOT NULL
               CHECK (status IN ('running', 'done', 'capped', 'degraded', 'failed')),
  requested_by TEXT NOT NULL,
  started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ,
  iterations   INTEGER,
  derived      INTEGER,
  detail       TEXT
);

-- One row per fired conclusion. `o_datatype`/`o_lang` are NOT NULL DEFAULT ''
-- for the same reason as axiom_exception (0024): PK columns cannot be NULL,
-- and empty string is the sentinel matching sparql/branch.ts's tripleKey.
CREATE TABLE derived_fact (
  run_id     TEXT NOT NULL REFERENCES derivation_run (id) ON DELETE CASCADE,
  seq        INTEGER NOT NULL,
  -- NOT a FK to axiom(iri): a fired fact's axiom_iri is either a stored axiom
  -- OR one of owlrl.ts's built-in `owlrl:<rule-id>` identifiers (cax-sco,
  -- prp-trp, ...), which are compiled into the reasoner and never rows in
  -- `axiom`. A FK here would reject every OWL 2 RL derivation.
  axiom_iri  TEXT NOT NULL,
  iteration  INTEGER NOT NULL,
  s          TEXT NOT NULL,
  p          TEXT NOT NULL,
  o          TEXT NOT NULL,
  o_kind     TEXT NOT NULL,
  o_datatype TEXT NOT NULL DEFAULT '',
  o_lang     TEXT NOT NULL DEFAULT '',
  premises   JSONB NOT NULL,
  status     TEXT NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending', 'excluded', 'applied')),
  PRIMARY KEY (run_id, seq)
);

CREATE INDEX derived_fact_spo ON derived_fact (s, p, o);
CREATE INDEX derived_fact_axiom_status ON derived_fact (axiom_iri, status);
