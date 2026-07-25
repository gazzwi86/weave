-- Gate 3 operational tables — .SPEC.md §10 "Gate 3 — storage gaps the swap seam
-- exposes (opened 2026-07-25)".
--
-- §7 models the GRAPH: quads, wiki, provenance, elicitation, search. Gate 2 stays
-- closed and nothing here re-models any of it. What §7 does not model is the
-- operational data the BFF also serves — notifications, connector config, AI config,
-- goals, members, publish history — which is neither graph data nor derivable from
-- it. Those tables are new below; where the gap is a missing COLUMN on a table 0001
-- already owns, this migrates that table forward rather than shadowing it.
--
-- Column shapes are derived from app/src/lib/schemas/*.ts. The zod schemas are the
-- binding contract (.SPEC.md §8), so where a schema says the field is a string the
-- column is TEXT even when a richer type looks tempting — see the label rule below.
--
-- Two conventions run through the whole file.
--
-- 1. `*_label` columns hold AUTHORED DISPLAY STRINGS, verbatim: "30m ago",
--    "Today 09:12", "Jul 18", "yesterday". Every schema types these as a plain
--    string and the BFF returns them unchanged, so deriving them from a timestamp
--    at render time would change every response the moment the clock moved.
--    ponytail: authored relative time does not age — "30m ago" stays "30m ago"
--    forever, and two rows written a week apart can both claim "yesterday".
--    Ceiling: fine while this is a fixture dataset with a mock clock. Upgrade path
--    when real events start writing these rows: add a TIMESTAMPTZ beside each label,
--    format relative time at the edge, and drop the label once nothing reads it.
--
-- 2. NO DENORMALISED COUNTS (.SPEC.md §4). Unread notifications, entities per kind,
--    claims per session, approvals per proposal: all of those are COUNT() over the
--    rows below, never a column. The two authored numbers that ARE stored
--    (`interview_request.reported_claims`, `proposal.reported_approvals`) each carry
--    their justification at the site, and the test is the one §4 actually states —
--    a stored count is forbidden when it can DISAGREE with the rows it describes.
--    Neither of those has rows to disagree with.

-- ---------------------------------------------------------------------------
-- Notifications (NotificationSchema)
-- ---------------------------------------------------------------------------
-- `unread` in the response is COUNT(*) FILTER (WHERE NOT read) — never a column.
-- The link triple is three columns rather than jsonb because every notification
-- has one and the UI navigates by it; `tab` is the only optional part.
CREATE TABLE notification (
  id           TEXT PRIMARY KEY,
  category     TEXT    NOT NULL CHECK (category IN ('approval', 'budget', 'system')),
  read         BOOLEAN NOT NULL DEFAULT false,
  title        TEXT    NOT NULL,
  body         TEXT    NOT NULL,
  context      TEXT    NOT NULL, -- where it came from, e.g. 'Governance · Rules'
  when_label   TEXT    NOT NULL,
  link_section TEXT    NOT NULL,
  link_sub     TEXT    NOT NULL,
  link_tab     TEXT
);

-- ---------------------------------------------------------------------------
-- Integrations (IntegrationSchema)
-- ---------------------------------------------------------------------------
-- Keyed by name: the schema has no id and the UI, the ingest source list and the
-- activity ledger all refer to a connector by its display name.
CREATE TABLE integration (
  name        TEXT PRIMARY KEY,
  category    TEXT NOT NULL,
  monogram    TEXT NOT NULL,
  color       TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('connected', 'error', 'available')),
  last_sync   TEXT, -- display label, see the label rule above
  host        TEXT,
  description TEXT NOT NULL,
  -- 'available' means "offered, never connected", so it cannot have synced. An
  -- 'error' connector deliberately CAN keep its last good sync time — that is the
  -- number the UI needs to say how stale the data is.
  CONSTRAINT integration_available_never_synced
    CHECK (status <> 'available' OR last_sync IS NULL)
);

-- The subset of connectors Import can scan. FK, not a free-text list: the Import
-- surface offers these by name and an unknown one would render a dead option.
CREATE TABLE ingest_source (
  name TEXT PRIMARY KEY REFERENCES integration (name) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------------
-- Models & AI config (ModelsConfigSchema)
-- ---------------------------------------------------------------------------
CREATE TABLE ai_provider (
  name       TEXT PRIMARY KEY,
  status     TEXT NOT NULL CHECK (status IN ('connected', 'invalid-key', 'available')),
  latency_ms INT CHECK (latency_ms >= 0),
  host       TEXT,
  base_url   TEXT, -- gateways and local providers route via a base URL
  -- Latency is a measurement, and there is nothing to measure until a call has
  -- succeeded: a provider with a rejected key or no key at all has no latency.
  CONSTRAINT ai_provider_latency_needs_connection
    CHECK (status = 'connected' OR latency_ms IS NULL)
);

-- Two tiers, fixed by the schema (`tiers: { high, fast }`), so the tier id is the key.
CREATE TABLE model_tier (
  tier TEXT PRIMARY KEY CHECK (tier IN ('high', 'fast')),
  hint TEXT NOT NULL
);

-- The validated allow-list — "unknown models halt the run" (models.ts). `selected`
-- is NOT a column on model_tier: as a flag on the option row, "the selected model is
-- one of the options" is true BY CONSTRUCTION rather than by a constraint that has
-- to be checked, and the partial unique index makes "at most one per tier" the
-- database's problem instead of the writer's.
CREATE TABLE model_tier_option (
  tier        TEXT    NOT NULL REFERENCES model_tier (tier) ON DELETE CASCADE,
  model       TEXT    NOT NULL,
  is_selected BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (tier, model)
);
CREATE UNIQUE INDEX model_tier_one_selected
  ON model_tier_option (tier) WHERE is_selected;

-- Singleton: there is one budget per deployment (§7 tenancy is one tenant per
-- deployment). The `CHECK (id)` on a boolean PK is what makes a second row
-- impossible rather than merely unusual.
CREATE TABLE ai_budget (
  id              BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),
  monthly_cap_usd NUMERIC NOT NULL CHECK (monthly_cap_usd > 0),
  spend_usd       NUMERIC NOT NULL CHECK (spend_usd >= 0),
  alert_at_pct    NUMERIC NOT NULL CHECK (alert_at_pct > 0 AND alert_at_pct <= 100),
  hard_stop       BOOLEAN NOT NULL,
  resets_on       TEXT    NOT NULL -- display label
);

-- Usage rollups over the trailing 30 days, along three axes. These are MEASUREMENTS
-- reported by the AI runtime, not counts of rows in this database — the KPI totals
-- the billing page renders are SUM()s of these rows, which is the derivation §4
-- asks for. Nothing here counts anything Postgres also stores.
CREATE TABLE ai_usage (
  dimension  TEXT NOT NULL CHECK (dimension IN ('engine', 'user', 'activity')),
  group_name TEXT NOT NULL,
  tokens     BIGINT NOT NULL CHECK (tokens >= 0),
  runs       INT    NOT NULL CHECK (runs >= 0),
  PRIMARY KEY (dimension, group_name)
);

-- ---------------------------------------------------------------------------
-- Goals (GoalSchema)
-- ---------------------------------------------------------------------------
-- `driver_node_id` and goal_link.node_id are GRAPH node ids, and graph entities are
-- quads — there is no table to point a foreign key at, by design. The invariant
-- ("every link resolves to a live entity") is a SHACL shape's job, not a FK's.
CREATE TABLE goal (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  measure        TEXT,
  driver_node_id TEXT -- a constraint node id, NULL for a goal with no driver
);

CREATE TABLE goal_link (
  goal_id TEXT NOT NULL REFERENCES goal (id) ON DELETE CASCADE,
  node_id TEXT NOT NULL,
  PRIMARY KEY (goal_id, node_id)
);

-- ---------------------------------------------------------------------------
-- Principals — the workspace member list (MemberSchema)
-- ---------------------------------------------------------------------------
-- Better Auth owns `user`/`member`/`organization` (0002, CLI-generated). It has no
-- concept of a non-human member, and §5 puts agents on the MCP surface as
-- first-class callers, so agents cannot be squeezed into `user`: they have no
-- mailbox, no password, no session, and nothing to verify.
--
-- So this is a SIDE TABLE, not a replacement. A human principal points at the Better
-- Auth rows; an agent principal stands alone with both links NULL. Nothing in 0002
-- is altered, and re-running the Better Auth CLI still produces an empty delta.
--
-- ponytail: `user_id` is seeded NULL for everyone. Writing `user` rows for the mock
-- personas would take the unique email and make a real sign-up fail, while leaving
-- an account with no password row nobody can log into. Ceiling: until someone signs
-- up, no principal is linked and `you` cannot be derived for a real session.
-- Upgrade path: link on first sign-in by matching `email`, which is why the column
-- below is on this table and not read across the join.
CREATE TABLE principal (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('person', 'agent')),
  user_id     TEXT REFERENCES "user" (id) ON DELETE SET NULL,
  member_id   TEXT REFERENCES "member" (id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  title       TEXT NOT NULL, -- job title for a person; the principal IRI for an agent
  email       TEXT,
  initials    TEXT NOT NULL,
  role        TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('active', 'invited')),
  last_active TEXT NOT NULL, -- display label
  -- NOT a stored copy of MemberSchema's `you`. `you` is per-REQUEST and stays
  -- derived: it is the principal linked to the session, falling back to the persona
  -- when there is no session. This column is the fallback — "who this deployment
  -- demos as" — which is a property of the deployment and genuinely static, and it
  -- belongs to .SPEC.md §8's "Known mock-tier limits (deliberate)".
  -- Upgrade path: once sign-in links a principal by email, `you` comes off the
  -- session alone and this column goes.
  is_persona  BOOLEAN NOT NULL DEFAULT false,
  -- An agent is not a Better Auth user and has no mailbox. 'invited' means an email
  -- invitation was sent, so it follows that an agent is never 'invited' either —
  -- an agent is provisioned, not invited.
  CONSTRAINT principal_agent_is_not_a_user CHECK (
    type <> 'agent'
    OR (user_id IS NULL AND member_id IS NULL AND email IS NULL AND status = 'active')
  ),
  -- The role vocabulary a human can hold is exactly what PATCH /members/{id}
  -- accepts (PatchMemberSchema); agents carry a scoped-capability label instead,
  -- which is why the check is type-conditional rather than a plain enum.
  CONSTRAINT principal_person_role CHECK (
    type <> 'person' OR role IN ('Workspace admin', 'Modeller', 'Reviewer')
  ),
  -- Nobody demos as a software agent — same reasoning as principal_agent_is_not_a_user.
  CONSTRAINT principal_persona_is_a_person CHECK (NOT is_persona OR type = 'person')
);
-- One principal per Better Auth user; a linked user cannot be two members.
CREATE UNIQUE INDEX principal_user ON principal (user_id) WHERE user_id IS NOT NULL;
-- A deployment demos as exactly one person.
CREATE UNIQUE INDEX principal_one_persona ON principal ((is_persona)) WHERE is_persona;

-- ---------------------------------------------------------------------------
-- Published version history (ModelVersionSchema)
-- ---------------------------------------------------------------------------
-- The exporter (§10 MVP item 6) needs the concept of a published version: it cuts a
-- tarball per version from a named graph, so the version points at the graph it was
-- cut from. `currentVersion` in the response is derived from `is_current` — the
-- partial unique index is what makes "exactly one current version" unforgeable.
CREATE TABLE model_version (
  id                 TEXT    PRIMARY KEY, -- 'v14'
  graph_id           BIGINT  NOT NULL REFERENCES term (id),
  published_at_label TEXT    NOT NULL,
  published_by       TEXT    NOT NULL,
  is_current         BOOLEAN NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX model_version_one_current
  ON model_version ((is_current)) WHERE is_current;

-- Rendered triple diffs, keyed by what they are a diff OF (TripleDiffSchema).
-- No FK to model_version: 'draft' is a valid key here and is the uncommitted working
-- set, not a published version.
--
-- ponytail: these are AUTHORED diff lines, stored as the text they render as, not
-- recomputed from the quads of two versions. Ceiling: edit a quad and the diff does
-- not move. Upgrade path once versions are real graph snapshots: drop both tables
-- and compute the diff as a set difference between the two named graphs, which is
-- exactly the integer set operation §7's shared dictionary was chosen to make cheap.
CREATE TABLE version_diff (
  version_id TEXT PRIMARY KEY,
  label      TEXT NOT NULL -- 'Triple diff — draft vs v14'
);

CREATE TABLE version_diff_line (
  version_id TEXT NOT NULL REFERENCES version_diff (version_id) ON DELETE CASCADE,
  seq        INT  NOT NULL,
  subject    TEXT NOT NULL,
  provenance TEXT NOT NULL,
  op         TEXT NOT NULL CHECK (op IN ('add', 'del')),
  text       TEXT NOT NULL,
  PRIMARY KEY (version_id, seq)
);

-- ---------------------------------------------------------------------------
-- Proposals — forward migration of the 0001 tables (§10 Gate 3)
-- ---------------------------------------------------------------------------
-- 0001 allowed open|merged|closed. ProposalStatusSchema — the binding contract —
-- is draft|open|merged: a draft is a proposal being assembled that has not been
-- opened for review, and it is a state the fixture data is already in.
ALTER TABLE proposal DROP CONSTRAINT proposal_status_check;
ALTER TABLE proposal ADD CONSTRAINT proposal_status_check
  CHECK (status IN ('draft', 'open', 'merged', 'closed'));

-- created_at/merged_at stay the real timestamps the merge path writes and the
-- `proposal_merged_at` check keeps guarding; these carry what the API renders.
ALTER TABLE proposal ADD COLUMN opened_label TEXT;
ALTER TABLE proposal ADD COLUMN merged_label TEXT;
ALTER TABLE proposal ADD CONSTRAINT proposal_merged_label
  CHECK ((status = 'merged') = (merged_label IS NOT NULL));

-- Approvals GIVEN, as opposed to `approvals_required`. There is no approval-event
-- table because no approval events exist: the fixture states the tally and names
-- nobody, and inventing approvers to make a COUNT() come out right would be
-- fabricating audit data in a system whose whole point is provenance.
-- ponytail: an authored tally, and the §4 test it passes is that there are no rows
-- it can disagree with. Ceiling: it will not move when someone approves. Upgrade
-- path the moment approving is a real action: proposal_approval(proposal_id,
-- approver_id, approved_at), COUNT() it, and drop this column.
ALTER TABLE proposal ADD COLUMN reported_approvals INT NOT NULL DEFAULT 0
  CHECK (reported_approvals >= 0);

-- Per-change review state. §7's one discriminated change table is the right home
-- for the changes themselves; "a reviewer has ticked this one off" is the single
-- thing about a staged change that is not in the change.
ALTER TABLE proposal_change ADD COLUMN reviewed BOOLEAN NOT NULL DEFAULT false;

-- Conflicts (ProposalConflictSchema): a question, competing options, and a pick.
-- `pick` lives on the option as `is_picked` for the same reason `selected` does on
-- model_tier_option — an index cannot be wrong about which options exist, and an
-- integer index into a list can.
CREATE TABLE proposal_conflict (
  id          BIGSERIAL PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposal (id) ON DELETE CASCADE,
  seq         INT  NOT NULL,
  question    TEXT NOT NULL,
  UNIQUE (proposal_id, seq)
);

CREATE TABLE proposal_conflict_option (
  conflict_id BIGINT  NOT NULL REFERENCES proposal_conflict (id) ON DELETE CASCADE,
  ix          INT     NOT NULL,
  label       TEXT    NOT NULL,
  source      TEXT    NOT NULL, -- 'main · set by Gareth, v14'
  is_picked   BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (conflict_id, ix)
);
-- A conflict is resolved one way or not at all.
CREATE UNIQUE INDEX proposal_conflict_one_pick
  ON proposal_conflict_option (conflict_id) WHERE is_picked;

-- ---------------------------------------------------------------------------
-- Interviews — forward migration of the 0001 elicitation tables (§10 Gate 3)
-- ---------------------------------------------------------------------------
-- The REQUEST is the thing a person is asked to do; the SESSION is what happens
-- when they start. 0001 modelled only the session, so a request that is still
-- 'draft' or 'sent' had nowhere to live at all.
CREATE TABLE interview_request (
  id         TEXT PRIMARY KEY,
  topic      TEXT NOT NULL,
  goal       TEXT NOT NULL CHECK (goal IN (
               'new-domain', 'process', 'rationale', 'risks', 'glossary', 'validation')),
  status     TEXT NOT NULL CHECK (status IN ('draft', 'sent', 'in progress', 'complete')),
  when_label TEXT NOT NULL,
  -- The claim tally the request badge renders. NOT COUNT(interview_claim): the
  -- schema documents at length (interviews.ts) that this number is authored and
  -- deliberately not derivable — three of the four requests have no claim rows at
  -- all, and the one that does reports 8 against 6 shipped claims. Storing it is
  -- the only way to serve the contract; the name says it is a report, not a cache.
  -- ponytail: authored. Ceiling: drifts from reality by design. Upgrade path when
  -- extraction is real: COUNT(interview_claim) and drop the column.
  reported_claims INT NOT NULL DEFAULT 0 CHECK (reported_claims >= 0)
);

CREATE TABLE interview_request_sme (
  request_id TEXT NOT NULL REFERENCES interview_request (id) ON DELETE CASCADE,
  sme        TEXT NOT NULL,
  PRIMARY KEY (request_id, sme)
);

-- 0001's interview_session.technique is the ONE skill driving the live session;
-- a request can name several the interviewer is expected to draw on.
CREATE TABLE interview_request_technique (
  request_id TEXT NOT NULL REFERENCES interview_request (id) ON DELETE CASCADE,
  technique  TEXT NOT NULL,
  PRIMARY KEY (request_id, technique)
);

-- A session answers at most one request; a request runs at most one session.
ALTER TABLE interview_session
  ADD COLUMN request_id TEXT UNIQUE REFERENCES interview_request (id);

-- `ref` is the transcript-local utterance id ('b5', 'r2') that claims and conflict
-- options cite. `speaker_name` is needed because a session can have TWO SMEs in one
-- transcript (par-owner: Ben and Rod disagree), and 0001's speaker column records
-- only which SIDE spoke, which is what the ai/sme check is for.
ALTER TABLE interview_utterance ADD COLUMN ref TEXT;
ALTER TABLE interview_utterance ADD COLUMN speaker_name TEXT;
ALTER TABLE interview_utterance ADD CONSTRAINT interview_utterance_ref
  UNIQUE (session_id, ref);
ALTER TABLE interview_utterance ADD CONSTRAINT interview_utterance_ai_is_anonymous
  CHECK (speaker <> 'ai' OR speaker_name IS NULL);

-- A claim's staged model change (ClaimSchema.mutation) and the wiki page it would
-- draft. Both are what the claim PROPOSES; neither has landed until the claim is
-- confirmed and becomes a proposal_change, which 0001 already enforces.
ALTER TABLE interview_claim ADD COLUMN seq INT NOT NULL;
ALTER TABLE interview_claim ADD COLUMN mutation_tag TEXT
  CHECK (mutation_tag IN ('ADD', 'MOD'));
ALTER TABLE interview_claim ADD COLUMN mutation_label TEXT;
ALTER TABLE interview_claim ADD COLUMN wiki_draft TEXT;
ALTER TABLE interview_claim ADD CONSTRAINT interview_claim_mutation
  CHECK ((mutation_tag IS NULL) = (mutation_label IS NULL));
-- Gives the claim list a stable order AND a natural key, so re-running the seed
-- updates a claim instead of inserting a second copy of it.
ALTER TABLE interview_claim ADD CONSTRAINT interview_claim_seq UNIQUE (session_id, seq);

-- Where two SMEs contradict each other. Distinct from proposal_conflict: that one
-- is two versions of the MODEL disagreeing, this one is two PEOPLE disagreeing, and
-- it is resolved by asking a human rather than by picking a triple.
CREATE TABLE interview_conflict (
  id         BIGSERIAL PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES interview_session (id) ON DELETE CASCADE,
  seq        INT  NOT NULL,
  question   TEXT NOT NULL,
  UNIQUE (session_id, seq)
);

CREATE TABLE interview_conflict_option (
  conflict_id  BIGINT NOT NULL REFERENCES interview_conflict (id) ON DELETE CASCADE,
  ix           INT    NOT NULL,
  who          TEXT   NOT NULL,
  claim        TEXT   NOT NULL,
  -- Every side of a disagreement is anchored to the sentence someone actually said.
  -- Same rule as interview_claim.utterance_id and for the same reason (§4): an
  -- unsourced claim is the failure mode the interviewing-LLM mitigation exists for.
  utterance_id BIGINT NOT NULL REFERENCES interview_utterance (id),
  PRIMARY KEY (conflict_id, ix)
);

-- ---------------------------------------------------------------------------
-- Wiki revisions (WikiRevisionSchema)
-- ---------------------------------------------------------------------------
-- Gate 3 notes history COULD be derived from ordered PAGE_UPSERT rows plus read-time
-- diffing. It is not, yet, and these revisions predate any proposal in this
-- database — they are the page's history, authored with the diff hunks the UI
-- renders. Modelling them as their own rows keeps the read path a plain ORDER BY.
CREATE TABLE wiki_revision (
  id         BIGSERIAL PRIMARY KEY,
  page_id    BIGINT NOT NULL REFERENCES wiki_page (id) ON DELETE CASCADE,
  seq        INT    NOT NULL, -- 0 = most recent, matching the authored order
  who        TEXT   NOT NULL,
  when_label TEXT   NOT NULL,
  what       TEXT   NOT NULL,
  UNIQUE (page_id, seq)
);

CREATE TABLE wiki_revision_diff (
  revision_id BIGINT NOT NULL REFERENCES wiki_revision (id) ON DELETE CASCADE,
  ix          INT    NOT NULL,
  op          TEXT   NOT NULL CHECK (op IN ('ctx', 'add', 'del')),
  text        TEXT   NOT NULL,
  PRIMARY KEY (revision_id, ix)
);

-- Nav section labels (WikiListResponseSchema.sections). `types` is NOT stored
-- beside them: that list is the WikiPageTypeSchema enum, and a table would be a
-- second copy of a contract that already exists in code.
CREATE TABLE wiki_section (
  key   TEXT PRIMARY KEY,
  label TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Activity agent registry (ProvAgentSchema)
-- ---------------------------------------------------------------------------
-- `provenance.actor_id` is bare text by design — the ledger must be able to record
-- an actor it knows nothing else about, and a FK would make an unknown actor
-- unrecordable. This is the presentation registry the ledger renders FROM, so
-- there is deliberately no FK in either direction.
--
-- Not merged with `principal`: a prov agent is anything that can act (including an
-- external MCP client that is nobody's workspace member), a principal is somebody
-- with a seat. The two overlap without one containing the other.
CREATE TABLE prov_agent (
  name     TEXT    PRIMARY KEY,
  initials TEXT    NOT NULL,
  type     TEXT    NOT NULL CHECK (type IN ('Person', 'SoftwareAgent')),
  mcp      BOOLEAN NOT NULL DEFAULT false,
  -- MCP is a machine protocol: a person does not act over it, their client does.
  CONSTRAINT prov_agent_mcp_is_software CHECK (NOT mcp OR type = 'SoftwareAgent')
);

-- External id for a ledger row, so seeding is idempotent against an append-only
-- table that cannot be cleared and re-inserted (0001's trigger blocks both).
ALTER TABLE provenance ADD COLUMN external_id TEXT UNIQUE;

-- ---------------------------------------------------------------------------
-- Governance — the stored half (GovDocumentSchema, StatementSchema, RuleSchema)
-- ---------------------------------------------------------------------------
-- Split deliberately. A document, a governing sentence and a SHACL shape's
-- DEFINITION are stored facts: somebody wrote them and they stay put.
--
-- A shape's `fails` and its `targets` count are VALIDATION RESULTS, and Gate 3
-- decided (2026-07-25) those are computed on demand and cached ~1h, keyed by named
-- graph, with visible expiry and an explicit re-check. That cache is .TASKS.md item
-- 5 and is not built here; building half of it now would fix the shape of a decision
-- that item owns. So there are no result columns below and nothing seeds them.
CREATE TABLE gov_document (
  name     TEXT PRIMARY KEY,
  category TEXT NOT NULL
);

CREATE TABLE shacl_shape (
  id           TEXT PRIMARY KEY, -- 'DatasetClassificationShape'
  target_kind  TEXT NOT NULL,    -- a KindId; kinds are quads, so no FK exists to make
  target_label TEXT NOT NULL,
  path         TEXT NOT NULL,
  severity     TEXT NOT NULL CHECK (severity IN ('violation', 'warning')),
  constraint_  TEXT NOT NULL,    -- 'constraint' is a reserved word
  message      TEXT NOT NULL,
  source       TEXT,
  note         TEXT
);

-- One governing sentence, kept with its quote so the shape can always be traced
-- back to the words that justify it (§7: governance anchors to source text).
CREATE TABLE gov_statement (
  name        TEXT PRIMARY KEY,
  document    TEXT NOT NULL REFERENCES gov_document (name) ON DELETE CASCADE,
  section     TEXT NOT NULL,
  quote       TEXT NOT NULL,
  rfc         TEXT NOT NULL CHECK (rfc IN ('MUST', 'SHOULD', 'MAY')),
  -- NULL = recorded only, i.e. governing prose nothing enforces yet. The FK is what
  -- stops a statement citing a shape that was never compiled.
  shape_id    TEXT REFERENCES shacl_shape (id) ON DELETE SET NULL,
  modelled_as TEXT -- graph node id, no FK for the same reason as goal.driver_node_id
);

CREATE TABLE gov_statement_dictates (
  statement_name TEXT NOT NULL REFERENCES gov_statement (name) ON DELETE CASCADE,
  node_id        TEXT NOT NULL,
  PRIMARY KEY (statement_name, node_id)
);
