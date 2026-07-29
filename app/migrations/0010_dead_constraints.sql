-- Two dead things the schema review found (2026-07-29). No new capability.
--
-- The review compared a scratch database built from 0001-0009 against the live one
-- with `pg_dump --schema-only` and found ZERO drift, so nothing here is a repair.
-- Both statements below remove something that is already not doing its job.

-- ---------------------------------------------------------------------------
-- An index no query can use
-- ---------------------------------------------------------------------------
-- 0001 created provenance_actor and provenance_target together, on the reasoning that
-- the ledger is "indexed by actor, time and target". Only two thirds of that came true.
-- provenance_actor backs the optional actor filter in src/lib/store/activity.ts. NOTHING
-- filters on `target`: the ledger read path (store/provenance.ts ALL_ROWS_SQL) selects
-- the column and orders by seq, and activity.ts filters on actor_id alone. An unused
-- index on an append-only table is pure write cost on every insert, forever.
--
-- Dropping an index can only make a query slower, never wrong, and re-adding it is this
-- same line with CREATE. The moment a target-filtered ledger query lands, bring it back.
DROP INDEX provenance_target;

-- ---------------------------------------------------------------------------
-- A CHECK that permits a state nothing can produce
-- ---------------------------------------------------------------------------
-- 0001 wrote open|merged|closed. 0003 widened it to draft|open|merged|closed while its
-- own comment said the binding contract is "draft|open|merged" — 'closed' was carried
-- along rather than decided on.
--
-- ProposalStatusSchema (src/lib/schemas/proposals.ts) is z.enum(["draft","open","merged"]).
-- 'closed' appears in no schema, no store query, no seed row and nowhere in
-- public/openapi.json. A value the contract cannot express and no writer can produce is
-- not a permitted state, it is an unenforced one: the CHECK reads as though four statuses
-- are legal and only three are. Narrowing it makes the constraint say what is true.
--
-- Risk, stated plainly: if any database somewhere holds a 'closed' proposal this ALTER
-- fails and the migration rolls back — loudly, which is the right failure. There are none
-- here (SELECT status, count(*) FROM proposal → merged 2, draft 1).
ALTER TABLE proposal DROP CONSTRAINT proposal_status_check;
ALTER TABLE proposal ADD CONSTRAINT proposal_status_check
  CHECK (status IN ('draft', 'open', 'merged'));
