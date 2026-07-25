-- The two gaps the store swap exposed (2026-07-25).

-- ---------------------------------------------------------------------------
-- Idempotency-Key replay
-- ---------------------------------------------------------------------------
-- §8 advertises safe retries on the mutating routes as a contract guarantee, and
-- `pnpm e2e` asserts it over HTTP. It used to be a per-process Map, which is a
-- promise the deployment cannot keep: a restart forgets every key, and a second
-- container never knew them. Shared storage is the only place the guarantee can
-- actually live, so it moves here rather than being deleted — deleting it would
-- mean withdrawing a published contract.
--
-- The body is the stored RESPONSE, replayed verbatim: the point of a replay is that
-- the client sees what it would have seen, not a freshly rendered version of a row
-- that may have moved on since.
CREATE TABLE idempotency_replay (
  instance  TEXT        NOT NULL, -- the route path the key was used against
  key       TEXT        NOT NULL,
  status    INT         NOT NULL CHECK (status BETWEEN 100 AND 599),
  body      JSONB       NOT NULL,
  stored_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (instance, key)
);
-- ponytail: nothing expires these — the index is here so a sweeper is a one-line
-- DELETE when it is needed. Ceiling: the table grows one row per mutation carrying a
-- key, forever. Upgrade path: `DELETE FROM idempotency_replay WHERE stored_at <
-- now() - interval '24 hours'` on the pg-boss schedule that lands with the Tasks tier.
CREATE INDEX idempotency_replay_age ON idempotency_replay (stored_at);

-- ---------------------------------------------------------------------------
-- Proposal intent
-- ---------------------------------------------------------------------------
-- ProposalSchema.intent (prov:hadPlan — why this branch exists) is required by the
-- binding contract and had no column, so the seed silently dropped it and the swap
-- could not serve it. NOT NULL with a default rather than nullable: every proposal
-- the UI renders shows an intent, and an empty one is a proposal nobody explained.
ALTER TABLE proposal ADD COLUMN intent TEXT NOT NULL DEFAULT '';
