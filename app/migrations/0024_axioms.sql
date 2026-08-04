-- Phase 1 of the axioms epic (axioms-and-reasoner.md §6.2, §19.2 task 5). DDL
-- only: nothing reads this table yet, nothing breaks. `axiom` is the registry
-- row; the SHACL/OWL RDF it governs lives in a `urn:weave:policy:*` named graph,
-- the one source of truth (THE LAW: two copies of a rule is how a rule and its
-- enforcement disagree). `axiom_exception` alone gets a body-shaped column set,
-- because an exception is data (a fact carved out of an axiom), not a rule.
--
-- Cut from this migration on purpose, per the epic's 2026-08-03 scope cut and
-- the Phase 1 guide's warning 2: no `r2rml_mapping` (warehouse harvest). Also
-- deferred to their own phases' migrations: `derivation_run`, `derived_fact`,
-- `competency_question` (Phases 2 and 3, axioms-and-reasoner.md §6.2).

CREATE TABLE axiom (
  iri        TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('check', 'derivation', 'vocabulary')),
  label      TEXT NOT NULL,
  graph      TEXT NOT NULL,           -- the urn:weave:policy:* graph holding the body
  enabled    BOOLEAN NOT NULL DEFAULT TRUE,
  severity   TEXT CHECK (severity IN ('violation', 'warning')),
  source     TEXT,
  quote      TEXT,
  confidence REAL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Only a Check carries a severity: sh:severity is SHACL-specific vocabulary,
  -- meaningless for a derivation rule or a vocabulary axiom.
  CHECK ((kind = 'check') = (severity IS NOT NULL))
);

-- One row per excluded conclusion, keyed by the full term identity of what it
-- excludes: the same fact is never re-proposed however many times a rule fires,
-- and two literals differing only in datatype or language do not collide.
-- o_datatype/o_lang are NOT NULL DEFAULT '': primary-key columns cannot be
-- NULL, so empty string is the sentinel (matches tripleKey's spirit in
-- sparql/branch.ts). Unused by Phase 1 — Phase 2's derivation loop is the
-- first writer — but it ships with `axiom` because it FKs to it.
CREATE TABLE axiom_exception (
  axiom_iri   TEXT NOT NULL REFERENCES axiom (iri) ON DELETE CASCADE,
  s           TEXT NOT NULL,
  p           TEXT NOT NULL,
  o           TEXT NOT NULL,
  o_kind      TEXT NOT NULL,
  o_datatype  TEXT NOT NULL DEFAULT '',
  o_lang      TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL,
  excluded_by TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (axiom_iri, s, p, o, o_kind, o_datatype, o_lang)
);

-- gov_statement.shape_id → axiom_iri, same ON DELETE SET NULL semantics as the
-- column it will replace. Both columns co-exist until 0025 drops shape_id, once
-- scripts/backfill-shapes.mjs has populated this one for every existing row.
ALTER TABLE gov_statement
  ADD COLUMN axiom_iri TEXT REFERENCES axiom (iri) ON DELETE SET NULL;
