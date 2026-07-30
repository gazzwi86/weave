-- Weave schema BASELINE — the collapse of 0001, 0003, 0004, 0005, 0007, 0008,
-- 0009 and 0010 into one file (decided 2026-07-30, .think.md item 13).
--
-- Nothing is deployed, so there is no history worth replaying step by step: the ten
-- files described how this schema was ARRIVED AT, and six of them existed only to
-- carry a live dev database forward. What a reader needs is the schema that is true
-- now, plus the reasoning that would be re-litigated if it were lost. Both are below.
--
-- Three things this file is deliberately NOT.
--
-- 1. It is NOT the Better Auth tables. Those stay in 0002_auth.sql, which is CLI
--    output verbatim and must remain so: better-auth's own migrator introspects
--    those exact quoted camelCase names, and the version-skew check (0002's header)
--    is only meaningful against a file nobody has hand-edited. Folding generated DDL
--    into a hand-maintained baseline would make the next `generate` a merge conflict
--    instead of a diff. 0002 also keeps its number and its `_migration` row, so an
--    already-migrated database sees it as applied and it never re-runs. This file is
--    0003 because it depends on 0002: `principal` has FKs to "user" and "member".
--
-- 2. It is NOT 0008's RBAC backfill. That file had no DDL at all — it invented an
--    organization and a membership for accounts created before the sign-up hook
--    existed. It was always a no-op on a fresh database, because migrate runs before
--    any user exists — `pnpm seed` and the sign-up hook both come after it — and the
--    only database that ever had such accounts already ran it. Measured rather than
--    asserted: a virgin database migrated WITHOUT 0008 and then seeded ends with
--    `organization` 1 and `member` 5, identical to the live database that did run it,
--    which is the proof that those rows come from `databaseHooks.user.create.after`
--    (src/lib/auth/index.ts) and never came from the backfill. Carrying it forward
--    would mean carrying a repair for a state nothing can now reach. Its
--    conclusion — that the role vocabulary lives in `member.role`, TEXT, no CHECK,
--    because the matrix belongs in src/lib/auth/access.ts where it can be tested —
--    survives as this sentence.
--
-- 3. It is NOT 0007's data converge or 0010's index drop being silently re-done. A
--    baseline creates the end state; the statements that MOVED an existing database
--    to it (deleting presentation quads, dropping `provenance_target`, narrowing
--    `proposal_status_check`) have nothing to do on an empty schema and are gone.
--
-- ---------------------------------------------------------------------------
-- The guard: why an already-migrated database does not re-apply this
-- ---------------------------------------------------------------------------
-- This file is not idempotent and must never be made so. `CREATE TABLE IF NOT
-- EXISTS` on a baseline is the worst available answer: it would half-converge a
-- database that is one column behind and report success.
--
-- The mechanism is in scripts/migrate.mjs, one entry in a `COLLAPSED` map: a
-- database whose `_migration` contains `0010_dead_constraints.sql` already HAS
-- everything below, so the migrator records this file as applied instead of running
-- it. Keyed on 0010, the LAST of the collapsed files, not 0001: "has 0001" means the
-- old sequence was started, and a database that stopped halfway must fail loudly on
-- `CREATE TABLE term` rather than be marked done. A virgin database has no
-- `_migration` table at all, matches nothing, and applies this file normally.
--
-- The alternative — document `pnpm migrate --reset` and let the collapse break
-- every existing database — was rejected: it is a footgun aimed at exactly the
-- databases with data in them, and adoption is five lines.
--
-- Item 11 (`proposal.approvals_required`, the duplicate slug index) is NOT part of
-- the collapse and is not assumed here: those two objects exist on an adopted
-- database and cannot exist on a virgin one, so the drops live in
-- 0004_dead_column_and_index.sql, which both paths run.

CREATE EXTENSION IF NOT EXISTS vector;

-- ---------------------------------------------------------------------------
-- Dictionary + quads (§7)
-- ---------------------------------------------------------------------------

-- One shared global dictionary for the whole database (§7): branches share terms,
-- so a branch diff is an integer set operation rather than string matching.
--
-- NULLS NOT DISTINCT is load-bearing. §7's indicative DDL wrote a plain
-- UNIQUE (kind, lexical, datatype_id, lang); under Postgres' default NULL handling
-- that lets ('literal', 'x', NULL, NULL) insert twice and the dictionary stops
-- deduplicating. Decided 2026-07-25 with the user; needs PG15+, and §8 already
-- requires 16+. scripts/schema-selftest.mjs asserts it, because a dictionary that
-- silently stops deduplicating breaks nothing that would fail a query.
CREATE TABLE term (
  id          BIGSERIAL PRIMARY KEY,
  kind        SMALLINT NOT NULL CHECK (kind IN (0, 1, 2)), -- 0 iri | 1 bnode | 2 literal
  lexical     TEXT     NOT NULL,
  datatype_id BIGINT   REFERENCES term (id), -- self-FK: a datatype IRI is itself a term
  lang        TEXT,
  CONSTRAINT term_unique UNIQUE NULLS NOT DISTINCT (kind, lexical, datatype_id, lang),
  -- Only literals carry a datatype or language, and never both (RDF 1.1).
  CONSTRAINT term_literal_only CHECK (
    (kind = 2) OR (datatype_id IS NULL AND lang IS NULL)
  ),
  CONSTRAINT term_lang_xor_datatype CHECK (NOT (datatype_id IS NOT NULL AND lang IS NOT NULL))
);

-- SPOG quads. PK is graph-first per §7, which serves the dominant access pattern
-- (everything is scoped to one named graph = one branch) and makes a branch delta a
-- contiguous range scan. The two extra indexes cover what the PK prefix cannot:
-- predicate/value lookup within a graph, and reverse traversal by object.
CREATE TABLE quad (
  g BIGINT NOT NULL REFERENCES term (id),
  s BIGINT NOT NULL REFERENCES term (id),
  p BIGINT NOT NULL REFERENCES term (id),
  o BIGINT NOT NULL REFERENCES term (id),
  PRIMARY KEY (g, s, p, o)
);
CREATE INDEX quad_gpos ON quad (g, p, o, s);
CREATE INDEX quad_o ON quad (o);

-- ---------------------------------------------------------------------------
-- Named graphs = branches (§7)
-- ---------------------------------------------------------------------------
--   urn:weave:graph:main    published graph
--   urn:weave:branch:{ulid} proposal branch
--   urn:weave:policy:{doc}  compiled policy graph
--   urn:weave:graph:prov    projected provenance
--
-- Merge replays the branch delta into main in one transaction, then marks the branch
-- merged and KEEPS it: the branch graph is the record of what was proposed and stays
-- queryable afterwards. Nothing here deletes a branch graph.

-- `status` is draft|open|merged, and that is the whole vocabulary. 0001 wrote
-- open|merged|closed and 0003 widened it to four while its own comment said the
-- binding contract (ProposalStatusSchema) is three; 'closed' appears in no schema,
-- no store query, no seed row and nowhere in public/openapi.json. A value the
-- contract cannot express and no writer can produce is not a permitted state, it is
-- an unenforced one.
--
-- `reported_approvals` is approvals GIVEN. There is no approval-event table because
-- no approval events exist: the fixture states the tally and names nobody, and
-- inventing approvers to make a COUNT() come out right would be fabricating audit
-- data in a system whose whole point is provenance. §4 forbids a stored count that
-- can DISAGREE with the rows it describes; this one has no rows to disagree with.
-- ponytail: authored tally. Ceiling: it will not move when someone approves.
-- Upgrade path the moment approving is a real action: proposal_approval(proposal_id,
-- approver_id, approved_at), COUNT() it, and drop this column.
--
-- `intent` (ProposalSchema.intent, prov:hadPlan — why this branch exists) is NOT
-- NULL with a default rather than nullable: every proposal the UI renders shows an
-- intent, and an empty one is a proposal nobody explained.
--
-- opened_label/merged_label carry what the API renders; created_at/merged_at stay
-- the real timestamps the merge path writes. See the label rule further down.
CREATE TABLE proposal (
  id                 TEXT PRIMARY KEY,                            -- ULID
  graph_id           BIGINT NOT NULL UNIQUE REFERENCES term (id), -- urn:weave:branch:{id}
  title              TEXT   NOT NULL,
  status             TEXT   NOT NULL DEFAULT 'open',
  author_id          TEXT   NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  merged_at          TIMESTAMPTZ,
  opened_label       TEXT,
  merged_label       TEXT,
  reported_approvals INT    NOT NULL DEFAULT 0 CHECK (reported_approvals >= 0),
  intent             TEXT   NOT NULL DEFAULT '',
  CONSTRAINT proposal_status_check CHECK (status IN ('draft', 'open', 'merged')),
  CONSTRAINT proposal_merged_at    CHECK ((status = 'merged') = (merged_at IS NOT NULL)),
  CONSTRAINT proposal_merged_label CHECK ((status = 'merged') = (merged_label IS NOT NULL))
);

-- One discriminated change table (§7). Atomicity across graph *and* wiki edits is
-- structural rather than coordinated: one table, one insert batch, one transaction.
-- The UI diff — triple diffs beside markdown diffs — is SELECT ... ORDER BY seq.
--
-- `reviewed` is the single thing about a staged change that is not in the change:
-- "a reviewer has ticked this one off".
CREATE TABLE proposal_change (
  id          BIGSERIAL PRIMARY KEY,
  proposal_id TEXT NOT NULL REFERENCES proposal (id) ON DELETE CASCADE,
  seq         INT  NOT NULL,
  actor_id    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  kind        TEXT NOT NULL CHECK (kind IN ('QUAD_ADD', 'QUAD_DEL', 'PAGE_UPSERT', 'PAGE_DELETE')),
  payload     JSONB NOT NULL,
  reviewed    BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (proposal_id, seq)
);

-- Conflicts (ProposalConflictSchema): a question, competing options, and a pick.
-- `pick` lives on the option as `is_picked` rather than as an index into a list —
-- an index cannot be wrong about which options exist, and an integer can. Same
-- reasoning as model_tier_option.is_selected below.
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
-- Wiki pages
-- ---------------------------------------------------------------------------
-- Branch-scoped like quads, so a proposal's page edits live on the proposal's graph
-- and merge by the same replay. §7 fixes the columns (markdown body + frontmatter
-- jsonb) but not the scoping; branch-scoping is what makes PAGE_UPSERT reviewable on
-- a branch instead of writing straight to the published page.
CREATE TABLE wiki_page (
  id          BIGSERIAL PRIMARY KEY,
  graph_id    BIGINT NOT NULL REFERENCES term (id),
  path        TEXT   NOT NULL,
  body        TEXT   NOT NULL,
  frontmatter JSONB  NOT NULL DEFAULT '{}',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (graph_id, path)
);

-- Page history COULD be derived from ordered PAGE_UPSERT rows plus read-time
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
-- Provenance — relational write path, graph read path (§7)
-- ---------------------------------------------------------------------------
-- Append-only and hash-chained here (cheap high-volume inserts, indexed by actor
-- and time), then projected into urn:weave:graph:prov so SPARQL still sees
-- provenance inside the graph.
--
-- Chain shape is not specified in §7; chosen here: ONE global chain. hash =
-- sha256 over the canonical JSON of (seq, prev_hash, actor_id, activity, target,
-- payload, created_at). A per-target chain would make tamper-evidence cheaper to
-- verify per entity but loses global ordering, which the audit ledger renders.
--
-- There is no index on `target`, deliberately. 0001 created one on the reasoning
-- that the ledger is "indexed by actor, time and target"; two thirds came true.
-- provenance_actor backs the optional actor filter in src/lib/store/activity.ts,
-- and NOTHING filters on target — the ledger read path selects the column and
-- orders by seq. An unused index on an append-only table is pure write cost on
-- every insert, forever. The moment a target-filtered query lands, add it back.
--
-- `external_id` is the seed's natural key: seeding must be idempotent against a
-- table that cannot be cleared and re-inserted, because the trigger below blocks
-- both halves of that.
CREATE TABLE provenance (
  seq         BIGSERIAL PRIMARY KEY,
  prev_hash   BYTEA, -- NULL only for the genesis row
  hash        BYTEA NOT NULL,
  actor_id    TEXT  NOT NULL,
  activity    TEXT  NOT NULL, -- PROV-O activity type
  target      TEXT,           -- IRI or wiki path the activity acted on
  payload     JSONB NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  external_id TEXT UNIQUE
);
CREATE INDEX provenance_actor ON provenance (actor_id, created_at DESC);

-- Append-only is enforced in the database, not by convention: a hash chain that the
-- app can quietly rewrite evidences nothing (docs/standards/audit-immutability.md).
-- Both halves matter — an UPDATE forges history, a DELETE erases it — which is why
-- one trigger covers UPDATE OR DELETE and schema-selftest.mjs checks each.
CREATE FUNCTION provenance_append_only() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'provenance is append-only';
END;
$$;
CREATE TRIGGER provenance_no_update BEFORE UPDATE OR DELETE ON provenance
  FOR EACH ROW EXECUTE FUNCTION provenance_append_only();

-- The presentation registry the ledger renders FROM. `provenance.actor_id` is bare
-- text by design — the ledger must be able to record an actor it knows nothing else
-- about, and a FK would make an unknown actor unrecordable — so there is
-- deliberately no FK in either direction.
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

-- ---------------------------------------------------------------------------
-- Elicitation — relational until confirmed (§7)
-- ---------------------------------------------------------------------------
-- Operational data with a lifecycle (in progress, abandoned, resumed) and high write
-- volume. A claim reaches the graph only when confirmed, and then only through the
-- proposal grammar — hence the FK to proposal_change, which is also the provenance
-- link back to the utterance that produced it. Unconfirmed chatter never lands.
--
-- The REQUEST is the thing a person is asked to do; the SESSION is what happens when
-- they start. §7 modelled only the session, so a request still 'draft' or 'sent' had
-- nowhere to live.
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

-- interview_session.technique is the ONE skill driving the live session; a request
-- can name several the interviewer is expected to draw on.
CREATE TABLE interview_request_technique (
  request_id TEXT NOT NULL REFERENCES interview_request (id) ON DELETE CASCADE,
  technique  TEXT NOT NULL,
  PRIMARY KEY (request_id, technique)
);

-- A session answers at most one request; a request runs at most one session.
CREATE TABLE interview_session (
  id         TEXT PRIMARY KEY, -- ULID
  subject_id TEXT NOT NULL,    -- the SME being interviewed
  technique  TEXT NOT NULL,    -- Claude Skill encoding the session skeleton
  status     TEXT NOT NULL DEFAULT 'in_progress'
             CHECK (status IN ('in_progress', 'abandoned', 'complete')),
  created_by TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at   TIMESTAMPTZ,
  request_id TEXT UNIQUE REFERENCES interview_request (id)
);

-- `ref` is the transcript-local utterance id ('b5', 'r2') that claims and conflict
-- options cite. `speaker_name` is needed because a session can have TWO SMEs in one
-- transcript (par-owner: Ben and Rod disagree), and `speaker` records only which
-- SIDE spoke, which is what the ai/sme check is for.
CREATE TABLE interview_utterance (
  id           BIGSERIAL PRIMARY KEY,
  session_id   TEXT NOT NULL REFERENCES interview_session (id) ON DELETE CASCADE,
  seq          INT  NOT NULL,
  speaker      TEXT NOT NULL CHECK (speaker IN ('ai', 'sme')),
  text         TEXT NOT NULL,
  said_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  ref          TEXT,
  speaker_name TEXT,
  UNIQUE (session_id, seq),
  CONSTRAINT interview_utterance_ref UNIQUE (session_id, ref),
  CONSTRAINT interview_utterance_ai_is_anonymous CHECK (speaker <> 'ai' OR speaker_name IS NULL)
);

-- confidence + technique are mandatory, not decorative: a 2025 study found an
-- interviewing LLM supplemented facts the SME never said, and tagging every claim
-- with its source utterance is the documented mitigation (.SPEC.md §4).
--
-- mutation_* and wiki_draft are what the claim PROPOSES (ClaimSchema.mutation and
-- the wiki page it would draft); neither has landed until the claim is confirmed and
-- becomes a proposal_change, which interview_claim_confirmed_has_change enforces.
CREATE TABLE interview_claim (
  id                 BIGSERIAL PRIMARY KEY,
  session_id         TEXT   NOT NULL REFERENCES interview_session (id) ON DELETE CASCADE,
  utterance_id       BIGINT NOT NULL REFERENCES interview_utterance (id),
  text               TEXT   NOT NULL,
  confidence         REAL   NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  technique          TEXT   NOT NULL,
  status             TEXT   NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'confirmed', 'rejected')),
  proposal_change_id BIGINT REFERENCES proposal_change (id),
  seq                INT    NOT NULL,
  mutation_tag       TEXT   CHECK (mutation_tag IN ('ADD', 'MOD')),
  mutation_label     TEXT,
  wiki_draft         TEXT,
  CONSTRAINT interview_claim_confirmed_has_change
    CHECK (status <> 'confirmed' OR proposal_change_id IS NOT NULL),
  CONSTRAINT interview_claim_mutation CHECK ((mutation_tag IS NULL) = (mutation_label IS NULL)),
  -- Gives the claim list a stable order AND a natural key, so re-running the seed
  -- updates a claim instead of inserting a second copy of it.
  CONSTRAINT interview_claim_seq UNIQUE (session_id, seq)
);
CREATE INDEX interview_claim_session ON interview_claim (session_id, status);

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
-- Search — one table, one query (§7)
-- ---------------------------------------------------------------------------
-- Entities (label, description, edge rationale) and wiki page chunks share one table
-- with tsvector and embedding side by side; RRF fusion is a single SQL CTE over the
-- two rankings. Adding a searchable source later means new rows, not a new query path.
--
-- embedding is NULLABLE and that is a feature: under BYO-key an install may have no
-- embedding model at all, in which case RRF degrades to tsvector-only ranking and
-- search keeps working (§7 graceful degradation). Dimension 1536 chosen 2026-07-25 —
-- the most widely supported size across providers.
CREATE TABLE search_chunk (
  id          BIGSERIAL PRIMARY KEY,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('entity', 'page')),
  source_id   TEXT NOT NULL,
  chunk_ix    INT  NOT NULL DEFAULT 0,
  text        TEXT NOT NULL,
  ts          TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', text)) STORED,
  embedding   VECTOR(1536),
  UNIQUE (source_kind, source_id, chunk_ix)
);
CREATE INDEX search_chunk_ts ON search_chunk USING GIN (ts);
CREATE INDEX search_chunk_embedding ON search_chunk USING hnsw (embedding vector_cosine_ops);

-- ---------------------------------------------------------------------------
-- Postgres -> oxigraph watermarked projection (§7)
-- ---------------------------------------------------------------------------
-- oxigraph is a derived read cache and is NEVER authoritative. Every committed quad
-- change appends here with a monotonic version; each store PROCESS records the last
-- version it applied and replays where version > that watermark.
--
-- THE WATERMARK IS PER-PROCESS AND IN MEMORY, and that correction is the most
-- expensive thing in this file. 0001 shipped a `projection_state` table with one row
-- keyed by store = 'oxigraph'; 0005 dropped it, because the store it describes is
-- `globalThis`-local to one OS process (src/lib/sparql/store.ts). With two app
-- processes — every rolling deploy has two — the shared row describes neither. B
-- cold-loads at version 100; A applies 101 and advances the row to 101; B's next tick
-- asks for `version > 101`, applies nothing, and serves stale SPARQL permanently, at
-- 200 OK, with no error and no log line. Silent divergence. The row also bought
-- nothing it claimed to: its stated job was crash recovery, but a crash takes the
-- in-memory store with it, so the next boot cold-loads the whole of `quad` regardless
-- of what any durable watermark says. So the watermark lives in the process, keyed by
-- the Store instance it describes (src/lib/sparql/projection.ts), and a process can
-- never skip work it did not do.
-- ponytail: right precisely BECAUSE the store is per-process and in-memory. Ceiling:
-- store.ts's upgrade path is a shared Oxigraph/Fuseki container, and a shared store
-- does want a shared watermark again. Upgrade path when that lands: reintroduce the
-- table keyed by the store ENDPOINT, at the same time as the store moves — never
-- before, or it re-introduces exactly the bug above.
--
-- HOW the watermark is computed is the other correction worth keeping. BIGSERIAL
-- hands out versions before commit, so a slow writer can commit version 7 after 8 is
-- already visible, and taking max(version) would skip it forever. A
-- contiguous-prefix rule ("stop at the first gap") does NOT work either: sequences
-- are non-transactional, so every rolled-back transaction — including every test run
-- — burns a version permanently and leaves a hole no writer will ever fill; the
-- projector would stall on the first one. So the watermark is snapshot-based: at each
-- poll the projector takes pg_snapshot_xmin(pg_current_snapshot()); any transaction
-- older than that xmin has already ended, so a gap below it will never be filled and
-- is safe to step over, while versions at or above it may still be in flight and are
-- left for the next poll.
-- ponytail: this lags behind the oldest running transaction. Ceiling: one long-lived
-- transaction delays projection for everyone. Upgrade path if it bites: assign
-- versions inside the transaction under an advisory lock, making them gapless by
-- construction.
--
-- Consequence for every writer, worth stating once: a quad removed without its
-- change_log row stays in every oxigraph process forever, because the projection only
-- ever replays `version >` the watermark. src/lib/db/quads.ts writes both in one
-- statement for that reason.
CREATE TABLE change_log (
  version      BIGSERIAL PRIMARY KEY,
  op           SMALLINT NOT NULL CHECK (op IN (0, 1)), -- 0 add | 1 delete
  g            BIGINT NOT NULL REFERENCES term (id),
  s            BIGINT NOT NULL REFERENCES term (id),
  p            BIGINT NOT NULL REFERENCES term (id),
  o            BIGINT NOT NULL REFERENCES term (id),
  committed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- Presentation — UI state that is not ontology
-- ---------------------------------------------------------------------------
-- Gate 3 called the seeded graph "UI state wearing ontology clothing" and the pre-P5
-- council put a number on it: of 928 quads, 139 were canvas coordinates, hex colours
-- and SVG marker config (canvasX 43, canvasY 43, color 17, shape 17, weight 8,
-- markerEnd 6, dash 3, markerStart 2) against 60 domain relationships. None of it is
-- a fact about the business; all of it is a fact about how one renderer draws the
-- business. It belongs in a table.
--
-- The API contract does not move: `x`/`y` on a node, `color`/`shape` on a kind and
-- `dash`/`markerStart`/`markerEnd`/`weight` on a connector are all still in the
-- response, assembled by src/lib/store/triples.ts from a LEFT JOIN against this
-- table instead of from the subject pivot. public/openapi.json is byte-identical.
--
-- ponytail: one narrow key/value table, not a column per property and not one table
-- per subject kind. The three subject kinds share no attributes, the whole set is
-- ~150 rows, and the read path wants exactly one `jsonb_object_agg` to slot into
-- where `subj.v` used to be. Ceiling: no types and no per-key constraints — a bad `x`
-- surfaces as a cast error in the pivot, not a rejected write. Upgrade path if
-- presentation grows beyond a renderer's own defaults: typed columns per subject
-- kind, which is the same migration written three times instead of once.
--
-- ponytail: no graph/branch column. A proposal branch holds a delta, and no branch
-- renders on the canvas today (docs/risks.md item 7 — branch graphs are empty).
-- Upgrade path when branches render: add `graph_id` + a fallback to main.
CREATE TABLE presentation (
  iri   TEXT NOT NULL, -- subject IRI: an entity, a kind class, or a connector property
  key   TEXT NOT NULL, -- 'x' | 'y' | 'color' | 'shape' | 'dash' | 'markerStart' | 'markerEnd' | 'weight'
  value TEXT NOT NULL,
  PRIMARY KEY (iri, key)
);

-- ---------------------------------------------------------------------------
-- Operational tables — .SPEC.md §10 "Gate 3"
-- ---------------------------------------------------------------------------
-- §7 models the GRAPH: quads, wiki, provenance, elicitation, search. What it does
-- not model is the operational data the BFF also serves — notifications, connector
-- config, AI config, goals, members, publish history — which is neither graph data
-- nor derivable from it.
--
-- Column shapes are derived from app/src/lib/schemas/*.ts. The zod schemas are the
-- binding contract (.SPEC.md §8), so where a schema says the field is a string the
-- column is TEXT even when a richer type looks tempting — see the label rule.
--
-- Two conventions run through everything below.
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
--    rows here, never a column. The two authored numbers that ARE stored
--    (`interview_request.reported_claims`, `proposal.reported_approvals`) each carry
--    their justification at the site, and the test is the one §4 actually states —
--    a stored count is forbidden when it can DISAGREE with the rows it describes.
--    Neither of those has rows to disagree with.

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
-- THERE IS NO `role` COLUMN HERE, and that deletion is the load-bearing decision
-- (2026-07-29). There used to be two role vocabularies: `principal.role` held a
-- DISPLAY label — 'Workspace admin' / 'Modeller' / 'Reviewer' — and was the only one
-- with an API (PATCH /api/v1/members/{id}); `member.role` held the real permission —
-- owner / steward / contributor / reader — and had no API at all. They could
-- disagree, and did: a PATCH set Liam to 'Modeller' while his permission stayed
-- `reader`, so the Members screen looked like access management and was not.
-- `member.role` is the survivor, arguing rather than asserting it:
--
--   * Only one of the two is load-bearing. `member.role` is what `can()` reads on
--     every mutating request (src/lib/auth/access.ts, src/lib/api/handler.ts) and
--     what Better Auth's own organization plugin reads. `principal.role` was read by
--     exactly one thing, the Members screen, to draw a pill.
--   * A COLUMN THAT MUST EQUAL ANOTHER COLUMN IS A COLUMN THAT WILL NOT. Keeping
--     both and writing both on PATCH restores the same drift the moment anything
--     writes one without the other — a Better Auth endpoint, a SQL fix, the P5
--     agent. Deriving the label from the permission at read time cannot drift.
--   * There was nothing to migrate FROM. No 'Workspace admin' value carried
--     information `member.role` did not already have, and where the two disagreed
--     the display label was the WRONG one by construction.
--
-- The join that replaces the column is `principal.email` → `"user".email` →
-- `member."userId"` (src/lib/store/members.ts). Agent principals have no email, no
-- user and no membership, so they fall to the literal 'agent · scoped' the fixture
-- already used — an agent holds no workspace role until P5 gives it one.
--
-- ponytail: joining on EMAIL, not on the `user_id` / `member_id` columns below.
-- Those have never been populated — neither the seed nor the sign-up hook writes
-- them — so using them would mean a backfill PLUS new linkage code in
-- scripts/seed.mjs to reach the same rows email already reaches, on both a fresh and
-- a live database. They stay, unused, and so does `is_persona`. Ceiling: two people
-- cannot share an address, and a principal whose email is not a user's shows no
-- role. Upgrade path: populate `user_id` at sign-in and join on it — the unique
-- index is already there.
CREATE TABLE principal (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('person', 'agent')),
  user_id     TEXT REFERENCES "user" (id) ON DELETE SET NULL,
  member_id   TEXT REFERENCES "member" (id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  title       TEXT NOT NULL, -- job title for a person; the principal IRI for an agent
  email       TEXT,
  initials    TEXT NOT NULL,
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

-- ---------------------------------------------------------------------------
-- Idempotency-Key replay
-- ---------------------------------------------------------------------------
-- §8 advertises safe retries on the mutating routes as a contract guarantee, and
-- `pnpm e2e` asserts it over HTTP. It used to be a per-process Map, which is a
-- promise the deployment cannot keep: a restart forgets every key, and a second
-- container never knew them. Shared storage is the only place the guarantee can
-- actually live, so it lives here rather than being deleted — deleting it would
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
