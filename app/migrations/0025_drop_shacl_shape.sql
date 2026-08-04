-- Phase 1 of the axioms epic (axioms-and-reasoner.md §19.2 task 8). Drops the
-- Postgres table `shacl_shape` and `gov_statement.shape_id` now that every row
-- has been rendered into `urn:weave:policy:*` RDF and registered in `axiom`
-- (migration 0024, scripts/backfill-shapes.mjs) — the RDF is the one source of
-- truth from here on (THE LAW: two copies of a rule is how a rule and its
-- enforcement disagree).
--
-- Guard: refuses on a seeded-but-unbackfilled database (shacl_shape has rows
-- but axiom has none) rather than silently dropping data nothing has copied
-- yet. A fresh, never-seeded database (both empty) passes — that is the only
-- other case the guard has to let through.
DO $$
BEGIN
  IF (SELECT count(*) FROM shacl_shape) <> 0
     AND (SELECT count(*) FROM axiom WHERE kind = 'check') = 0 THEN
    RAISE EXCEPTION 'shacl_shape has rows but axiom has none: run scripts/backfill-shapes.mjs first';
  END IF;
END $$;

ALTER TABLE gov_statement DROP COLUMN shape_id;
DROP TABLE shacl_shape;
