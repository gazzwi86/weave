---
type: Risks
title: Known risks and the bear case
description: The strongest arguments against the product as designed, preserved so they keep getting answered.
tags: [risks, product, strategy]
---

The reports that produced this page (`council-ai-skeptic.md`, `council-concept.md`,
`council-technical.md`) were adversarial reviews commissioned deliberately:
their job was to argue against the product as hard as the evidence allowed. They
are recorded here, in prose rather than bullet form, because `.SPEC.md` §10
already compresses them into short "remediation council" and "open questions"
blocks, and compression loses argumentative force. Every item below is tagged
**PENDING HUMAN REVIEW** in `.SPEC.md`: none of this is an accepted position,
a rejected position, or a build gate. The only reason to preserve the full
argument rather than the bullet is that a good critique should keep getting
answered as the product evolves, and you can't answer a critique you've already
flattened into a label.

## "Why not just a wiki + RAG?"

The sharpest version of this argument (`council-ai-skeptic.md`, CB-2) starts from
what the two substrates actually hold, not what the pitch says they hold. Every
ontology edge, checked across all 60 in the seed, carried only
`{source, target, connector}`: no rationale, no properties, no confidence. The
wiki, by contrast, carried the prose that actually explains _why_: "a named
customer orders 40% more often", "a rule nobody can staff on a Tuesday isn't a
goal, it's a poster." The typed graph pointed at facts; the wiki supplied the
only thing an agent could ground an answer in.

> "The 'dual substrate' is not two complementary halves: it's a thin typed
> index (the ontology) pointing at the actual knowledge (the wiki)... the wiki
> isn't the supplement, it's the product; the ontology is metadata on top of
> it." (internal review note, `council-ai-skeptic.md`)

The review's own citation sharpens the threat: Anthropic's guidance that a
knowledge base under roughly 200k tokens can skip RAG entirely and go straight
in the prompt. A single café's whole knowledge base fits comfortably under that
line. If a wiki plus a competent retrieval index gets 80% of "grounded answers"
at 5% of the RDF/OWL/SHACL complexity, the semantic stack has to earn its keep
somewhere concrete, not just as tidy design.

The counter-move already taken: edges now carry an optional `rationale` field
(`app/seed/data/graph.json`, added 2026-07-25, present on 23 of 60 edges, weighted
toward governance `influences` edges): a typed relationship now carries
retrievable justification independent of wiki prose. That is a real, first
answer to the critique: an MCP agent asking "why must card data stay in
Square's scope?" can now get something back from the edge itself, not only from
a paragraph elsewhere. It is honestly a first step, not a closed argument: the
thickened edges are still a minority, and the review's proposed discriminator
("show me one MCP query where the typed ontology demonstrably beats
wiki-chunks + RAG") still has no MCP server behind it to test against. The
question stays open until the ontology carries value a hybrid-RAG index
genuinely can't replicate.

## Fast-for-SME vs safe-HITL

The pitch is "build an ontology quickly, as a non-expert." The modelling
language underneath is BPMN 2 plus ArchiMate plus the W3C RDF stack: 17 kinds,
8 typed connectors with names like `serving`, `assignment`, and `influences`.
A café owner does not know "Serving" from "Assignment", and the human-in-the-loop
safety model requires exactly that owner to review changes in their lane before
merge. You cannot review, in a governance sense, what you cannot read.

The team already hit this in practice, not just in theory: feedback flagged
that a new-type "shape" field ("`bellbird:TaskShape`") meant nothing to a
novice, and that version diffs were "too RDF-technical," prompting an
"Explain this change" AI button as the fix. The pattern is worth naming
plainly:

> "Every time expertise leaks through, the fix is 'add an AI button to
> translate it.' That means the AI is not an accelerant on top of an easy
> tool: the AI is load-bearing cover for a tool that is intrinsically
> expert-only." (internal review note, `council-ai-skeptic.md`)

`council-concept.md` sharpens this into a labour-economics argument, not just
an accuracy risk. The SME-interview mechanism exists because the team correctly
anticipated nobody would hand-author RDF/SHACL. But the fallback (an AI
interviews the SME, stages a mutation, someone else reviews it) adds a
_second_ unpaid governance job (the reviewer) on top of the first (the
interviewee), for content the elicitation research itself flags as
accuracy-risky (an interviewing LLM has been observed supplementing facts the
SME never said). Two unpaid governance jobs is a heavier ask of a small
business than the actual status-quo competitor: not documenting anything at
all. Fast-for-SME and safe-HITL genuinely pull in opposite directions, and the
AI translator meant to reconcile them is unbuilt.

## Segment commitment

`council-concept.md` traces a specific, checkable mismatch: the design borrows
Palantir's _ceremony_ (branching, proposal review, an Ontology Manager, SHACL
severity gates, a 3D WebGL strata explorer) while missing both reference
models' actual differentiators. Gotham's core value is its access-control and
data-compartmentation (marking) model; nothing in the design compartmentalizes
data by clearance. Foundry's core value is live pipeline integration and
lineage from source systems; ingest here is file-upload-to-mutation-queue, not
a live pipeline. Against an SMB buyer, the same design is missing the opposite
thing: a genuine zero-ceremony path (type a fact, save it, done) that a solo
operator would actually want.

> "The product picked Palantir's ceremony... without Palantir's substance...
> and without SMB's requirement of near-zero ceremony. That's the worst
> combination of both reference points, not the best of both." (internal
> review note, `council-concept.md`)

The suggested highest-leverage move is not to add more of either reference
model but to pick ONE: commit to a mid-market/enterprise buyer with a real
IT/ops/compliance team and keep the governance machinery, dropping the
coffee-shop framing that misleads about scale, or commit to the SMB buyer and
cut branching/proposal/SHACL-severity/3D down to an optional "team mode," with
a single AI-chat-to-fact flow as the default. Building toward both segments at
once is the one option the critique rules out.

## Apparatus vs stage

`council-ai-skeptic.md` (W-5) and `council-technical.md` both note, independently,
that the engineering apparatus around the prototype is substantial: RFC 9457
problem+json, RFC 5988 Link pagination, RFC 7644 SCIM filtering, a chaos-fault
injection layer, CRAP maintainability scoring, OpenAPI generation with a
drift-check, and an OpenTofu AWS module, wrapped, at the time, around a prototype
whose mutations lived in process memory. The schema-shape questions that critique
named (dictionary encoding, named-graph identity, proposal atomicity) are now decided
and built, so the stage has caught up with the apparatus. The surviving half of the
argument is about sequence: contract-first is a defensible strategy; contract-first
_ahead of_ the
feasibility spike that would prove the core premise (a real MCP round-trip
against real data) risks building the loading dock before confirming the
building fits the lot.

## Technical honesty notes

`council-technical.md` verified the architecture by grep rather than by
trusting the README, and the split genuinely holds: templates stay pure,
containers stay thin, no upward layer imports exist in practice. But it also
found the enforcement is thinner than the discipline suggests. Layer ordering,
the containers-pure rule, and the no-barrel-files convention are
convention-enforced only: nothing in tooling stops a future change from
importing `@ui/organisms` into a molecule. The one rule with actual lint teeth
is a `no-restricted-imports` block on route handlers in `eslint.config.mjs`.
Everything else holds today because the people writing the code are
disciplined, not because a gate would catch a violation.

The CRAP scope gap this section also named is closed: coverage now spans `src/ui`,
`src/lib` and `src/app`, so route handlers and store logic feed the headline number.
The layering finding stands, and it is not a defect in what was built: it is an honest
limit on how much the current gates guarantee, worth keeping visible so nobody mistakes
"the gate is green" for "the whole system is covered."

---

## Pre-P5 council review (2026-07-25)

Five reviewers (product sceptic, architecture sceptic, security/ops, UX/personas,
semantics) read the repo and worked the running stack. Findings below are ranked by
what they cost if ignored, with the orchestrator's verification noted. Two were checked
and found **wrong**; they are recorded as such rather than quietly dropped, because the
reasoning built on them was otherwise good.

### Verified defects: all closed

1. **`/api/v1/*` required no authentication, including writes.** Confirmed live:
   `PATCH /api/v1/members/liam` with no session returned 200 and persisted;
   `POST /api/v1/glossary/terms` returned 201 and wrote to the graph;
   `GET /api/v1/interviews` returned verbatim SME transcripts. This was a deliberate
   decision recorded in `src/proxy.ts` and it was wrong: it was argued as exposing
   reads, and it exposed role escalation and arbitrary graph writes. **Closed:** every
   `/api/v1` route but `health` requires a session, and 401 is a contract test.
2. **The oxigraph watermark is shared but the store is per-process.** `projection_state`
   is one row; the triples live in `globalThis`. A second process advances past rows it
   never applied and serves stale SPARQL permanently, at 200 OK, silently. Two processes
   occur during any rolling deploy. **Closed:** the watermark is per-process, and a
   divergence is reported rather than hidden.
3. **`/api/v1/health` cannot see any of this**: it returns `{status:"ok"}`
   unconditionally, never touching Postgres or reporting projection lag. Every silent
   divergence this architecture can produce is invisible to a load balancer or an
   on-call human. **Closed:** health reports projection lag and divergence, and answers
   503 when the store has diverged.
4. **RFC 9457 `internal` problems echo the raw `Error.message`** to unauthenticated
   callers, a reconnaissance aid. **Closed.**
5. **`BETTER_AUTH_SECRET` ships a placeholder default in compose.** Nothing enforces an
   override, so every careless self-host would share one session-signing secret
   published in this repo. **Closed:** compose declares it with no default and refuses
   to start without one.

### Verified gaps between the spec and what exists

6. **There is no OWL/RDFS layer.** Zero `owl:` triples, zero `rdfs:range`, four
   `rdfs:domain` triples total and none on the eight connectors. §6 claims RDFS/OWL 2
   buys consistency checking, unsatisfiable-class detection and justifications for a
   "Why?" panel. Nothing to reason over exists. What is stored is a property graph in
   RDF serialisation.
7. **Branch graphs contain no quads.** Proposals reference `urn:weave:branch:*`, but
   only `urn:weave:graph:main` has rows. A branch is indistinguishable from a
   nonexistent graph via SPARQL; SHACL cannot validate one (the validator needs class
   definitions that live in main); the triple diffs in the UI are authored strings with
   no graph backing. **Closed 2026-07-30 (P5):** staging writes real quads into the
   branch graph (adds) and its tombstone graph (retractions), a diff is a set
   operation over them, SHACL validates a branch against main's definitions and merge
   blocks only the violations it introduces; the full open → stage → SHACL-block →
   merge → provenance round trip runs as a DB-gated test
   (`src/lib/store/roundtrip.test.ts`).
8. **PROV-O is not implemented.** `urn:weave:graph:prov` is empty and
   `prov:Activity` / `prov:Agent` / `actedOnBehalfOf` / `hadPlan` appear nowhere in the
   codebase. **Closed:** the hash-chained ledger is projected into `urn:weave:graph:prov`,
   so provenance is queryable inside the graph as §4 requires.
9. **The shape vocabulary and the model vocabulary are disjoint.** Shapes validate
   `dataClassification`, `riskClassification`, `allergenMatrix`, `masking`; the graph
   contains none of those predicates. Nothing validates that a shape's path corresponds
   to something the model writes, so a workspace can run a green-looking governance
   layer forever while checking predicates nobody asserts. The live consequence is
   visible on the governance page: `CardDataShape` reports `field/card-pan` failing
   beside its own note reading `Passing — card_pan is tokenised`.
10. **The graph holds more presentation than knowledge.** Of 928 quads, 60 are domain
    relationships and 139 are canvas coordinates, colours and SVG marker config. Gate 3
    flagged this as "UI state wearing ontology clothing"; the seeded database is that
    critique made numeric. 6 of 43 nodes carry a description; 2 carry any properties.
11. **The seed violates the repo's own binding standard.** `semantic-web.md` mandates
    class/concept punning: one URI that is both `owl:Class` and `skos:Concept`,
    explicitly "do not introduce a separate linking property". The seed uses separate
    URIs joined by `weave:describes`.
12. **"Search Around"** (§5 calls it "the core pivot gesture") did not exist in the
    codebase. **Closed:** per-link-type expansion is in the Explore inspector.

### Checked and found wrong

- **"No write endpoint has ever existed."** False. `glossary/terms`, `members/[id]` and
  `proposals/[id]/changes` all export writes, declared `export const POST = withChaos(…)`
  rather than `export async function POST`, which is what the reviewer grepped for. Two
  were executed by hand during this review. The _surviving_ half of the point is real
  and is item 7: staging a change works, merging one has never happened, because branch
  graphs hold nothing.
- **"The demo credentials do not work."** True at the moment it was checked, and
  transient: a concurrent agent had run `migrate --reset && seed`, which drops
  hand-created accounts. The E2E harness now provisions the four persona accounts on
  first run. The underlying observation stands as item 13.

### Open questions for a human

13. **A fresh `docker compose up` produces no sign-in-able account.** CLOSED. The seeder
    has an auth path now: `seedAccounts` (`app/scripts/seed.mjs:799`) creates a real
    Better Auth account for every person in `members.json` on seed, independent of the
    E2E harness, so the demo is reproducible without running the test suite. The
    original finding stands as the reason it exists.
14. **Absence of record is indistinguishable from absence of fact.** "Which systems have
    no owner" returns 6 of 9 components, every one of which obviously has an owner at a
    real café. The graph reports its own incompleteness and calls it a governance
    finding. For a new customer whose graph is empty, every dashboard reads as noise.
15. **Nobody in the seeded organisation can perform the ceremony.** The reviewers are a
    chef and an accounts clerk, adjudicating triple diffs on a POS integration and an
    ArchiMate `Serving` edge. §3's two-tier framing is honest but concentrates all
    judgement in one model owner, who becomes the throughput ceiling for every
    contribution path. **Decided 2026-07-28: the role now has a name.** The Steward is
    the ontology owner in the RBAC rank (`docs/standards/rbac-multi-tenancy.md`);
    merge, publish and SHACL-shape edits are Steward-and-Owner-only, and the first user
    to sign up becomes Owner, so a deployment is never ownerless. That answers the
    _naming_ half of this finding, not the _staffing_ half: nothing assigns a human to
    the Steward seat in the seeded Bellbird organisation, and nothing budgets the
    throughput cost the role concentrates. **Decided 2026-07-29:** the Members screen's
    two role vocabularies (a cosmetic `principal.role` label the screen edited, and the
    real `member.role`/rank it did not) are merged into one, and controls a role cannot
    use are disabled with a stated, keyboard/screen-reader-reachable reason rather than
    hidden. **Both are built**, and the bootstrap grant is Owner alone: the rank makes a
    paired Steward grant meaningless. RBAC enforcement remains server-side; the UI
    decision is honesty, not a second security boundary. The staffing half of the finding
    is still open: nothing assigns a human to the Steward seat.
16. **The self-drift detector still has no named human owner.** The Steward role
    (decided 2026-07-28, `docs/standards/rbac-multi-tenancy.md`) is the natural owner of
    a detector that watches the model's own rot, but no deployment has assigned a
    specific human to Steward yet. Combined with 14, the failure mode is concrete
    rather than folkloric. **The detector itself shipped 2026-07-30** (P5:
    `src/lib/drift/`, on-demand Steward action, findings as claim cards on Overview);
    the staffing half of this finding still stands.
17. **Governance numbers: the fix is not to enrich the seed.** Real validation reports
    11 violations and 3 warnings where the fixture authored 5 and 1. Two reviewers
    independently argued that a governance product whose demo data conforms to its own
    shapes proves nothing: showing real gaps is the value proposition. What must go is
    the _contradiction_: authored pass/fail prose rendered beside computed results.
    CLOSED. `governanceSlice` computes `targets` and `fails` on demand and stores
    neither, as `app/src/lib/store/governance.ts:5` says outright, and the seed no
    longer loads authored counts. What remains is the honest gap: a validator that
    throws reports "not validated yet" rather than inventing a number.

### What the day's work did and did not buy

`git diff --numstat 86b9408 HEAD` puts ~5,200 added lines into `app/src/lib` and ~180
into `app/src/ui`. Absent from `package.json` at review time: any MCP SDK, the Claude
Agent SDK, and `pg-boss`. §1 says the MCP server is "the product surface rather than an
integration"; it had no dependency and no code, while the 3D canvas had three. The
Postgres quad store is careful work whose feasibility was never in doubt.
**Superseded 2026-07-30 (P5):** `@modelcontextprotocol/sdk` and `pg-boss` are
installed and live (`/api/mcp` with 9 tools, in-process job worker); the Claude Agent
SDK was evaluated and deliberately rejected for the interview engine (it shells out to
a CLI binary: see `.notes` finding in `src/lib/interviews/engine.ts`). The product
risk (does a typed graph beat retrieval, will anyone maintain the model) remains
untouched by any amount of backend, as the council said.

### The two recommendations worth acting on before P5

- **One end-to-end mutation round trip.** Open a proposal branch as a real named graph,
  stage an ADD into it, have SHACL block it on a real violation, merge it, watch the
  published graph change and the provenance chain extend. That single spike exercises
  items 7, 8 and 9 at once and is worth more than the rest of the MVP list, because it
  is the claim the product is sold on and it has never run. **Done 2026-07-30:** runs
  green as `src/lib/store/roundtrip.test.ts` against the live database.
- **Design P5 to the review budget, not the extraction rate.** Ingest and Interviews
  generate claims at machine speed into a queue with a human bottleneck and no named
  owner. The predictable failure is that someone proposes a confidence threshold above
  which claims land automatically. The moment that ships, the wedge is gone: the model
  is no longer something agents can be trusted to act on, it is a wiki with an audit
  trail saying an AI approved itself.

### UX reviewer additions (same council, 2026-07-25)

18. **Ask silently ignored free-text questions**, because no query endpoint existed.
    **Closed 2026-07-30 (P5):** `POST /api/v1/query` executes SPARQL on the read-only
    path, and `POST /api/v1/ask` closes the plain-language half: a guarded generated
    query (one automatic repair), shown inspectably, with an empty result named a
    data-coverage gap rather than retried into noise.
19. **The accessibility gate did not exist**: the standard claimed a zero-violations
    axe gate with no axe dependency anywhere in the repo. **Closed by building it:** axe
    runs in `pnpm e2e` across ten surfaces at zero violations, and
    `docs/standards/accessibility.md` records what is covered. This finding is the
    template for the rest: a document describing a control that does not exist is worse
    than silence.
20. **The glossary review drawer lacks the two things a reviewer needs.** Clicking a term
    opens a working drawer with a Confirm action, but shows no confidence score and no
    link to provenance, while the full PROV-O record, including `prov:hadPlan` and the
    prompt text, sits in the activity ledger. The sign-off decision is made in one place
    and the evidence lives in another.
21. **The "connect a key" degraded state could not be verified.** §7 promises AI
    surfaces show a connect-key state when unconfigured. **Closed 2026-07-30 (P5):**
    keys are real now (encrypted per workspace, Owner-managed via
    `POST /api/v1/models-config/key`, env override for self-hosters);
    `ConnectKeyNotice` is wired to Ask, Import and Interviews, and model-backed routes
    answer 400 with the connect-a-key problem detail when none is connected. The seed
    still ships with a provider connected, so the path is only reachable by unsetting
    the key deliberately.
22. **No observable empty-graph state.** There is no story or fixture for a zero-entity
    workspace, so the genuine first-run experience (the one item 14 says is decisive)
    has never been looked at.

Two findings the UX reviewer raised and then retracted after re-testing: entities
row-click and glossary row-click both work. Recorded because the retraction is the
useful part: both were plausible and both were wrong.
