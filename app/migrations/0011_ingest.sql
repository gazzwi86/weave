-- P5 Ingest surface (.SPEC.md §10 MVP item 8 / .P5-HANDOFF.md).
--
-- Two additions:
--
-- 1. `proposal_change` gains a real review lifecycle. `reviewed` (0003) only ever meant
--    "a human looked at it" for the manual-edit changelog; ingest needs a tri-state
--    outcome (`status`) and a reason a rejection carries (`review_note`), because an
--    AI-derived rejection is only useful to future extraction if the reason survives
--    (the prompt's "do not re-propose" list reads this back — src/lib/ingest/extract.ts).
--
-- 2. `ingest_document` — an uploaded document's TEXT, in Postgres (the handoff is
--    explicit: no object storage), its extraction status, and the proposal it batched
--    into. This is NOT `ingest_source` (0003_baseline.sql): that table is the fixed set
--    of *connectors* Import can scan (an FK to `integration`); an uploaded file has no
--    integration row and needs its own text and status.

ALTER TABLE proposal_change
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';

ALTER TABLE proposal_change
  DROP CONSTRAINT IF EXISTS proposal_change_status_check;
ALTER TABLE proposal_change
  ADD CONSTRAINT proposal_change_status_check
    CHECK (status IN ('pending', 'accepted', 'rejected'));

-- Rejecting a change means someone (a person, or staging itself for an undefined
-- kind/connector) had a reason — the note is how that reason survives review.
ALTER TABLE proposal_change
  DROP CONSTRAINT IF EXISTS proposal_change_rejection_has_note;
ALTER TABLE proposal_change
  ADD CONSTRAINT proposal_change_rejection_has_note
    CHECK (status <> 'rejected' OR review_note IS NOT NULL);

CREATE TABLE ingest_document (
  id          TEXT PRIMARY KEY,
  filename    TEXT NOT NULL,
  format      TEXT NOT NULL CHECK (format IN ('md', 'txt', 'pdf', 'docx')),
  -- NULL until there is extractable text — pdf/docx are staged 'unsupported-format-yet'
  -- with no text at all (ponytail, see src/app/api/v1/ingest/documents/route.ts).
  doc_text    TEXT,
  status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN
                  ('pending', 'extracting', 'done', 'failed', 'unsupported-format-yet')),
  error       TEXT,
  -- One proposal per source (P5 binding decision) — set once extraction opens it.
  proposal_id TEXT REFERENCES proposal (id),
  created_by  TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
