-- Versioning rework (2026-07-31): the changeset, and the death of `reviewed`.
--
-- `published_in_version_id` closes the gap `VersionsTemplate.tsx` documented and could
-- not fix: nothing linked a merged proposal to the version that froze it, so every
-- merged proposal read as "still on the changeset" forever and the publish drawer
-- re-listed changes shipped three versions ago. `publishVersion` (src/lib/store/versions.ts)
-- stamps it on every merged-unpublished proposal in the same transaction that mints the
-- version row, which makes THE CHANGESET a derived thing — merged AND unstamped — rather
-- than a table nobody would keep in step.
--
-- Nullable, because it is the state: NULL means "merged, not yet published" for a merged
-- proposal and "not merged" for everything else. No FK cascade — a version is never
-- deleted, and if one ever were, the proposals it published are still the record that
-- they were published.
ALTER TABLE proposal
  ADD COLUMN published_in_version_id TEXT REFERENCES model_version (id);

-- `reviewed` is deleted, not deprecated (THE LAW: superseded content goes in the change
-- that supersedes it). It was a second, weaker answer to the question `status` already
-- answers: a tick box meaning "a reviewer looked at this" beside a tri-state meaning "a
-- reviewer decided this". It was never persisted from the UI — the checkbox was session
-- state with no route behind it — so nothing is lost that anything could read. Review
-- progress is now (accepted + rejected) / total, off `status` alone.
ALTER TABLE proposal_change DROP COLUMN reviewed;
