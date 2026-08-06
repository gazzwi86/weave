-- Real version history (2026-08-06): "show me what the model said in March".
--
-- Until now a version was a TAG over a mutable graph. `publishVersion`
-- (src/lib/store/versions.ts) minted a `model_version` row whose `graph_id` was the
-- same `urn:weave:graph:main` every other row already pointed at, and flipped
-- `is_current`. Nothing was frozen, so no past state existed to read, and
-- `version_diff`/`version_diff_line` filled the hole with AUTHORED lines for the three
-- seeded versions (0003_baseline.sql said so in its own ponytail note). The Advanced
-- diff drawer rendered those lines. They were fiction, and a governance tool that
-- renders fiction where history belongs is worse than one that renders nothing.
--
-- REPLAY, NOT COPY — the decision this migration encodes.
--
-- Two ways to make a past state readable: materialise a snapshot graph per version, or
-- keep the append-only log and reconstruct. `change_log` already IS the log. Every quad
-- that reaches any graph goes through `addQuads`/`removeQuads` (src/lib/db/quads.ts),
-- which write the quad and its `change_log` row in ONE statement precisely so they
-- cannot be separated, and the one caller that needs a subject-prefix delete
-- (`deleteShapeQuads`, src/lib/store/governance.ts) writes the same pair the same way.
-- Nothing writes to `quad` around it. So the history is already recorded, in full, with
-- a monotonic `version` on every row.
--
-- Given that, copying is strictly worse here. A snapshot per version duplicates the
-- whole graph (~1100 quads today) on every publish, mints a graph term per version that
-- every `MAIN_GRAPH` reader would have to learn about, and hands the oxigraph projector
-- a fresh copy of the model to replay each time. Replay costs one indexed scan of the
-- `change_log` tail, and the read pattern rewards it: the hot path (Explore, Entities,
-- governance) reads the LIVE graph and never touches this, while a historical read is
-- an audit question asked rarely. Reconstruction also runs BACKWARDS from the
-- materialised present rather than forwards from empty, so the work is proportional to
-- what changed since the version, not to the size of the model.
--
-- So a version needs exactly one new fact: where in the log it was cut.
ALTER TABLE model_version
  ADD COLUMN change_log_version BIGINT NOT NULL DEFAULT 0;

-- Backfill: every existing row gets the CURRENT head of the log. That is the honest
-- answer, not a convenient one. The seeded versions were minted over a graph that had
-- no recorded history, so there is no log position at which v13 differs from v14 —
-- their true watermark is unknowable and inventing three of them would be the authored
-- diff again in a new column. Sharing the head means the derived diff between seeded
-- versions is empty (the timeline says nothing changed, which is all anyone can honestly
-- say) and history starts, truthfully, from this migration forward.
UPDATE model_version SET change_log_version = (SELECT COALESCE(max(version), 0) FROM change_log);

-- ponytail: `change_log.version` is a BIGSERIAL, so it is assigned outside the
-- transaction and a row with a LOWER version can commit AFTER a publish reads the head.
-- Such a write raced the publish and lands on the wrong side of it. Ceiling: one triple
-- misattributed between two versions, only when a write and a publish overlap. Upgrade
-- path if it ever matters: the projector's own trick — take
-- `pg_snapshot_xmin(pg_current_snapshot())` at publish and watermark on that instead,
-- which by construction excludes anything still in flight.

-- The authored diff tables die in the change that supersedes them (THE LAW). Their
-- replacement is `versionDiffsSql` in src/lib/store/history.ts, which nets the
-- `change_log` rows between two watermarks into add/del lines. Nothing reads these two
-- tables afterwards; `scripts/seed.mjs` no longer writes them and `seed/data/proposals.json`
-- no longer carries the lines.
DROP TABLE version_diff_line;
DROP TABLE version_diff;

-- The tail scan wants the log's own graph slice, in version order.
CREATE INDEX change_log_g_version ON change_log (g, version);

-- Derived facts are OUT of history, deliberately. The reasoner writes to
-- `urn:weave:graph:derived` (src/lib/reason/store.ts), which is already invisible to
-- branch reads, to the merge gate and to the export (§7.5, NON_EXPORTED_GRAPHS). A
-- derived triple is not something anybody asserted, it is a function of what was
-- asserted, so a past state's inference is RE-DERIVABLE from that past state and storing
-- it a second time would let the cache and the rules disagree about what v14 implied.
-- Historical reads are therefore scoped to the graph the version points at
-- (`model_version.graph_id`), which excludes the derived graph by construction.
