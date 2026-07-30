-- P5 M4: Interviews session engine. The tables already exist (0003_baseline.sql,
-- "Elicitation — relational until confirmed"); this adds the three columns the
-- session engine needs and nothing else.
--
-- 1. interview_session.proposal_id — one proposal per session, created lazily on
--    the FIRST confirmed claim (not at session start: a session that elicits
--    nothing confirmable should not open an empty proposal). The narrative/wiki
--    draft at `finish` stages onto the SAME proposal (a mixed changeset,
--    .P5-HANDOFF.md binding decision).
ALTER TABLE interview_session
  ADD COLUMN proposal_id TEXT REFERENCES proposal (id);

-- 2. interview_claim.payload — the candidate triple a claim proposes
--    ({subject, predicate, object, kind} — plain labels/strings, resolved against
--    the ontology only at CONFIRMATION time, .P5-HANDOFF.md: an undefined kind or
--    connector is auto-rejected then, not at distillation). jsonb rather than four
--    columns, matching proposal_change.payload's own shape one table over.
--    ponytail: `quote` is not stored separately — the claim already has exactly one
--    `utterance_id`, and that utterance's own text IS the verbatim quote a claim
--    card shows on "source". Upgrade path: a claim spanning several utterances
--    needs a join table, not a second copy of their text here.
ALTER TABLE interview_claim
  ADD COLUMN payload JSONB NOT NULL DEFAULT '{}';

-- 3. interview_claim.note — why a claim was rejected (human "reject" reason, or
--    the auto-reject explanation for an undefined kind/connector). Confirmed
--    claims never set it; `interview_claim.text` already holds the rendered
--    sentence a confirmed claim shows (renderClaimSentence's output — same column
--    the frozen GET /interviews response already reads as ClaimSchema.text).
ALTER TABLE interview_claim
  ADD COLUMN note TEXT;

-- 4. interview_session.topic — a standalone session (POST /interviews/sessions) has
--    no interview_request to read a topic off (request_id is nullable and this path
--    never creates one). Nullable so a request-backed session can still be created
--    without one (it would read the request's topic instead — not built, no caller
--    does this today).
ALTER TABLE interview_session
  ADD COLUMN topic TEXT;
