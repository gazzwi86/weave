# Epic: Axioms and a reasoner (revision 2, reviewed 2026-08-02)

Handoff document. Written 2026-08-01, adversarial review pass plus execution
detail added 2026-08-02. Intended for a fresh session, and for mid-capability
implementation agents picking up one phase at a time.

**How to read this.** Part I (sections 1 to 17) is the architecture: context,
decisions, data model, standards. It exists so settled questions stay settled.
Part II (sections 19 onward) is one execution guide per phase: ordered tasks,
signatures, named tests, precedents, non-goals and gates. An agent executing
phase N reads Part I sections 1 to 8 plus its own guide, and can ignore the
rest.

**Corrections made in the 2026-08-02 review pass** (each is applied inline and
listed here so nobody re-imports the original error):

1. **Migration numbers were wrong.** `0022_ai_cost.sql` already exists on main.
   The plan's `0022_axioms.sql` and `0023_drop_shacl_shape.sql` collide. They
   are now **`0023_axioms.sql`** and **`0024_drop_shacl_shape.sql`**
   throughout. This is exactly the collision the parallel-fan-out memory warns
   about; whoever runs Phase 1 must re-check `ls app/migrations/` first and
   renumber again if needed.
2. **The 0024 guard clause was a fresh-install killer.** "Refuse the drop if
   `axiom` has zero check rows" fails every fresh environment, because
   migrations run before seed and a fresh database legitimately has zero
   axioms. The guard is now: refuse only when `shacl_shape` has rows AND
   `axiom` has none, i.e. only when there is something to lose.
3. **Rule bodies must not name a graph.** §7.2 had rule bodies hard-code
   `GRAPH <urn:weave:graph:main>` while §7.5 ran branch previews through
   `loadBranchView(x, branch, branch)`, which re-graphs every quad under the
   branch IRI. Those two together mean every rule matches nothing on a branch
   and the preview silently derives zero. Fixed: rule bodies are graph-free,
   `GRAPH` and `FROM` join the monotonicity denylist, and the runner injects
   `GRAPH <g>` itself. §7.2 and §7.3 updated.
4. **Nothing loaded the shapes at validation time.** After the swap, shapes
   live in `urn:weave:policy:*` named graphs, but the merge gate's store comes
   from `loadDeltaView`, which loads main only, and `loadBranchView` loads
   main plus branch. Neither carries a policy graph. The validator takes the
   shapes as a separate store anyway, so the fix is a `loadPolicyStore(x)`
   helper called on the same `Executor` (so it sees uncommitted staging
   context) and passed alongside the data store. §8.2 updated.
5. **`axiom_exception`'s primary key lost information.** `PK(axiom_iri, s, p,
   o, o_kind)` collides two literals with the same lexical form but different
   datatype or language. The key now includes `o_datatype` and `o_lang`
   (empty-string sentinel for null, since Postgres PK columns are NOT NULL).
6. **The resolver dedupe is a two-file job, not three.** `insights/suggest.ts
   resolveChange` (63 to 92) resolves against an in-memory `EvidencePack` and
   issues no SQL; it is not a third copy of `lookupDefined`/`resolveEntity`.
   The shared seam extraction covers `ingest/extract.ts` and
   `interviews/engine.ts` only (engine.ts:219 already admits the mirror). §9
   updated.
7. **`access.ts:40-49` says something else.** The comment names the *planned
   MCP agent role* as the future rank-ladder break, not today's ungated read
   tools. The open question (§10, §17.2) stands, but the citation was wrong.
8. **No `INFER` change tag.** `ChangeTagSchema` is a frozen contract enum
   (`ADD | MOD | DEL | PAGE`; the schema's own comment says the frozen fields
   stay exactly what they were). Applying a derivation batch stages ordinary
   `ADD` changes whose `note` names the axiom, on a proposal whose provenance
   (`prov:wasGeneratedBy`) names the rule. Merge needs no new tag semantics,
   only a post-merge cleanup step. §19.7 (Phase 4 guide) has the detail.
9. **"No field changes" on `ValidationResult` was overstated.** The interface
   keeps its shape, but: `sourceShape` becomes an IRI (governance keying and a
   deep link change), `value` starts carrying real values for the new
   constraint types (it is `string | null`, so no contract break, but the
   `— (absent)` mapper path stops being the only path), `ShapeReport.targets`
   must be computed separately because the engine does not report a
   denominator, and `applicable` is a new additive field. §8.2 updated.
10. Small citation fixes: `store/governance.ts` says "seven constraint types
    offered, engine executes two", it never says "six unreachable" (the
    arithmetic holds, the quote did not); the export determinism test pins
    sha256 equality, not raw bytes (equivalent in practice).

**Scope recommendations from the review** (objections to binding decisions are
marked as such, not silently applied): see §18.

---

## 1. Context: why this exists

`.SPEC.md` §6 promises a W3C stack where each standard buys a capability. An
audit on 2026-08-01 found the build has not met three of those promises.

| §6 promise | Reality |
|---|---|
| OWL 2: "reasoning, consistency, unsatisfiable classes, justifications, a Why? panel", inferred shown dashed | **No reasoner exists.** `ui/templates/activity/activityDerive.ts:89` says it outright: "NOT entailment: no reasoner runs in this codebase". `scripts/graph-triples.mjs` emits `owl:Class`, `rdfs:subClassOf`, `rdfs:domain/range` and one `owl:inverseOf`: nothing consumes them. |
| SHACL: validation "built 1:1 on `sh:ValidationReport`", "NodeShapes drive form generation" | **Hand-rolled, two constraints.** `lib/shacl/shapes.ts` parses a display string (`sh:path X · sh:minCount 1`); supports exactly `sh:minCount` and `sh:hasValue`. Everything else throws. No form generation. |
| Turtle as the walk-away guarantee | **Export only.** Nothing parses Turtle. Weave cannot read its own output, nor an ontology a customer already owns. |

**Correcting an earlier claim made in the session that produced this plan:**
PROV-O was said to be UI text only. That is wrong. `lib/store/provenance.ts`
projects real PROV-O into `urn:weave:graph:prov`: activities, agents, qualified
associations, `prov:hadPlan`, `prov:actedOnBehalfOf`, delegations. **No PROV work
is in this epic.**

**Consequence.** The product's thesis: the graph carries the axioms an agent
reasons over before acting: is not implementable today, because the rules are not
in the graph in a form anything can execute.

**Outcome wanted.** The graph carries its own axioms. Weave derives facts from
them, checks them, explains them in plain English, and serves them to agents over
MCP. A steward sees what a rule would do before it happens.

---

## 2. ELI5

**Axiom** = a rule that lives in the graph, not in our code. Three kinds:

| Kind | Plain English | Example |
|---|---|---|
| **Check** | "must be true, shout if not" | Every component has an owner |
| **Derivation** | "if this, then also that": *creates* a fact | A component someone owns is governed |
| **Vocabulary** | "these words relate like so" | Nothing is both a Task and a Gateway |

**Reasoner** = a loop. Run every derivation. Anything new appear? Run again. Stop
when nothing new appears. That is the whole idea.

**Why it terminates.** Only if rules are *monotonic*: they add facts, never remove
them, and never invent new names. Ban `NOT EXISTS`, `MINUS`, `BNODE()`,
`BIND(IRI(…))` and aggregates **at save time**, and the loop provably finishes at
one unique answer regardless of rule order. Settled Datalog result.
**Correctness comes from the restriction, not from clever code.** Most important
sentence in this document.

**Asserted vs derived.** Asserted = a human or proposal put it there. Derived = a
rule concluded it. You change a derived fact by changing the rule.

**Vocabulary axioms are data, not rules.** `owl:inverseOf` is a *fact* that a
fixed, code-owned rule (`prp-inv1`) reads. So the Vocabulary tab edits ordinary
main-graph triples through the ordinary proposal grammar: **no new write path,
no rule authoring UI.** This is the single largest simplification in the design.

---

## 3. Binding decisions (2026-08-01 MCQ round, do not re-litigate)

1. **Own reasoner, no runtime reasoning dependency.** Each rule is a SPARQL
   CONSTRUCT; oxigraph already runs them. Fixed-point loop with caps. Covers the
   OWL 2 RL subset plus SHACL-AF `sh:SPARQLRule` / `sh:TripleRule`.
2. **`eyereasoner` as a CI oracle, `devDependency` only.** Differential test:
   same rules, same fixture, our runner vs EYE, assert identical derived sets.
   Plus W3C OWL 2 RL conformance cases. Production ships one reasoner.
3. **Review by rule, not by fact.** One card: "fires on 43 facts across 12
   entities". Preview and drill in as plain-English sentences; exclude individual
   facts (persisted as an **exception**, never re-proposed); edit the rule and
   re-preview; **Apply** stages the surviving batch as ONE proposal attributed to
   the rule. 43 facts is one decision, not 43.
4. **`MODEL → Axioms`, four tabs: Checks, Derivations, Vocabulary, Questions.**
   Absorbs the rules half of today's Constitution rules page; see §4 finding (d)
: the other half must not be orphaned. *Amended 2026-08-01: three tabs became
   four when competency questions were brought into the epic (§16.2). One page
   holds everything the model must obey and everything it must be able to
   answer.* The CRAP consequence is not optional: see §15.
9. **`MODEL → Agent permissions`**, a matrix view over every task: agent-executable
   / human-only + reason / escalation target / escalation window. Bulk edit, not
   entity-by-entity, because a per-entity form is how this never gets filled in.
10. **`compile_policy` targeting Cedar only.** One renderer, not two. Cedar is
    default-deny, order-independent, formally analysable, and the engine AWS put
    inside Bedrock AgentCore Policy: the single highest-leverage target. Rego is
    explicitly deferred so the maintenance stays bounded.
11. **Code binding is in scope as a new surface for the SAME buyer.** No §2
    segment amendment: the compliance owner who must evidence PCI also must
    evidence that agent-generated code obeys it.
5. **Core SHACL over oxigraph, no second engine.** *Overturned 2026-08-04 by G1,
   the query engine ruling. The original decision was to adopt `shacl-engine`;
   the human ruled two engines, oxigraph in production and EYE in dev only.*
   Shapes still become SHACL RDF in policy named graphs, exactly as planned: what
   changes is who executes them. The existing validator grows from two constraint
   components to the seven the rule drawer already offers, all as SPARQL over
   oxigraph. `shacl/shapes.ts` still dies, because shapes stop living in a table.
   What we give up: `sh:sparql` constraints and SPARQL targets. `constraints_for`
   wants them and does not need them. The measured cost of the alternative is in
   `.claude/plans/axioms-dependency-audit.md`: 396 new runtime packages, 79 MB,
   243 of them a second SPARQL engine.
6. **One new prompt asset `axiom.propose`** over documents, transcripts and wiki.
   Loads only the **relevant slice** of the ontology. Compiled by the real engine
   before a human sees it. **Bidirectional in interviews**: a drafted axiom feeds
   the probe prompt so the next question confirms or refutes it.
7. **Warehouse harvest via editable R2RML**: default mapping per connector type
   ships as data, editable per workspace, run by an executor we build.
8. **New MCP tools** so an agent can ask what constrains an entity and whether an
   action is permitted.

---

## 4. Findings that change the shape of the work

Verified during design, re-verified 2026-08-02. Each one moves the plan.

**(a) The SHACL targeting change is a no-op.** All 21 kinds subclass *abstract*
stratum classes (`GenericsElement`, `BehaviourElement`, `TechnologyElement`,
`DataElement`, `MotivationElement`, `TriggerElement`). **No kind class subclasses
another kind class.** So `sh:targetClass weave:Field` under real
`rdfs:subClassOf*` semantics returns exactly what today's exact `rdf:type` match
returns. The 5 seeded shapes' target sets and violation counts are identical
before and after the swap. Phase 1 is far lower risk than it looks. What *does*
move numbers is the `assertPathOccurs` change: see §8.4.

**(b) `oxigraph.parse()` handles Turtle with blank nodes.** Verified against the
installed version. So shapes, OWL restrictions and R2RML mappings are all
authored as **ordinary Turtle**, parsed with a dependency we already ship, and
skolemised on the way into staging. No new parser, no hand-rolled RDF syntax.

**(c) `Activity → Inference runs` already exists**:
`(workspace)/activity/runs/page.tsx`, filtered on `?type=reasoning`, and
`ActivityTypeSchema` already has `"reasoning"` (`schemas/activity.ts:12`). It
renders whatever the ledger has, which is nothing. Derivation runs get a UI for
free by writing `recordActivity({ activity: "reasoning" })`.

**(d) The gap I missed.** `/governance` holds **Documents and Statements** as
well as Rules. "Delete the Constitution rules page" orphans `DocumentsPanel`,
`StatementsPanel` and three drawers. **Resolution: relabel, do not delete.** The
sidebar item becomes **"Policy sources"** at `/governance`, keeping Documents and
Statements and losing only its Rules tab; `/governance?tab=rules` redirects to
`/axioms?tab=checks`. The page called "Constitution rules" ceases to exist and
its rules move to Axioms: decision 4 satisfied in substance, smallest diff. The
literal alternative is a five-tab Axioms page, which breaks both decision 4 and
the CRAP budget.

**(e) `insight_card.kind` is plain `TEXT` with no CHECK** (`0016_insights.sql:32`),
so new card kinds need **no migration**: only the zod enum and the label maps.

**(f) NEW 2026-08-02: rule bodies are graph-free and the runner injects the
graph.** See correction 3 in the header. The runner composes
`SELECT * WHERE { GRAPH <g> { body } }` and adds derived quads under the same
`g`, so main runs and branch previews use identical rule text and chaining works
in both. `GRAPH` and `FROM` are banned tokens in a rule body.

**(g) NEW 2026-08-02: validation needs a shapes store, explicitly loaded.**
`loadDeltaView` and `loadBranchView` never load policy graphs (verified in
`sparql/branch.ts`: the `SELECT_VIEW` graph lists are `[main]` and
`[main, branch, branch:del]`). `validateGraph` gains a shapes source:
`loadPolicyStore(x)` unions every `urn:weave:policy:*` graph into one store on
the caller's `Executor`, inside the merge transaction where it matters.

**(h) NEW 2026-08-02: helpers the reasoner reuses are not all exported.**
`stripLiteralsAndIris` and `assertWithinLimits` are module-private in
`sparql/store.ts`. Phase 2 exports them (rename-free, one-line change each)
rather than copying them.

---

## 5. Standards conflicts to resolve in-spec

`docs/standards/semantic-web.md` is binding and currently disagrees with the code.

| Conflict | Resolution |
|---|---|
| IRI table says `weave:graph/<semver>/inferred`; code uses `urn:weave:graph:main`, `urn:weave:branch:{ulid}`, `urn:weave:graph:prov`. | Code wins. Fix the standard's IRI table in the same diff. |
| Standard targets **OWL 2 DL** and says "run HermiT in CI"; we build an **OWL 2 RL** rule runner, and HermiT was never run. | State both honestly: the *ontology* stays DL-shaped as authoring discipline; the *reasoner* implements RL entailment, sound but incomplete for DL. Delete the HermiT sentence: it describes work nobody will do. |
| Standard: "ODRL policy enforcement is **not** in scope… generated code that depends on ODRL violates this standard." | Standard wins. **`may_i` is built on SHACL, not ODRL.** No `odrl:` triples. |
| Standard requires a shape's `sh:path` occur at least once in its target graph (`assertPathOccurs`): a *standard-level* rule. | Survives the swap, in better form. See §8.4. |
| Standard blesses blank nodes for anonymous shapes; `StagedTripleSchema` has none. | Deterministic **skolemisation**. §6.4. |
| `.semgrep/weave.yml` enforces a fixed writer list for `urn:weave:graph:main`. | Unchanged. Derived facts go to `urn:weave:graph:derived`; applied ones reach main only through merge, which is already a seat. |

---

## 6. Data model

### 6.1 Named graphs

| Graph | New? | Contents | Exported? |
|---|---|---|---|
| `urn:weave:graph:main` | no | asserted facts **+ OWL vocabulary axioms** (`owl:inverseOf`, `owl:disjointWith`, `owl:FunctionalProperty`, `rdfs:subClassOf`, `owl:equivalentClass`) | yes |
| `urn:weave:policy:{doc}` | **now used** (named in a 0003 comment, dormant: nothing writes it today) | SHACL RDF: NodeShapes with constraints (Checks) and with `sh:rule` (Derivations), sourced from governance document `{doc}` | yes |
| `urn:weave:policy:workspace` | new | axioms not tied to a document | yes |
| `urn:weave:graph:derived` | new | inferred facts awaiting review | **NO** |

Vocabulary axioms sit in `main` because they are data for the fixed OWL RL rule
table, not rules. That is what removes an entire graph, an entire write path and
the Vocabulary tab's authoring UI from the epic.

**Export trap.** `lib/export/index.ts listGraphs` is **unfiltered** (a bare
`SELECT DISTINCT` over every graph term), so `urn:weave:graph:derived` would
silently enter every tarball and break `index.test.ts`'s sha256-determinism
assertion *non-deterministically* (contents depend on when a run last fired).
Add `NON_EXPORTED_GRAPHS` and a test that a graph named there never appears.
Policy graphs **do** export: a portable constitution is the point.

### 6.2 Migrations

**Renumbered 2026-08-02.** Highest existing is `0022_ai_cost.sql`, not 0021.
Migrations are immutable (`.claude/rules/migrations.md`). Re-check the directory
before landing; renumber again if something else got there first.

**`0023_axioms.sql`**: DDL only, nothing breaks:

- `axiom(iri PK, kind CHECK IN ('check','derivation','vocabulary'), label, graph,
  enabled, severity, source, quote, confidence, created_by, created_at,
  updated_at)` plus `CHECK ((kind='check') = (severity IS NOT NULL))`.
  **The axiom's body is never here**: the SHACL/OWL RDF lives in the policy
  graph, which is the one source of truth. Two copies of a rule is how a rule and
  its enforcement disagree.
- `axiom_exception(axiom_iri FK CASCADE, s, p, o, o_kind, o_datatype, o_lang,
  reason, excluded_by, created_at,
  PK(axiom_iri, s, p, o, o_kind, o_datatype, o_lang))`: keyed by the full
  **conclusion** term identity, so the same fact is never re-proposed however
  many runs fire, and two literals differing only in datatype or language do not
  collide. `o_datatype` and `o_lang` are `NOT NULL DEFAULT ''` (PK columns
  cannot be null; empty string is the sentinel, matching `tripleKey`'s spirit in
  `sparql/branch.ts`).
- `derivation_run(id, graph, status CHECK IN ('running','done','capped','degraded','failed'),
  requested_by, started_at, finished_at, iterations, derived, detail)`.
- `derived_fact(run_id FK, seq, axiom_iri FK, iteration, s, p, o, o_kind,
  o_datatype, o_lang, premises JSONB, status CHECK IN ('pending','excluded','applied'),
  PK(run_id, seq))` + indexes on `(s,p,o)` and `(axiom_iri, status)`.
  `premises` is the SPARQL binding row that fired the rule: the justification.
  Serialisation format for `premises` is fixed in §19.3 (the Phase 2 guide), task 8: a JSON
  object mapping variable name to a `StagedTerm`-shaped object, so term kind,
  datatype and language survive.
- `competency_question(id, question, sparql, expect_kind CHECK IN ('ask','rows_min'),
  expect_value, enabled, source, created_by, created_at)`: see §16.2 and the
  Phase 3 guide.
- `r2rml_mapping(id, connector_type, is_default, turtle, updated_by, updated_at)`
  + unique-default-per-type partial index. (Only if Phase 7 survives §18; if it
  is deferred, this table moves to that epic's migration.)
- `ALTER TABLE gov_statement ADD COLUMN axiom_iri TEXT REFERENCES axiom(iri) ON DELETE SET NULL`.

**`0024_drop_shacl_shape.sql`**: `DROP COLUMN gov_statement.shape_id`,
`DROP TABLE shacl_shape`. Same PR as the code that stops reading them (THE LAW).
Guard clause, corrected 2026-08-02: refuse only when there is something to lose:

```sql
DO $$ BEGIN
  IF (SELECT count(*) FROM shacl_shape) > 0
     AND (SELECT count(*) FROM axiom WHERE kind = 'check') = 0 THEN
    RAISE EXCEPTION 'shacl_shape has rows but axiom has none: run scripts/backfill-shapes.mjs first';
  END IF;
END $$;
```

A fresh database (both empty) passes; a seeded-but-unbackfilled one refuses.

### 6.3 Migrating the 5 seeded shapes

A migration cannot intern terms, so the move is a script:

1. `0023` lands (DDL only).
2. **`scripts/backfill-shapes.mjs`**: reads `shacl_shape`, renders each row to
   SHACL Turtle via a new `lib/shacl/render.ts`, parses with `oxigraph.parse`,
   skolemises, writes through `db/quads.ts addQuads(x, 'urn:weave:policy:<doc>', …)`
   so `change_log` rows exist and the projection sees them; inserts the `axiom`
   row and backfills `gov_statement.axiom_iri`. **Idempotent** (skolem IRIs are
   stable, `addQuads` is `ON CONFLICT DO NOTHING`) and asserts row-count parity
   before exiting 0.
3. `seed/data/governance.json` keeps its `rules[]` array unchanged as *input*.
   `seed.mjs` stops writing `shacl_shape` and calls the same `render.ts`, so seed
   and backfill share one code path.
4. `0024` drops the old table.

`gov_statement.shape_id` → `axiom_iri`, same `ON DELETE SET NULL` semantics.
`StatementSchema.shape` keeps its wire name and `string | null` type: it just
carries an IRI now. **No contract break, no openapi churn.**

### 6.4 Skolemisation

One implementation, `lib/rdf/skolem.ts`, used by shapes, OWL restrictions and
R2RML term maps: all three are trees.

`skolemise(quads, base)`: every blank node must be reachable from exactly one
named subject via one predicate; a cycle, orphan or shared bnode **throws** (the
`shapes.ts` discipline: refuse what you cannot round-trip). The IRI is minted from
the path taken to reach it: `{parentIri}/{localName(predicate)}`, with `-{n}` on
collision: and recursion continues with that as the new parent.

```
bellbird:ComponentOwnerShape/property
bellbird:ComponentOwnerShape/property/path      ← the sh:inversePath bnode
```

Buys: legible in the canvas and the exported Turtle; **stable**, so re-staging the
same shape produces the same IRIs and dedupes; **prefix-contained**, so deleting
an axiom finds its parts with `STRSTARTS(str(?s), "<axiomIri>/")`: no
back-pointer predicate. Precedent in-repo: `graph-triples.mjs:240-248` already
mints stable path IRIs for edge rationale reification rather than using blank
nodes.

Do **not** re-blank skolem IRIs on export. A stable IRI in the tarball is more
useful than `_:b0`.

---

## 7. The reasoner

New module `app/src/lib/reason/`: `owlrl.ts` (the fixed rule table),
`rules.ts` (axiom RDF → parts), `monotonic.ts` (the save-time gate),
`fixpoint.ts` (the loop), `justify.ts` (proof trees), `run.ts` (orchestration),
`apply.ts`, `store.ts`, `job.ts`. Shape precedent for the module: `lib/insights/`
(evidence/suggest pure, store thin, job registered in `jobs/handlers.ts`).

### 7.1 Rule representation

A derivation axiom is a SHACL-AF `sh:SPARQLRule` whose `sh:construct` holds the
query. `rules.ts` splits it into prologue / template / body by a **brace-depth
scan over `stripLiteralsAndIris(sparql)`**: the helper `sparql/store.ts` already
has for its SERVICE check (module-private today; export it, finding (h)). Not a
SPARQL parser and it does not pretend to be: it is a bracket matcher over a form
we *require*, and anything it cannot split is refused. `sh:TripleRule` compiles
to the same shape and shares the path from there.

**Rule bodies are graph-free (finding (f)).** The stored CONSTRUCT is
`CONSTRUCT { template } WHERE { body }` with no `GRAPH` clause anywhere. The
runner supplies the graph. This is what makes one rule text valid for a main run
and a branch preview.

**OWL 2 RL is a fixed code table, not user data.** `owlrl.ts` holds 13 named
CONSTRUCT constants: `scm-sco`, `scm-spo`, `cax-sco`, `cax-eqc1/2`, `prp-dom`,
`prp-rng`, `prp-spo1`, `prp-inv1/2`, `prp-trp`, `prp-symp`, `prp-fp`, `prp-ifp`.
Always loaded, never parsed, never user-editable, monotone by construction,
unit-tested against W3C cases. Deliberately excluded and **listed in the file** so
the coverage claim is bounded and honest: `eq-*` (quadratic `sameAs` blowup),
`cls-*` beyond `cax-*`, `dt-*`. (`prp-fp`/`prp-ifp` conclude `owl:sameAs`
triples; since `eq-*` is excluded, those conclusions are inert flags for the UI,
not equality semantics. Say so in the file.)

### 7.2 The loop

```
CAPS = { maxIterations: 12, maxDerived: 20_000 }

seen = every quad already in the store (keyed like sparql/branch.ts tripleKey)
for iteration in 1..maxIterations:
  fired = []
  for rule of rules:
    rows = query(`${rule.prologue} SELECT * WHERE { GRAPH <${g}> { ${rule.body} } }`, store)
    for row of rows: for conclusion of instantiate(rule.template, row):
      if seen.has(key(conclusion)) continue
      seen.add(...); fired.push({ axiom, iteration, conclusion, premises: row })
      if over maxDerived → return { status: "capped" }        // no partial apply
  if fired is empty → return { status: "done", iterations: iteration - 1 }
  add every fired conclusion to the store, under graph g
```

Three points that will bite whoever writes this:

- **Use the raw `Quad[]` / `Map<string,Term>[]` from `store.query`, never
  `serializeResult`.** `sparql/serialize.ts:51` flattens to `{s,p,o}` strings and
  drops datatype, language and term kind: `"5"^^xsd:integer` would become `"5"`
  and the literal/IRI distinction on the object would be lost.
- **Derived quads are added under the SAME graph IRI `g` the runner injected.**
  A derived triple written under a different graph is invisible to the next
  iteration and **chaining silently stops at depth 1**. The asserted/derived
  separation is real at *persistence* time (`derived_fact` rows,
  `urn:weave:graph:derived`), not inside the ephemeral run store.
- **ponytail: naive evaluation, not semi-naive.** Every rule re-queries the whole
  store each iteration. Ceiling `|rules| × iterations` full evaluations: fine at
  ~1k quads. Upgrade path when a run exceeds ~2s: track the per-iteration delta
  and require each rule body to bind at least one pattern from it.

`store.query`'s in-process caps (`maxPathOps 8`, `maxOptionalUnion 8`,
`maxLength 4000`) **do** apply here, and `scm-sco`'s `rdfs:subClassOf*` spends a
path op. Assert the fixed rules sit under the caps, and have `assertMonotonic`
re-raise cap failures with a rule-author-shaped message.

### 7.3 Monotonicity gate (`monotonic.ts`)

`assertMonotonic(sparql)` throws naming the offending token and why.

1. Form must be `CONSTRUCT` (reuse `queryForm`).
2. **Blind the text** with `stripLiteralsAndIris` so a literal containing `MINUS`
   cannot trip anything.
3. Split into prologue / template / body.
4. Token-boundary denylist over the blinded body: `MINUS`, `EXISTS` (bare *and*
   negated: one character apart, so ban both), `BIND`, `VALUES`, `BNODE`,
   `UUID`, `STRUUID`, `IRI(`, `URI(`, `GROUP BY`, `HAVING`, every aggregate,
   `OPTIONAL` (monotone but yields UNBOUND in the template), `SERVICE`, `LIMIT`,
   `OFFSET`, `ORDER BY`, **`GRAPH`, `FROM`** (finding (f): the runner owns graph
   choice). **`UNION` and `FILTER` are allowed**: both monotone.
5. Template: no `[`, no `_:`, and **every `?var` in the template must occur in the
   body**. Two regex scans and a set difference; this is the guard that actually
   stops junk output.
6. Reuse `assertWithinLimits` (exported per finding (h)) so a rule and an ad-hoc
   query are refused at the same line.

**Enforced at save**: `reason/store.ts stageAxiom()`, hit by the API route, the
AI-draft gate and the MCP tool. **Re-checked at load**: a rule failing there is
skipped, the run becomes `degraded`, and `detail` names it. Never silently
dropped: the `shapes.ts` lesson, that a validator skipping what it does not
understand reports conformance it never checked.

**Ceiling, in a `ponytail:` comment.** Conservative syntactic gate: it rejects
some legitimately monotone rules (`EXISTS` in positive position, aggregate-free
`OPTIONAL`). Direction of error is safe, and the caps make even a gate mistake
bounded: with no IRI minting, no infinite chase is reachable *even if the gate is
wrong*. Upgrade path: `sparqljs` as a dev-time AST check. The EYE differential is
what makes the claim credible; the regex is what makes it cheap.

### 7.4 Justification and the Why? panel

`premises` holds the SELECT binding row; the rule body is static in the policy
graph. Together they reconstruct the instantiated antecedent without storing it.
`proofTree` instantiates the body with `premises`, and for each antecedent looks
for a `derived_fact` row matching it (index `derived_fact_conclusion`): found →
recurse, not found → **asserted leaf**. A fact derived at iteration *n* has
premises from iterations `< n`, so **the tree is finite and acyclic by
construction** and needs no cycle check. That is the payoff of storing
`iteration`.

Nodes render through `store/readability.ts renderClaimSentence`, which today
handles only binary connectors with a `weave:sentenceTemplate` and falls through
to `{A} —{p}→ {B}`: legible but poor for `rdfs:subClassOf`. Add a **fixed
lookup table of ~12 predicate sentence templates** consulted before that fallback
(`rdfs:subClassOf` → "Every {A} is a {B}"; `owl:disjointWith` → "Nothing is both a
{A} and a {B}"). No new mechanism, no new column. **No LLM paraphrase between the
fact and the person confirming it**: the existing principle, preserved.

### 7.5 Branch views

`sparql/branch.ts unionQuads` knows only `main`, `branch` and `:del`, so
`urn:weave:graph:derived` is invisible to every branch read. **That is correct and
deliberate: write it into `branch.ts`'s header:** unreviewed inference must never
create or clear a SHACL violation, or a merge could be blocked, or unblocked, by a
fact nobody approved. The merge gate stays a function of asserted facts only.

A derivation run **over a branch** is a separate explicit action: `run.ts` takes a
graph argument. For a branch, it builds the view with
`loadBranchView(x, branch)` and passes the *branch IRI* as `g` to the runner;
because rules are graph-free (finding (f)), they read whatever `g` the runner
injects. Nothing persists to `urn:weave:graph:derived`; it is preview-only, read
off `derived_fact`. That answers *"what would this proposal let me infer?"*
without polluting anything.

Once applied and merged, derived facts are **asserted**, and the merge post-step
removes them from `derived` so it never holds a fact main already asserts.

---

## 8. The SHACL engine swap

### 8.1 Dependencies: settled, and the answer is none

*Rewritten 2026-08-04 after G1. The original section costed `shacl-engine` and
`rdf-ext` as a runtime dependency and named the risk of two SPARQL engines
disagreeing. The human ruled: no second engine in production.*

`pnpm add -D eyereasoner`. That is the whole dependency change for this epic.
EYE is 19 packages and 19 MB, `devDependency` only, never in the runtime image.

The alternative was measured before the ruling, not after, and the numbers are
in `.claude/plans/axioms-dependency-audit.md`: `shacl-engine` plus `rdf-ext`
resolve to 421 packages, 396 of them new to this repo, 79 MB, of which 243
packages are comunica. Audit clean, licences all permissive. Size was the
finding, and the second engine was the risk: `sh:sparql` constraints would have
run on comunica while every other read path ran on oxigraph, and two engines
that disagree on a corner case fail silently. In a governance tool a silent
wrong answer is the worst failure mode there is.

### 8.2 The swap: seven constraint components over oxigraph

Shapes move out of the `shacl_shape` table into `urn:weave:policy:*` named
graphs as real SHACL RDF. That half of the design is unchanged; only the
executor is ours.

`validate.ts` today executes two constraint components, `sh:minCount` and
`sh:hasValue`, against a shape compiled from a table row by `shapes.ts`. After
this phase it reads shapes from the policy store and executes the seven the rule
drawer already offers: `sh:minCount`, `sh:maxCount`, `sh:datatype`, `sh:pattern`,
`sh:in`, `sh:minInclusive`/`sh:maxInclusive`, and `sh:class`. Each is one SPARQL
`SELECT` over oxigraph returning the focus nodes that fail, which is exactly the
shape `validateShape` already has. `store/governance.ts:166`'s note that the
drawer offers seven while the engine runs two finally comes true.

What still moves, unchanged from the original design:

- **Shapes come from a store, not a table.** New
  `loadPolicyStore(x: Executor): Promise<Store>` unions every graph whose IRI
  starts `urn:weave:policy:` (one SQL round trip, same `SELECT_VIEW` pattern as
  `branch.ts loadGraph`). `validateGraph(x, store, graph)` keeps its signature
  and calls it internally, so `store/governance.ts`, `store/graph.ts`,
  `store/merge.ts blockingViolations` and `MergeBlockerSchema` call sites are
  untouched. It must run on the same `Executor` as the validation call, so it
  sees uncommitted staging inside a transaction.
- **`sourceShape` becomes the shape IRI** rather than a bare id. Both are
  `z.string()` so no contract break, but `governance.ts`'s result keying
  (`governance.ts:79-83`, a `Map` keyed by `shapes[].id` consumed via
  `results.get(r.sourceShape)`) switches to the IRI, and the Versions deep link
  `?tab=rules&rule=<shapeId>` must become `/rules?tab=checks&axiom=<iri>` with a
  redirect for the old form.
- **`ShapeReport.targets`** stays computed by `countTargets`, which survives
  unchanged. It was never going to come from an engine report anyway.
- **`inversePath`** keeps today's boolean, because our own path parser produces
  it. Sequence and alternative paths are the new territory: parse them, render
  them as property-path text, one unit test per form.
- **`value`** starts carrying real values for the components that report one
  (`sh:datatype`, `sh:pattern`, `sh:in`, the range pair, `sh:class`). Already
  `string | null`, so additive.

The parsing discipline in `shapes.ts` carries over wholesale and is the reason
this is 200 lines rather than 2000: anchored regexes, a closed list of what we
can execute, and a loud `ShaclError` on anything else. A constraint nobody has
thought of lands in the error path, not the ignored path.

### 8.3 How we prove it is not a regression

**In Phase 1, before touching anything**, generate
`lib/shacl/__fixtures__/seeded-report.golden.json` from the *current* engine over
the seeded graph and pin it with a test. After the swap, the same test runs
against the widened validator. Given finding (a), the **expected diff is empty
except for `sourceShape` becoming an IRI and the new `applicable` field.** Anything else is a
regression until proven otherwise, and it is a line a human reads and signs off
rather than a number that quietly moved.

This fixture survives the deletion of `shapes.ts`, unlike a side-by-side
old-vs-new test, and it is what lets the swap ship as one reviewable PR.

Surfaces to re-check regardless: Overview and Explore KPI strips, Entities
per-row counts, entity detail, Versions compliance chip, the merge gate,
`e2e/api/contracts.spec.ts:205` (asserts `cmp-deputy` → `{violations:1,
warnings:0}`: must stay exactly that), and `entities.png`.

### 8.6 What a vocabulary term may name

*Added 2026-08-04 from the G2 review.* The prototype checks a hand-written
vocabulary sentence against a flat list of type and property names. That is a
mock simplification and the implementation must not copy it. Resolution runs
against three things, in this order: type IRIs (`owl:Class`), property IRIs, and
entity IRIs. Most OWL axioms are TBox and name only the first two, but
`owl:sameAs`, `owl:differentFrom` and a class assertion all name an individual,
and refusing those would make the vocabulary tab unable to say half of what OWL
can say.

The verdict copy tells the person which of the three it found, because "no
property named X" and "no entity named X" send them to different screens.

### 8.4 `assertPopulated` and `assertPathOccurs`

**`assertPopulated`: keep unchanged.** An empty store answering "conforms" is
still the failure mode.

**`assertPathOccurs`: replaced, not deleted.** It guards against a shape that can
neither pass nor fail (docs/risks.md item 9), and that risk gets *worse* with a
real engine because six more constraint types become expressible. But a runtime
throw is the wrong shape: it makes a first-run empty workspace 500
(docs/risks.md item 14). Replacement, in `shacl/applicability.ts`, adds
`applicable: boolean | null` to the shape report:

- no targets → `false`, badge "no targets yet"
- single-predicate path with zero occurrences → `false`, badge **"checks nothing
: the shape and the model do not share a vocabulary"**
- single-predicate path with occurrences → `true`
- sequence / alternative / `*` path → `null`, badge "applicability unknown"
  (honest; the single-predicate ASK does not generalise)

**The guard is a test, not a throw**: `applicability.test.ts` asserts every
*seeded* axiom reports `applicable !== false`. A shape that checks nothing fails
CI where it is authored; a genuinely empty workspace renders a badge. Strictly
better than today on both counts.

### 8.5 Gain

`sh:maxCount`, `sh:datatype`, `sh:pattern`, `sh:in`, `sh:minInclusive` and
`sh:maxInclusive`, `sh:class`, and sequence and alternative paths. That is every
constraint type the rule drawer offers, so `store/governance.ts:166`'s note
about the gap between what the UI promises and what the engine runs can be
deleted along with the gap.

*Trimmed 2026-08-04 after G1.* The original list also claimed `sh:or/and/not`,
`sh:node`, `sh:qualifiedValueShape` and `sh:sparql`. Those need a full SHACL
engine and we are not shipping one. `sh:sparql` is the only real loss:
`constraints_for` would have liked it. The NodeShape-driven form generation §6
promises needs `sh:datatype`, `sh:in` and the range pair, all of which land
here, so that promise is kept.

---

## 9. AI axiom drafting

`prompts/axiom.propose.md`, contract copied from `ingest.extract`: verbatim quote
mandatory, confidence, `unknown_type` escape.

**Relevant-slice retrieval.** `ontologySummary()` renders kinds and connectors
only and **omits `weave:propertyKind` datatype properties** (verified:
`store/ontology.ts` has two sections; the datatype-property query exists only in
`store/triples.ts`): so `bellbird:classification` and `bellbird:pii`, the very
properties most checks constrain, are invisible to every prompt. Add a third
section to a shared renderer in `store/ontology.ts` (filtering
`v ? '${W}propertyKind'`, carrying enum options), then build
`ontologySlice(seeds)`: kinds, connectors and datatype properties within N hops
of the entities the source text mentions. One change, two callers: **NL→SPARQL
gets the same fix for free.**

**Pre-scoring gate**, mirroring `ingest/extract.ts scoreCandidate`:
quote not verbatim (`captureAnchor`) → reject; undefined kind or connector →
reject; fails to compile as a shape or `assertMonotonic` → reject; **derives
nothing on the current graph → flag, do not auto-reject** (a forward-looking rule
may be correct, but the steward must be told).

**Resolver seam (corrected 2026-08-02).** `lookupDefined`/`lookupByLabel`/
`resolveEntity` exist in **two** character-identical copies
(`ingest/extract.ts:46-85`, `interviews/engine.ts:221-258`; engine.ts:219 says
"mirrors src/lib/ingest/extract.ts"). **Extract the shared seam; do not write a
third.** `insights/suggest.ts resolveChange` is a different shape (in-memory
pack, no SQL) and stays where it is.

**Bidirectional interviews.** Add an axiom pass at the existing
`CHECKPOINT_EVERY = 6` checkpoint and feed drafted-but-unconfirmed axioms into
`interview.probe` as a new declared input, so the next question tests them:
*"You said every batch needs a temperature log. Every batch, or only chilled?"*
That turns the interview from extraction into elicitation, which is the point of
the surface. `renderPrompt` throws on a missing declared input, so pass
`"(none)"` when empty: the convention `open_threads: "(not tracked yet)"`
already uses (`interviews/engine.ts:110`).

**Evals.** New suite `prompts/evals/cases/axiom.propose/`, n=3. Gate cases: quote
not verbatim → refuse; non-monotonic rule → refuse; document with no rules in it
→ abstain. **Add the asset to the `it.each` in
`lib/prompts/evals-harness.test.ts`** or render parity is untested.

---

## 10. MCP tools

Each lands in its own phase, description mirrored verbatim into
`prompts/mcp.tools.md` (the calling model reads that file).

| Tool | Phase | Gate | Input | Output |
|---|---|---|---|---|
| `list_axioms` | 2 | ungated | `{kind?, enabled?}` | `[{iri, kind, label, enabled, severity, source, quote, body}]` |
| `constraints_for` | 2 | ungated | `{iri}` | `{classes, checks:[{axiom, severity, path, message, satisfied}], derivations}` |
| `may_i` | 2 | ungated | `{changes: StagedTriple[1..200]}` | `{allowed, blocking, warnings, wouldDerive}` |
| `explain_fact` | 4 | ungated | `{s, p, o}` | `{asserted, proof: ProofNode\|null}` |
| `run_derivation` | 2 | `graph:stage` | `{graph?}` | `{runId, status}` |
| `apply_derivation` | 4 | `governance:shape` | `{runId, exclude?}` | `{proposalId, applied, excluded}` |
| `propose_axiom` | 5 | `governance:shape` | `{kind, label, body, quote?, source?, proposalId?}` | `{proposalId, axiomIri, seq}` or refusal |
| `glossary_lookup` | 2b | ungated | `{term}` | `{prefLabel, definition, altLabels, broader, narrower, describes:[iri]}`: *"what does this word mean **here**"*. ~20 lines over the existing SKOS triples |
| `operation_policy` | 2b | ungated | `{iri}` | `{agentExecutable, humanOnly, reason, escalatesTo, escalationWindow}`: the OpenClaw question |
| `impact_of` | 4 | ungated | `{iri, hops?}` | `{affected:[{iri, kind, via}], owners: string[], checksAtRisk:[axiom]}`. **Corrected 2026-08-03:** `owners` is `string[]`, not IRIs. Ownership in the seeded graph is a custom property value carrying a person's name (`values.owner`), not an edge to an actor. An IRI type here would be a lie the first time it ran |
| `bind_code` | 5 | ungated | `{path}` | `{entities:[iri]}` then chain into `constraints_for`: the software-factory hop. **Ruled 2026-08-03 (§18): no `repoUrl`, no git integration, no symbol parsing.** Exact `path` equality first, then suffix match. The value is the chain into `constraints_for`, not clever matching |
| `compile_policy` | 6b | `governance:shape` | `{axiomIri, target: z.literal("cedar")}` | `{policy: string, provenance:{document, section, quote}}`. **Ruled 2026-08-03 (§18): ONE shape only.** A `sh:hasValue` or `sh:minCount` check on a classified entity renders as one Cedar `forbid` with a provenance comment block. Every other axiom shape is refused by name, the `shapes.ts` discipline. The full mapping table waits for a real consuming PDP |
| `competency_check` | 3 | ungated | `{id?}` | `{passed, total, failures:[{question, expected, got}]}` |

**`may_i` is the highest-value tool in the epic**: it is the merge gate, read-only:
`loadDeltaView` → validate → `blockingViolations` → reason over the same view for
`wouldDerive`. Writes nothing. Ungated because it is strictly a read, but
expensive, so it runs through `guardedQuery`'s forked-worker path. Document it as
**data, not a runtime firewall.**

**`constraints_for`** is the builder-agent tool: what a generated worker must bake
into its code. Implemented with a SPARQL target restricted to one focus node:
exactly the capability the widened validator provides and the two-constraint one
could not express.

**Still no merge tool.** `apply_derivation` stages a proposal; a human merges.

New `ROUTE_PERMISSIONS` rows needed in `auth/access.ts` for the `/api/v1/axioms`,
`/derivations` and `/harvest` routes, plus `pnpm openapi:check` regeneration. The
MCP route itself stays outside `/api/v1`.

**Pre-existing gap to decide here (citation corrected 2026-08-02):** the current
read tools are ungated, so a reader-rank token can `sparql` freely.
`access.ts:39-44` frames the coming MCP agent role as the first non-hierarchical
principal that breaks the rank ladder; the ungated-read-tool question is the same
family and should be settled in Phase 2 alongside it.

---

## 11. Insights integration

No new promotion path, no new table, no new job.

1. **`insights/evidence.ts` gains two sources**: `derivation_run` batches with
   pending facts (one line per axiom, cited by run id), and `gov_statement` rows
   with `rfc='MUST'` and `axiom_iri IS NULL`: **governing sentences that nothing
   enforces**, which is the best insight in the set.
2. **Two new `InsightCardKindSchema` values**, `"axiom-candidate"` and
   `"derivation-review"`. Per finding (e), **no migration**.

`InsightCard.change` stays `NewChange | null`. Both new kinds carry `null` and
deep-link into the Axioms page, so `resolveChange`'s fabrication check keeps
meaning exactly what it means today.

---

## 12. Warehouse harvest (R2RML)

*Review recommendation: defer this whole phase: see §18. Kept in full so the
design is not lost if the deferral is overruled.*

`lib/harvest/`: `r2rml.ts` (Turtle → mapping AST via `oxigraph.parse`),
`execute.ts`, `stage.ts`, `store.ts`, `job.ts`, plus default `.ttl` mappings per
connector type. Produces `dataset` (table) + `field` (column) joined by
`composed`, with `manages` from the warehouse component. The seed already has the
shape: `fact-sales --composed--> fld-pan`, `cmp-snow` exists, `field` carries
`classification` and `pii`.

**Scope: ship the subset the four default mappings use**:
`rr:logicalTable`/`rr:tableName`/`rr:sqlQuery`, `rr:subjectMap{rr:template,
rr:class}`, `rr:predicateObjectMap{rr:predicate, rr:objectMap{rr:column|
rr:template|rr:constant|rr:datatype}}`: and **throw on everything else, naming
the construct.** Exactly `shapes.ts`'s discipline, which was the right instinct
even though its storage was wrong. One refusal test per unsupported construct.

**Blocking trap, verified.** `DatasetClassificationShape` is `sh:minCount 1` on
`bellbird:classification` and the merge gate blocks on `violations > 0`, so
**every harvested field with no classification is a Violation and the whole
harvest cannot merge.** Resolve before Phase 7 starts: harvest stages
`classification` as a new `unclassified` enum member, or the shape gains a
`sh:condition` excluding un-triaged fields, or harvest lands on a long-lived
branch merged per-domain after triage. **Product decision.**

Integrations today have **zero execution**: no client, no credentials, no OAuth,
no scheduler; `lastSync` is a seeded display string. Phase 7 needs the credential
half first or it has nothing to connect to.

---

## 13. Phasing

Phase 0 is `prototype.html` per `CLAUDE.md` and the user's steer: prove the UI in
the mock, review, refine, and only then write app code.

| # | Phase | Ends at | Blocks |
|---|---|---|---|
| **0** | **`prototype.html` only.** No `app/src/` changes. | The Axioms screen feels right in use | 1 |
| **1** | Golden-report fixture, deps audited, SHACL engine swap, shapes → policy graphs, backfill, 0023+0024, `shapes.ts` deleted | governance page behaviour-identical over seed | 2-8 |
| **2** | The runner, headless. `lib/reason/**`, monotonicity gate, OWL RL table, EYE differential, W3C cases | derivation runs render on the existing Activity → Inference runs page | 4 |
| **2b** | Operation policy properties + `MODEL → Agent permissions` matrix view + `operation_policy` / `glossary_lookup` MCP tools | an agent can ask "may I run this unsupervised, who do I escalate to" | n/a |
| **3a** | Nav + prototype sync, alone | `/axioms` and `/agent-permissions` exist, `/governance` relabelled "Policy sources" | 3b |
| **3b** | The four tab panels | Checks / Derivations / Vocabulary / Questions | 4 |
| **4** | Review → exclude → apply loop, Why? panel, merge post-step, `impact_of`, **dashed rendering of derived facts on Explore** | derived facts reach main through the merge gate, and you can see which facts a rule concluded | n/a |
| **5** | `axiom.propose`, `ontologySlice`, property-section fix, shared resolution seam, evals. **Plus code binding** (`weave:repoUrl`/`path`/`symbol` on `artefact` + `bind_code` tool) | AI-drafted axioms; a coding agent gets from a file to its rules | 6 |
| **6** | Bidirectional interviews | probe confirms or refutes drafted axioms | n/a |
| **6b** | **`compile_policy` → Cedar, ONE axiom shape only** (§18 ruling) | one axiom renders as an enforceable Cedar policy; every other shape refused by name | n/a |
| **8** | Turtle/OWL import, doc sweep, `.SPEC.md` §6 rewrite | Weave can read its own export | n/a |

**Phase 7 (R2RML harvest) is cut from this epic. Ruled 2026-08-03**, per the §18
objection. It is blocked on an unresolved product decision (§12's classification
trap) and on a credential and execution layer that does not exist: integrations
have no client, no OAuth and no scheduler, and `lastSync` is a seeded string. It
shares no code with the rest of the epic except `skolem.ts` and `oxigraph.parse`,
so deferring it costs nothing here. Decision 7 stays binding on the **design**
(editable R2RML, an executor we build). Only the scheduling moved. Consequences,
apply them in Phase 1: drop `r2rml_mapping` from `0023`, drop the DCAT item, and
drop `harvest_warehouse` from the MCP tool table in §10. §12 stays in this
document as the design record for the follow-on epic.

**Parallel fan-out** (`isolation: worktree`, §11):

- After 1: **2, 2b and 5 touch disjoint files**: three worktrees. 5's only shared
  file is one line in `evals-harness.test.ts`. **Phase 2b does not depend on
  Phase 2** (§18 note): operation-policy properties are ordinary graph data and
  both its MCP tools are reads over existing stores. Do not serialise them by
  habit.
- Within 3: land **3a alone** (it touches `workspaceNav.tsx`, `paletteItems.ts`
  and `prototype.html`), then three tab worktrees each touching only their own
  `ui/templates/axioms/<Tab>.tsx`. Merge Derivations first: it is the largest.
- **Do not fan out Phase 1.** One coherent swap across `shacl/`,
  `store/governance.ts`, two migrations, a seed change and the golden fixture.
  Splitting it produces a red intermediate state.

Per the parallel-fan-out memory: agents do not commit, migration numbers collide,
and the gate only lints tracked files. **Assign 0023 and 0024 up front, after
re-checking the directory**, and re-run the gate after every merge.

---

## 14. Phase 0 detail: start here

(Execution guide: §19.1. The design intent stays here.)

Build in `prototype.html` (repo root, one file). Nothing under `app/src/`.

- **Nav**: `MODEL → Axioms` in `SIDEBARS.constitution` (L15184-15235) plus
  `SECTION_LABEL` / `SUB_LABEL` (L15236-15247). Relabel the existing
  `Constitution rules` item to **Policy sources**.
- **`#sub-axioms`**, four tabs, modelled on `#sub-governance` (L9241-9457) so
  both can be compared during review:
  - **Checks**: today's `#gov-rules` table near enough unchanged, so the move
    reads as a rename plus a home, not a rewrite.
  - **Derivations**: the review cards: title, plain-English sentence, "fires on
    N facts across M entities", expand to the fact list with per-fact exclude
    ticks, "Edit rule and re-preview", Apply.
  - **Vocabulary**: OWL axioms as sentences ("Nothing is both a Task and a
    Gateway"), grouped by axiom type, each with a count of what it catches.
  - **Questions**: the competency-question register. A big "answers 41 of 47"
    score at the top, then the list: question in plain English, pass/fail, and
    for a failure the thing that is missing. This is where the product finally
    answers "is my model finished?", so give it the strongest visual weight on
    the page.
- **`#sub-agent-permissions`**: `MODEL → Agent permissions`. A matrix: every
  task down the side; agent-executable / human-only + reason / escalates-to /
  window across the top. Bulk-editable, because a per-entity form is how this
  never gets filled in. One row worked through end to end is enough to judge it.
- **Why? panel**: click a derived fact, see the proof tree; each premise
  clickable when it too was derived, asserted premises as leaves.
- **Dashed rendering** for derived nodes and edges on Explore.
- **Rule editor** with a live monotonicity verdict: paste a CONSTRUCT, see
  "safe: this rule only adds facts" or the specific banned construct.
- **Remove the Rules tab** from the relabelled Policy sources screen, keeping
  Documents and Statements.

Handover comments per `CLAUDE.md`: `<!-- mock-ahead: … -->` on everything, each
flipped to `<!-- impl-sync YYYY-MM-DD: … -->` as it lands in `app/`.

**Exit condition:** you have used it and the derivation card and Why? panel feel
right. Then review, refine, open Phase 1.

---

## 15. Testing

| Phase | Pure unit | Contract | e2e | Eval |
|---|---|---|---|---|
| 1 | `render.ts` over the 5 seeded shapes; `skolem.ts` (tree, collision, cycle-throws, idempotent); `applicability.ts`; result mapping per path form | golden-report parity; `stageAxiom` round-trip in a rolled-back tx; `blockingViolations` unchanged | `contracts.spec.ts:205` still `{violations:1,warnings:0}`; `entities.png` unchanged | n/a |
| 2 | `monotonic.ts` one case per banned token **and** per allowed; `rules.ts` split with braces inside literals/IRIs; `fixpoint.ts` termination, caps, **chaining depth ≥3**; `instantiate` datatype/lang preservation; **W3C OWL 2 RL cases**; **EYE differential** | run writes `derived_fact` + `change_log`; `derived` invisible to `loadBranchView`; `listGraphs` excludes it | Inference runs page renders a real run | n/a |
| 3 | `axiomsDerive.ts` | n/a | `/governance?tab=rules` → `/axioms?tab=checks`; nav + palette; new `axioms.png` | n/a |
| 4 | sentence template table; exclusion filtering; proof flattening for the panel. **`justify.ts` itself is built AND unit tested in Phase 2** (§19.3 task 10). Phase 4 only consumes it, so do not write a second set of tests for it | apply → one proposal, `prov:wasGeneratedBy` the axiom; **excluded fact absent from the next run** | apply → merge → fact asserted and gone from `derived`; derived nodes and edges render dashed on Explore | n/a |
| 5 | `ontologySlice`; draft→Turtle→engine refusals | n/a | n/a | `axiom.propose` n=3, gate cases |
| 7 | `r2rml.ts` over the 4 defaults + one refusal per unsupported construct | harvest → one proposal | n/a | n/a |

**EYE differential** (`lib/reason/eye.differential.test.ts`, dev-dep so it runs in
`pnpm test`): our restricted rule form translates mechanically:
`CONSTRUCT { T } WHERE { B }` → `{ B } => { T }.`: because the body is a basic
graph pattern and graph-free (finding (f)). Run both, compare sorted N-Triples
multisets. **Ceiling stated in the file**: only BGP-bodied rules translate;
`FILTER`/`UNION` rules are excluded via a `SKIPPED` list **asserted to be exactly
the expected set**, so a rule cannot silently opt out. Keep the fixture under
~100 triples; if wall time exceeds ~10s move it to its own vitest project in the
CI `test` step and add it to `CLAUDE.md`'s "green gate is necessary, not
sufficient" list. **Do not flag-gate it off**: a skipped assurance test is
worthless.

**Coverage and CRAP** (floors `crapMax 30`, `{statements 83, branches 81,
functions 81, lines 85}`, never raised):

1. **Pure core, thin DB shell**: the split `governance.ts` and `merge.ts` already
   use, for the stated reason that the CRAP floor treats DB-only code as 0%
   covered. `monotonic`, `rules`, `fixpoint`, `justify`, `owlrl`, `r2rml`,
   `skolem`, `render` are pure and near-100%; `run`, `store`, `execute` are thin
   shells.
2. **Axioms must be a new template tree**, not more tabs on
   `GovernanceTemplate.tsx`: that file's own header (lines 47-53) says it sits
   near the CRAP ceiling and that the next feature should extract state, not add
   coverage. Decision 4 and the CRAP gate agree. **Now load-bearing rather than
   advisory:** the page is four tabs, not three, so `AxiomsTemplate.tsx` must
   hold layout only, with every count, filter, grouping and row derivation in a
   pure `axiomsDerive.ts`, and drawer state in a `useAxiomsDrawers.ts` reducer:
   the extraction `GovernanceTemplate.tsx`'s header asks for, done up front
   rather than after the gate goes red. Same for
   `AgentPermissionsTemplate.tsx`: the matrix's cell state belongs in a pure
   reducer, not the component.
3. **`fixpoint.ts` exports `step(store, graph, rules, seen)`**: one iteration,
   pure, fully unit-testable: with a five-line loop around it. The complexity
   lives where coverage is trivial.

Per `CLAUDE.md`: paste `pnpm gate` verbatim; also `pnpm test` and `pnpm crap` for
any `app/src/` change, and `pnpm e2e` for phases 1, 3 and 4. State which you ran.

---

## 16. Serving agents: strategic position and scope additions

Researched 2026-08-01 against the live field.

### 16.1 Where Weave must NOT compete

Pre-action authorization for agents is **solved, crowded and fast**: AWS shipped
Cedar inside Bedrock AgentCore Policy (March 2026) intercepting every agent tool
call; Microsoft's Agent Governance Toolkit evaluates Rego + Cedar + YAML together;
Delinea shipped runtime action authorization (July 2026); the Open Agent Passport
spec reports a **53 ms median decision** and 0% attacker success over 879
adversarial attempts.

Weave will not win a 53 ms decision race and must not enter it. The article's own
line is the correct posture: *the ontology is not a runtime firewall, it is data.*

**Cedar and Rego are compile targets, not competitors.**

```
policy sentence → [Weave: elicit, extract, model] → axiom (executable + traceable)
                → [Weave: compile] → Cedar / Rego / a guard in generated code
                → enforced at 53 ms by someone else's PDP
```

Nobody occupies the middle box. Palantir has action types but is closed; Neo4j
shipped Aura Agent + MCP (Feb 2026) but is LPG-first with **no native ontology
reasoning**; Stardog has OWL reasoning but no agent-governance story; Databricks
and Dataverse ship semantic layers, not axioms with provenance.

**The three things an axiom has that no PDP has:** provenance back to a quoted
policy sentence; an **explanation** a denied agent can act on (the proof tree);
and **one axiom compiling to many enforcement points**.

### 16.2 Competency questions: add as a fourth axiom kind

**Not delivered today.** `ask` is one-shot NL→SPARQL with nothing stored; the
eval suite tests *prompts*; SHACL tests *shape*. Nothing tests **capability**, so
"is this model finished?" has no answer.

A CQ is a stored SPARQL ASK/SELECT plus an expected shape, run on publish:
*"your model answers 41 of 47 questions."* It closes the elicitation loop:
an interview surfaces a question the business needs, it becomes a CQ, the CQ
fails, **and that failure is the modelling backlog.** It also proves the
reasoner earns its place: a CQ that fails without derivations and passes with
them.

Prior art is entirely academic (CQChecker, OntologyTest, the XD toolbox, BigCQ's
106 CQ→SPARQL-OWL patterns, Bench4KE). **No product ships it.** BigCQ's template
set is a free head start for AI-drafted CQs.

Size: one table, one tab, one job. Rides `guardedQuery` (ASK and SELECT already
supported and capped). **Decided 2026-08-01: a fourth tab on Axioms**, which
amends decision 4 from three tabs to four (see §15 for the CRAP consequence).
Storage is `competency_question` in `0023` (schema in §6.2), and it reuses
`assertMonotonic`'s sibling guard: a CQ must be ASK or SELECT, never CONSTRUCT or
an update.

### 16.3 Scope additions: all decided 2026-08-01, phases assigned

| Add | ELI5 use case | Size | Impact | Phase |
|---|---|---|---|---|
| **Operation policy properties** on `task`: `weave:agentExecutable`, `weave:humanOnly` (+reason), `weave:escalatesTo`, `weave:escalationWindow`, **plus a `MODEL → Agent permissions` matrix view** | *"May I run this at 3am unsupervised? Who do I wake, and how long have I got?"* | XS properties + S view: existing property mechanism | **Very high.** The article's demo 1, and the question an autonomous agent (OpenClaw's heartbeat wakes it with no human prompt, holding shell/FS/browser/Docker) asks most. **The matrix is the point**: per-entity editing is how this never gets filled in | **2b** |
| **`glossary_lookup` MCP tool** | *"What does 'active customer' mean here?"* | XS: ~20 lines over existing SKOS | High | **2b** |
| **Competency questions** (§16.2): fourth Axioms tab | *"Can my model answer what the business needs?"* | S | Very high | **3** |
| **Code binding**: `weave:repoUrl`, `weave:path`, `weave:symbol` on the existing `artefact` kind + `bind_code` | *"Which entity is the file I'm editing, and what constrains it?"* | S | **Very high.** Nothing binds an entity to code today, so a builder agent cannot get from a file to its rules. The fix for "context blindness", the named failure mode of agentic spec-driven development. **In scope as a new surface for the same buyer: no §2 segment amendment** | **5** |
| **`impact_of(iri)`** blast radius + owners | *"What breaks if I change this?"* | S: property paths | High | **4** |
| **`compile_policy(axiom, "cedar")`** | *"Give me this rule as something my gateway enforces"* | M: a rendering pass over an axiom we already store | **Strategic** (§16.1) | **6b** |
| **DCAT on datasets** | *"Which dataset is authoritative?"* | S | Medium: pairs with the harvest | **7** |
| **Rego target** | Same, for OPA sidecars | M | Medium | **Deferred.** Cedar only, one renderer, bounded maintenance |
| **OpenAPI binding** on `service` | *"What is this service's contract?"* | M | Medium | backlog |
| **RML beyond R2RML** (JSON/CSV/API sources) | Harvest non-SQL sources | M: same executor, more drivers | Medium | backlog |
| **ODRL** | n/a | n/a | **Rejected.** `semantic-web.md` forbids it; SHACL + classification instead | n/a |

### 16.4 Agent question coverage

Verified against the current codebase. ✅ = answerable after this epic.

✅ what rules apply to this entity · may I make this change · why was I denied ·
which dataset is authoritative · why does this exist (edge `rationale` + `goal`) ·
what did I change and on whose authority (PROV-O is real) · which policy sentences
have no enforcement.

Answerable **because of §16.3**, now all in scope: who do I escalate to and in
what window (2b) · may I run this unsupervised (2b) · what does this word mean
here (2b) · what breaks if I change this (4) · can this model answer what the
business needs (3) · which entity is this file (5) · give me this as a Cedar
policy (6b).

Still unanswerable, and deliberately: what is this service's API contract
(OpenAPI binding, backlog) · harvest from a non-SQL source (RML, backlog) · which
control mitigates which risk (risk artefacts, existing backlog).

---

## 17. Open questions

1. **§12 harvest violation trap**: product decision, blocks Phase 7.
2. **MCP read-tool gating**: currently none. Settle in Phase 2.
3. **Policy-source page naming**: "Policy sources" is my default for finding (d).
   Confirm before Phase 3a.
4. **~~`shacl-engine`'s dependency tree~~**: closed 2026-08-04 by G1. No second
   engine ships, so there is no tree to audit. The measurement that informed the
   ruling is in `.claude/plans/axioms-dependency-audit.md`. Originally: audit in Phase 1 and confirm before the
   swap is written; the fallback (Core-only over oxigraph, §8.1) is a different
   design.
5. **Cedar renderer fidelity.** Not every axiom maps to a Cedar policy: Cedar
   has no notion of a derived fact or a cardinality constraint. Decide in Phase 6b
   which axiom shapes compile and **refuse the rest by name**, the `shapes.ts`
   discipline. A compiler that silently emits a weaker policy than the axiom
   states is worse than no compiler.
6. **NEW: two-engine SPARQL divergence** (§8.1 named risk). Accepted for now;
   bounded by keeping authored `sh:sparql` constraints to BGP + FILTER.

**Settled 2026-08-01 by MCQ, recorded here so they are not reopened:** competency
questions are a fourth Axioms tab; the code binding is in scope as a new surface
for the same buyer with no §2 amendment; `compile_policy` targets Cedar only and
lands in this epic; operation policy ships as properties plus a dedicated matrix
view.

**Settled 2026-08-03, ruling on the §18 review verdicts:** the R2RML harvest is
cut from this epic and becomes its own (design stays binding, only scheduling
moved); the Cedar compiler ships one axiom shape and refuses the rest by name;
`bind_code` drops `repoUrl` and all repo scanning. The §18 blocks stay in place
as the record of why.

---

## 18. Review verdicts 2026-08-02: cuts and objections

Marked blocks. Nothing below silently changes a binding decision; each names the
decision it touches and waits for a human ruling.

> **OBJECTION (touches decision 7, Phase 7).** Defer the R2RML harvest to its
> own epic. Three reasons. One: it is blocked on an unresolved product decision
> (§12's classification trap) and on a credential/execution layer that does not
> exist: integrations have no client, no OAuth, no scheduler, and `lastSync`
> is a seeded string. Two: it shares no code with the rest of the epic except
> `skolem.ts` and `oxigraph.parse`, so deferring it costs nothing elsewhere.
> Three: this epic already spans a reasoner, an engine swap, two pages, four
> tabs, AI drafting and a policy compiler; the harvest is the one limb with an
> external dependency nobody controls. If deferred, pull `r2rml_mapping` out of
> `0023` and take DCAT with it. Decision 7 stays binding on the *design*
> (editable R2RML, executor we build); only the *scheduling* moves.

> **OBJECTION (touches decision 10, Phase 6b).** Thin-slice the Cedar compiler.
> Open question 5 (which axiom shapes compile) is unresolved, and there is no
> consuming PDP in any test or demo. Recommendation: Phase 6b ships a renderer
> for exactly ONE axiom shape (a `sh:hasValue`/`sh:minCount` check on a
> classified entity → one Cedar `forbid` policy with provenance comment block)
> and refuses everything else by name. That satisfies the strategic claim ("one
> axiom renders as an enforceable Cedar policy") with a bounded surface. The
> full mapping table is designed when a consumer exists.

> **RECOMMENDED CUT (no binding decision touched).** `bind_code`'s
> `repoUrl?` input and any repo-scanning ambition. Phase 5 ships three literal
> properties on `artefact` plus an exact-match lookup (`path` equality, then
> suffix match). No git integration, no symbol parsing. The tool's value is the
> chain into `constraints_for`, not clever matching.

> **NOTE (sequencing, no decision touched).** Phase 2b has no dependency on
> Phase 2: operation-policy properties are ordinary graph data and both MCP
> tools are reads over existing stores. It can run in a worktree parallel with
> Phase 2 any time after Phase 1. The table in §13 already implies this (2b
> blocks nothing); saying it here so nobody serialises it by habit.

Missing risks now named (all folded into the phase guides):

- **Fresh-install guard bug** (correction 2): fixed in §6.2.
- **Two SPARQL engines, two answers**: §8.1, open question 6.
- ~~**`shacl-engine` bus factor**~~: closed 2026-08-04 by G1, we ship no such
  dependency. Originally: single-maintainer package; pin exact, vendor
  the result mapping behind `engine.ts` so a future engine swap is one file.
- **Validation cost doubles at merge**: the gate validates twice per attempt and
  each validation now copies the store into an RDF/JS dataset. Fine at ~1k
  quads; the `ponytail:` ceiling comment goes in `engine.ts`.
- **`premises` serialisation**: without a fixed format, proof trees break the
  day someone changes the shape. Format pinned in §19.3, and consumed by §19.7.
- **Eval-cost creep**: `axiom.propose` joins the eval suite; first keyed run is
  calibration per the eval-suite policy memory.


---

# Part II: execution guides

One guide per phase. An agent executing phase N reads Part I sections 1 to 8,
then its own guide, and can ignore the rest. Each guide names its files, gives
real signatures, names its tests, points at a precedent to copy, and states what
it must not do.

Written 2026-08-03. Line numbers were verified then and drift. File paths do not.


## 19.1 Phase 0 execution guide

### Goal

Mock every new axioms surface in `prototype.html` so a human can click through the Axioms screen, the derivation review flow, the Why panel and the agent-permissions matrix before any `app/` code exists. What survives the human review becomes the Phase 3 UI contract; what does not gets deleted here, cheaply.

### Read first

All positions verified 2026-08-03; the file moves, so treat them as "near".

| Location | Why it matters |
|---|---|
| `prototype.html` near L9242: `#sub-governance` | The screen you copy in shape and the screen you relabel. Tab bar at L9308-9330, `#gov-rules` block (KPI row, health strip, table) at L9378-9455. |
| near L10564: `#rule-drawer` | The drawer pattern (head, body, foot) and the live-preview pattern: every input calls `updateShaclPreview()` which rewrites `<pre class="shacl-pre" id="rf-shacl">` at L10771. The monotonicity verdict reuses this exact wiring. |
| near L15331: `SIDEBARS` | Nav lives here. The constitution sidebar is L15337-15361; the Governance group with the `Constitution rules` item is L15353-15356. `SECTION_LABEL` at L15383, `SUB_LABEL` at L15389, `showSub(sub, label)` at L15511. |
| near L16658: `buildGraph()` | Explore canvas geometry. A dashed inferred-edge overlay already exists: `.edge.inferred` CSS at L4417, `drawInferred()` at L21332, the `INFERRED` pair list at L21324. Extend it; do not build a second one. |
| near L18731: `buildGovDocs()` and `govTab()` | The card-render and tab-switch conventions the new screens follow. |

Also read `.SPEC.md` §11 and the repo `CLAUDE.md` prototype rules: one file, evolve in place, handover comments are the implementation notes.

### Ordered tasks (one commit each, `prototype.html` only)

1. **Nav and screen shell.** Add two items to the Model `sb-group` in `SIDEBARS.constitution`: `${item("i-brain", "Axioms", "", "", "axioms")}` and `${item("i-shield", "Agent permissions", "", "", "agent-permissions")}`. Add empty screen shells `#sub-axioms` and `#sub-agent-permissions` (class `subscreen content-page`). Each gets the standard eyebrow, title and sub copy. The Axioms shell also gets a four-tab bar wired like `govTab()`. The tabs are Checks, Derivations, Vocabulary and Questions. `SECTION_LABEL` and `SUB_LABEL` are keyed by section, not screen. `constitution` already exists in both, so no new keys. Verify the breadcrumb reads `Constitution / Axioms` via the label passed to `showSub('axioms', 'Axioms')`.
2. **Checks tab, Policy sources relabel, Rules tab removal.** One commit because THE LAW says delete superseded content in the change that supersedes it. Move the whole `#gov-rules` block (KPI row, health strip, rules table) into the Checks tab, near enough unchanged: the move must read as a rename plus a new home. In `#sub-governance`: retitle to `Policy sources` (page title L9255, sidebar item L15355, palette entries). Delete the Rules tab button and `govTab`'s rules branch. Shorten the flow strip to `Documents → Statements` with the tail copy "the checkable ones become Checks on the Axioms screen".
3. **Derivations tab.** The review cards (markup below). Two or three seeded rules, one with exclusions already ticked off.
4. **Vocabulary tab.** OWL axioms as sentences, grouped by axiom type, each with a count. Seed three groups. Disjoint classes: "Nothing is both a Task and a Gateway", catches 0. Inverse properties: "owns is the inverse of owned by", derived 18 facts. Transitive properties: "part of chains upward", derived 9 facts. Footer copy: "These are ordinary facts in the main graph. Edit them through a proposal, like any other fact."
5. **Questions tab.** A big score card at the top: "Answers 41 of 47 competency questions". Then a `table-card` list: question in plain English, pass or fail badge, and for a failure one line naming the gap, e.g. "Missing: nothing links Staff to their training records." Give this tab the strongest visual weight on the page; it answers "is my model finished?".
6. **Agent permissions matrix.** `#sub-agent-permissions`: every task down the side; columns Agent-executable, Reason (when human-only), Escalates to, Window. A checkbox column plus a bulk-edit bar ("Set selected: agent-executable / human-only"), because a per-entity form is how this never gets filled in. One row worked end to end is enough to judge it.
7. **Why panel.** A `drawer` (markup below) opened from any derived fact: the fact list in a derivation card, and dashed elements on Explore.
8. **Dashed derived rendering on Explore.** Extend the existing `drawInferred()` overlay: keep the dashed `.edge.inferred` style, add a dashed-border node treatment for derived nodes, and make dashed elements clickable to open the Why panel. Rename copy from "inferred (x-ray)" to "derived" where the toggle surfaces it.
9. **Live monotonicity verdict in the rule editor.** In the Derivations tab, "Edit rule and re-preview" opens a drawer copied from `#rule-drawer`: a CONSTRUCT textarea whose `oninput` recomputes a verdict line, exactly the `updateShaclPreview()` wiring. Safe copy: "Safe: this rule only adds facts." Unsafe copy names the construct: "Blocked: NOT EXISTS. Derivation rules must only add facts; they can never test for absence." One banned token per check: `NOT EXISTS`, `MINUS`, `BNODE(`, `BIND(IRI(`, aggregates.

### Concrete markup and copy

Derivation review card, following the `doc-card` conventions (`dc-head`, `dc-stats`, `ghost-btn`, `btn-grad`):

```html
<div class="doc-card deriv-card">
  <div class="dc-head">
    <span class="kind-swatch" style="background:color-mix(in srgb, var(--k-policy) 20%, transparent); color:var(--k-policy);">
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><use href="#i-brain"/></svg></span>
    <b>Owned components are governed</b><span class="pill">derivation</span>
    <span class="mono" style="margin-left:auto; font-size:var(--text-2xs); color:var(--ok);"
      title="Monotonicity check — this rule only adds facts, so the reasoner is guaranteed to finish.">safe · only adds facts</span>
  </div>
  <p class="cell-desc" style="margin:0 0 8px;">If a component has an owner, that component is governed.</p>
  <div class="dc-stats"><span>fires on <b>43</b> facts across <b>12</b> entities</span><span><b>2</b> excluded</span></div>
  <details class="deriv-facts">
    <summary>Preview the 43 facts</summary>
    <div class="fact-row"><label><input type="checkbox" checked onchange="derivExclude(this)">
      <span>Payments API is governed</span></label>
      <button class="ghost-btn" style="height:24px;" onclick="openWhy('payments-api-governed')">Why?</button></div>
    <div class="fact-row"><label><input type="checkbox" onchange="derivExclude(this)">
      <span style="text-decoration:line-through; color:var(--text-subtle);">Legacy Till is governed</span></label>
      <span class="mono" style="font-size:var(--text-2xs); color:var(--text-subtle);">excluded — kept as an exception, never re-proposed</span></div>
    <!-- …one .fact-row per derived fact… -->
  </details>
  <div style="display:flex; gap:8px;">
    <button class="ghost-btn" style="height:28px;" onclick="openRuleEditor('owned-governed')">Edit rule and re-preview</button>
    <button class="btn-grad" style="height:28px;" onclick="derivApply('owned-governed')">Apply 41 facts as one proposal</button>
  </div>
</div>
```

Untick a fact to exclude it; the Apply button count updates live. Apply fires `toast('ok','Staged 41 derived facts as one proposal, attributed to "Owned components are governed".','View proposal', …)`.

Why panel, following the `#rule-drawer` shell:

```html
<div class="drawer-backdrop" id="why-backdrop" onclick="closeWhy()"></div>
<aside class="drawer" id="why-drawer" style="width: 480px">
  <div class="drawer-head">
    <div><div class="page-eyebrow">Derived fact</div>
      <b id="why-fact">Payments API is governed</b></div>
    <button class="ghost-btn" onclick="closeWhy()">Close</button>
  </div>
  <div class="drawer-body">
    <p class="cell-desc">This fact was not asserted by anyone. A rule concluded it. Here is the proof.</p>
    <div class="why-step">
      <span class="pill">rule</span> <b>Owned components are governed</b>
      <span class="hint">fired because:</span>
      <ul class="why-premises">
        <li class="why-derived" onclick="openWhy('payments-api-owner')">
          Payments API has an owner <span class="mono">derived — click to see why</span></li>
        <li class="why-asserted">Priya Shah owns Payments API
          <span class="mono">asserted · proposal #214, merged 12 Jun</span></li>
      </ul>
    </div>
    <span class="hint">Derived premises open their own proof. Asserted premises are the leaves: a human put them there.</span>
  </div>
  <div class="drawer-foot">
    <button class="btn-line" onclick="openRuleEditor('owned-governed')">View rule</button>
    <button class="btn-grad" onclick="closeWhy()">Done</button>
  </div>
</aside>
```

The sentence template is fixed: "<fact> because the rule "<rule title>" fired on: <premises>". No free-form AI prose in the proof tree.

### Acceptance criteria per task

1. Sidebar shows Axioms and Agent permissions under Model; clicking each lands on its screen; breadcrumb reads `Constitution / Axioms`; the four tabs switch panes.
2. Policy sources shows only Documents and Statements, with no Rules tab anywhere on it. The Checks tab of Axioms shows the same KPI cards, health strip and table the old Rules tab showed. No rule content is reachable in two places.
3. A derivation card shows title, plain sentence and "fires on N facts across M entities"; expanding lists the facts. Unticking one strikes it through, marks it excluded and lowers the Apply count. Apply raises a toast about one proposal.
4. Vocabulary shows sentences grouped by axiom type, each group with a count; footer says these are ordinary facts edited through proposals.
5. Questions opens with "Answers 41 of 47" as the largest number on the page; every failing row names what is missing in one line.
6. The matrix shows one row per task with all four columns filled for at least one row; selecting rows and using the bulk bar visibly flips the Agent-executable cell.
7. Clicking Why on any derived fact opens the drawer; a derived premise is clickable and opens its own proof; an asserted premise shows its proposal provenance and is not clickable.
8. On Explore, derived edges and nodes render dashed; clicking one opens the Why panel; asserted elements are unchanged.
9. Typing `NOT EXISTS` into the rule editor flips the verdict line to the blocked copy naming that construct, as you type; deleting it flips back to "Safe: this rule only adds facts."

### Handover comments

Every new surface carries a `<!-- mock-ahead: … -->` naming the future component and file. Each flips to `<!-- impl-sync YYYY-MM-DD: … -->` in the commit where the `app/` code lands (Phase 3 for screens, Phase 4 for the Why panel).

- `#sub-axioms`: `<!-- mock-ahead: MODEL → Axioms, four tabs; lands as app/src/app/(workspace)/axioms/page.tsx (AxiomsTemplate), absorbs /governance?tab=rules -->`
- Checks tab: `<!-- mock-ahead: moved verbatim from #gov-rules; app impl reuses GovernanceTemplate's rules table -->`
- Derivation card: `<!-- mock-ahead: DerivationReviewCard; review by rule not by fact (plan §3 decision 3); apply stages ONE proposal -->`
- `#sub-agent-permissions`: `<!-- mock-ahead: MODEL → Agent permissions matrix; bulk edit is the point -->`
- Why drawer: `<!-- mock-ahead: WhyPanel over justify.ts proof trees (plan §7.4); sentence template fixed, no free prose -->`
- Explore dashed rendering: `<!-- mock-ahead: derived-fact rendering; extends the wave2b inferred x-ray overlay (drawInferred) -->`
- Monotonicity verdict: `<!-- mock-ahead: live verdict from monotonic.ts (plan §7.3); banned tokens NOT EXISTS, MINUS, BNODE(), BIND(IRI()), aggregates -->`
- Policy sources: update the existing impl-sync comment at the page title in the same commit so it records the relabel and the Rules tab removal.

### Precedent

`#sub-governance` is the model to copy in shape, deliberately, so both screens can be compared side by side during review. Reuse these patterns. The `.tabs` bar with `govTab()`-style switching. The `kpi-row` of `stat-card`s with `.sv`/`.sl` and `title` tooltips. The `table-card` wrapping a `data-table`. The `doc-card` grammar: `dc-head` with kind-swatch, `dc-stats` counts, `ghost-btn` actions. The `drawer-backdrop` plus `aside.drawer` head/body/foot shell. The `oninput` live-preview wiring from `updateShaclPreview()`.

### Non-goals

No changes under `app/src/`, none at all. No new dependencies. No backend, no real data: every count and fact is seeded inline like `SRC_DOCS` and `STATEMENTS`. No second prototype file: evolve `prototype.html` in place, in a worktree if the diff feels risky.

### Done when

`cd app && pnpm gate` is green (the prototype is prose-linted), and a human has clicked through the screens and confirmed the derivation card and the Why panel feel right. That confirmation is human gate G2 in `.claude/plans/axioms-progress.md`; the loop stops there and does not proceed to Phase 1 without it.

## 19.2 Phase 1 execution guide

### Goal

*Rewritten 2026-08-04 after G1 ruled two engines: oxigraph in production, EYE in dev only.* Widen the SHACL validator from two constraint components to the seven the rule drawer offers, all as SPARQL over oxigraph. Move the five seeded shapes out of the `shacl_shape` table into `urn:weave:policy:*` named graphs. No new runtime dependency. The Rules screen must stay behaviour-identical over seed: the proof is a golden report fixture captured before any change.

**Do not fan Phase 1 out across agents.** It is one coherent change across `lib/shacl/`, `store/governance.ts`, two migrations, the seed and a golden fixture. Splitting it produces a red intermediate state (§13).

### Human gates

Phase 1 is blocked until two human gates clear, and a third sits inside it.

- **G1: CLEARED 2026-08-04.** Two engines: oxigraph in production, `eyereasoner` as a dev-only test oracle. Core SHACL is ours to build. Decision 5 in §3 is overturned and rewritten accordingly.
- **G2: CLEARED 2026-08-04.** Phase 0 was reviewed in use and refined; the six rulings from that round are in the ledger and they bind this phase and every later one.
- **~~G3: the dependency audit~~. CLOSED, not cleared.** There is no dependency to audit: G1 removed `shacl-engine` from the plan. The measurement is kept in `.claude/plans/axioms-dependency-audit.md` as the evidence behind the ruling.

### Warnings: read all five before task 1

1. **Migration numbers.** `0022_ai_cost.sql` already exists and the numbers have collided once before. Run `ls app/migrations/` immediately before writing either migration and renumber if anything new has landed.
2. **No `r2rml_mapping` table.** The warehouse harvest was cut from this epic on 2026-08-03. `0023_axioms.sql` must not create it, whatever older drafts of §6.2 say.
3. **The `0024` guard must not break fresh installs.** Migrations run before seed, so zero axioms is legitimate on a new database. Refuse the drop only when `shacl_shape` has rows AND `axiom` has none.
4. **`assertPathOccurs` and `assertPopulated` survive the swap.** Both are standard-level requirements in `docs/standards/semantic-web.md`. The first stays a runtime throw. The second becomes an `applicable: boolean | null` field plus a CI test over the seeded axioms. It must never throw at runtime, because a throw breaks an empty first-run workspace with a 500.
5. **Nothing currently loads the shapes at validation time.** After the move, shapes live in policy graphs, but `loadDeltaView` loads main only and `loadBranchView` loads main plus branch. Neither carries a policy graph. `loadPolicyStore(x)` must run on the same `Executor` as the validation call, so it sees uncommitted staging inside a transaction.

Two more from the G2 review, both binding here. **The Policy sources screen is deleted.** Its statements list is now the first tab of the Rules screen. "The governance page stays behaviour-identical" means that tab, and the route is `/rules`. **The UI word is Rules, the code word is axiom**: this phase writes the `axiom` table and nothing in `app/src/` renames itself.

Two facts to hold alongside those. The change to `rdfs:subClassOf*` transitive targeting is a verified no-op: no kind class subclasses another kind class in the seed. And the golden report diff must be empty except for `sourceShape` becoming an IRI and the new `applicable` field. Anything else is a regression until proven otherwise.

### Read first

| What | Why |
|---|---|
| `axioms-and-reasoner.md` §5, §6, §8 | The standards resolutions, the data model (named graphs, both migrations, skolemisation) and the swap design. Settled questions: do not re-litigate. |
| `app/src/lib/shacl/validate.ts` | The `ValidationResult`, `ShapeReport` and `ValidationReport` interfaces you must preserve, plus `assertPopulated`, `assertGraphIri` and `countTargets`, the parts that survive. |
| `app/src/lib/shacl/shapes.ts` | `ShapeRow` and `compileShape`: what `render.ts` replaces. The refuse-what-you-cannot-round-trip discipline carries into `skolem.ts`. |
| `app/src/lib/shacl/cache.ts` and `index.ts` | The 1h per-graph report cache and the public surface callers import. `invalidate` calls in `store/governance.ts` must keep working. |
| `app/src/lib/store/governance.ts` (lines 72 to 100) | `shaclResults` keys a Map by `shapes[].id` and reads it back via `results.get(r.sourceShape)`. Both sides must switch to the IRI together. |
| `app/src/lib/store/merge.ts` (around line 410) | The merge gate calls `validateGraph` directly over `loadDeltaView`, never `getReport`. This is call site number one for warning 5. |
| `app/src/lib/sparql/branch.ts` | `SELECT_VIEW` and `loadGraph`: the exact SQL pattern `loadPolicyStore` copies. |
| `app/src/lib/db/quads.ts` (`addQuads`, line 101) | The only write path into a named graph. The backfill script must go through it so `change_log` rows exist. |
| `app/migrations/0003_baseline.sql` (lines 830 to 856) | The `shacl_shape` and `gov_statement` DDL being replaced, including the `shape_id` FK comment explaining why the FK exists. |
| `app/seed/data/governance.json` | The `rules[]` array: five shape rows. It stays unchanged as input; only what `seed.mjs` does with it changes. |
| `docs/standards/semantic-web.md` | Binding. §5 lists where it disagrees with the code and which side wins in each case. |

### Ordered tasks, one commit each

#### Task 1: golden report fixture, before any behaviour change

Creates: `app/src/lib/shacl/__fixtures__/seeded-report.golden.json`, `app/src/lib/shacl/golden.test.ts`. Modifies and deletes nothing.

Run the *current* engine over the seeded main graph and pin the full `ValidationReport` to disk. The test recomputes and deep-compares; `UPDATE_GOLDEN=1` regenerates the fixture.

```ts
// golden.test.ts
it("matches the golden seeded report", async () => { /* deep-equal against fixture */ });
```

Sort shapes and results deterministically before writing, or the diff in task 7 becomes noise. This fixture survives the deletion of `shapes.ts`. It is what lets the swap ship as one reviewable change, so it lands first, alone, before anything else moves.

#### Task 2: `lib/shacl/constraints.ts`, the seven components

*Replaces the dependency audit, which G1 made moot on 2026-08-04.*

Creates: `app/src/lib/shacl/constraints.ts`, `app/src/lib/shacl/constraints.test.ts`. Modifies nothing yet.

One module, one job. Given a compiled constraint and a path, it produces the SPARQL that finds the focus nodes failing that constraint. `validateShape` already does this for two components by hand. This generalises it, and nothing else.

```ts
/** Every component the rule drawer offers, and no more. Anything else throws. */
export type Constraint =
  | { component: "sh:MinCountConstraintComponent"; minCount: number }
  | { component: "sh:MaxCountConstraintComponent"; maxCount: number }
  | { component: "sh:HasValueConstraintComponent"; hasValue: string }
  | { component: "sh:DatatypeConstraintComponent"; datatype: string }
  | { component: "sh:PatternConstraintComponent"; pattern: string }
  | { component: "sh:InConstraintComponent"; in: readonly string[] }
  | { component: "sh:RangeConstraintComponent"; min?: number; max?: number }
  | { component: "sh:ClassConstraintComponent"; class: string };

/** The SELECT whose rows are the failures: ?focus, and ?value where the
 *  component reports one. Never interpolates a raw string: every literal goes
 *  through the same escaping helper. */
export function constraintQuery(
  graph: string, targetClass: string, path: PathSpec, c: Constraint,
): string;
```

Escaping is the security-relevant part, so it is one function used by every branch, not eight inline template literals. A `sh:pattern` value is a user-authored regex arriving from a document: it goes into the query as an escaped literal, never as query syntax.

#### Task 3: `lib/rdf/skolem.ts`

Creates: `app/src/lib/rdf/skolem.ts`, `app/src/lib/rdf/skolem.test.ts`. (New directory; `lib/rdf/` does not exist yet.)

```ts
import type { Quad } from "oxigraph";

/** Replaces every blank node with a stable path-derived IRI. Throws SkolemError
 *  on a cycle, an orphan bnode, or a bnode shared between two parents. */
export function skolemise(quads: readonly Quad[], base: string): Quad[];

export class SkolemError extends Error {}
```

Every blank node must be reachable from exactly one named subject via one predicate. The minted IRI is `{parentIri}/{localName(predicate)}`, with `-{n}` appended on sibling collision, and recursion continues with the minted IRI as the new parent. Idempotent: skolemising already-skolemised quads is a no-op, which is what makes the backfill re-runnable.

One implementation for shapes now, OWL restrictions and R2RML term maps later (§6.4). Pure function, no behaviour change anywhere yet.

#### Task 4: `lib/shacl/render.ts`

Creates: `app/src/lib/shacl/render.ts`, `app/src/lib/shacl/render.test.ts`. Modifies nothing yet: `shapes.ts` still owns runtime compilation until task 7.

```ts
/** The seed/backfill row shape. Moves here from shapes.ts when shapes.ts dies. */
export interface ShapeRow { id: string; targetKind: string; targetLabel: string;
  path: string; severity: "violation" | "warning"; constraint: string;
  message: string; source: string | null; note: string | null; }

/** Renders one row to SHACL Turtle. Throws on a constraint it cannot express. */
export function renderShape(row: ShapeRow): string;
```

The output must parse with `oxigraph.parse` and, after `skolemise`, round-trip losslessly. This is the one code path both `seed.mjs` and the backfill script share, so seed and backfill can never disagree.

#### Task 5: migration `0023_axioms.sql`

Creates: `app/migrations/0023_axioms.sql`. DDL only, nothing reads it yet, nothing breaks.

**Run `ls app/migrations/` first** (warning 1) and renumber if `0023` is taken. **Do not create `r2rml_mapping`** (warning 2). Migrations are immutable once landed (`.claude/rules/migrations.md`).

```sql
CREATE TABLE axiom (
  iri        TEXT PRIMARY KEY,
  kind       TEXT NOT NULL CHECK (kind IN ('check', 'derivation', 'vocabulary')),
  label      TEXT NOT NULL,
  graph      TEXT NOT NULL,           -- the urn:weave:policy:* graph holding the body
  enabled    BOOLEAN NOT NULL DEFAULT TRUE,
  severity   TEXT CHECK (severity IN ('violation', 'warning')),
  source     TEXT,
  quote      TEXT,
  confidence REAL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'check') = (severity IS NOT NULL))
);

CREATE TABLE axiom_exception (
  axiom_iri   TEXT NOT NULL REFERENCES axiom (iri) ON DELETE CASCADE,
  s TEXT NOT NULL, p TEXT NOT NULL, o TEXT NOT NULL,
  o_kind      TEXT NOT NULL,
  o_datatype  TEXT NOT NULL DEFAULT '',
  o_lang      TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL,
  excluded_by TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (axiom_iri, s, p, o, o_kind, o_datatype, o_lang)
);

ALTER TABLE gov_statement
  ADD COLUMN axiom_iri TEXT REFERENCES axiom (iri) ON DELETE SET NULL;
```

The axiom's body is never in the table: the SHACL RDF lives in the policy graph, the one source of truth. Two copies of a rule is how a rule and its enforcement disagree. The `derivation_run`, `derived_fact` and `competency_question` tables from §6.2 belong to Phases 2 and 3. Leaving them out here is fine; their numbers get assigned then.

#### Task 6: `scripts/backfill-shapes.mjs` plus the seed switch

Creates: `app/scripts/backfill-shapes.mjs`. Modifies: `app/scripts/seed.mjs`. `app/seed/data/governance.json` stays byte-identical: `rules[]` remains the input format.

The backfill, for each `shacl_shape` row: render via `render.ts`, parse with `oxigraph.parse`, `skolemise`, write through `addQuads(x, 'urn:weave:policy:<doc>', ...)` so `change_log` rows exist and the projection sees them. Then insert the `axiom` row (`kind = 'check'`) and set `gov_statement.axiom_iri`. **Idempotent**: skolem IRIs are stable and `addQuads` is `ON CONFLICT DO NOTHING`. Assert row-count parity (five shapes in, five axioms out) before exiting 0.

`seed.mjs` stops writing `shacl_shape` and calls the same `render.ts` path into the policy graphs. Shapes for statements tie to `urn:weave:policy:<doc>` by document; anything unattached would use `urn:weave:policy:workspace`, though the seed has none.

#### Task 7: shapes come from the store, and the seven components go live

*Rewritten 2026-08-04 after G1. This was "the engine swap"; there is no engine to swap in.*

Creates: `app/src/lib/shacl/parse.ts`, `app/src/lib/shacl/parse.test.ts`, `app/src/lib/shacl/applicability.ts`, `app/src/lib/shacl/applicability.test.ts`.
Modifies: `app/src/lib/shacl/validate.ts`, `app/src/lib/shacl/index.ts`, `app/src/lib/sparql/branch.ts` (adds `loadPolicyStore`), `app/src/lib/store/governance.ts` (IRI keying), the golden fixture.
Deletes: `app/src/lib/shacl/shapes.ts` and `app/src/lib/shacl/shapes.test.ts`, in this commit, along with `loadShapes` and `assertPathOccurs`. `ShapeRow` already moved to `render.ts` in task 4.

```ts
// sparql/branch.ts: unions every graph whose IRI starts urn:weave:policy:.
// Same Executor as the validation call, so it sees uncommitted staging (warning 5).
export async function loadPolicyStore(x: Executor): Promise<Store>;

// shacl/parse.ts: the reverse of render.ts. Reads SHACL RDF out of the policy
// store into the CompiledShape the validator already understands. Throws
// ShaclError on any component outside the seven.
export function parseShapes(policy: Store): CompiledShape[];

// shacl/applicability.ts
export function applicability(
  store: Store, graph: string, shapeIri: string, path: PathSpec,
): boolean | null;
```

`shapes.ts` parsed a table row's `constraint_` string; `parse.ts` parses RDF. Same closed list, same loud failure, same `CompiledShape` out, so `validateShape` needs only the seven-component widening from task 2 and the rest of `validate.ts` stands. That is the whole reason this phase is small.

What still moves:

- `sourceShape` becomes the shape IRI. `governance.ts` keys its Map by IRI on both sides (lines 72 to 100). The Versions deep link `?tab=rules&rule=` now carries an IRI; the `/rules` route and its redirect are Phase 3, not here.
- `applicable: boolean | null` joins `ShapeReport`, per §8.4. No targets means `false`. A single-predicate path with zero occurrences means `false`. Occurrences mean `true`. A sequence, alternative or `*` path means `null`. `assertPathOccurs` is deleted in this commit, and `applicability.test.ts` is what replaces it.
- Target selection uses `rdfs:subClassOf*`: a verified no-op over seed, since no kind class subclasses another kind class.

Finally, regenerate the golden fixture. The diff must show `sourceShape` id-to-IRI and the added `applicable` field, and **nothing else**. A human reads that diff and signs off; it ships in this commit.

#### Task 8: migration `0024_drop_shacl_shape.sql` plus the last reads

Creates: `app/migrations/0024_drop_shacl_shape.sql`. Modifies: whatever still reads `shacl_shape` or `gov_statement.shape_id` (grep both; `store/governance.ts` statements query is the known one). Deletes those reads in the same commit (THE LAW).

Re-run `ls app/migrations/` first (warning 1). The guard, corrected 2026-08-02 (warning 3):

```sql
DO $$ BEGIN
  IF (SELECT count(*) FROM shacl_shape) > 0
     AND (SELECT count(*) FROM axiom WHERE kind = 'check') = 0 THEN
    RAISE EXCEPTION 'shacl_shape has rows but axiom has none: run scripts/backfill-shapes.mjs first';
  END IF;
END $$;

ALTER TABLE gov_statement DROP COLUMN shape_id;
DROP TABLE shacl_shape;
```

A fresh database (both empty) passes. A seeded-but-unbackfilled one refuses, which is the only case with something to lose. `StatementSchema.shape` keeps its wire name and `string | null` type, now carrying an IRI: no contract break, no openapi churn.

### Tests

Unit, all in `pnpm gate`:

- `app/src/lib/rdf/skolem.test.ts`: `it("mints path IRIs for a nested property tree")`, `it("appends -2 on sibling collision")`, `it("throws on a blank node cycle")`, `it("throws on a blank node shared between two parents")`, `it("throws on an orphan blank node")`, `it("is a no-op over already-skolemised quads")`.
- `app/src/lib/shacl/render.test.ts`: `it("renders all five seeded shapes to Turtle oxigraph can parse")`, `it("round-trips a rendered shape through parse and skolemise without loss")`, `it("throws on a constraint it cannot express")`.
- `app/src/lib/shacl/applicability.test.ts`: `it("reports every seeded axiom as applicable")` (this is the CI guard replacing the `assertPathOccurs` throw, warning 4), `it("returns false when the shape has no targets")`, `it("returns false when a single-predicate path never occurs")`, `it("returns null for a sequence path")`.
- `app/src/lib/shacl/constraints.test.ts`: one `it()` per component naming what it catches, plus `it("escapes a literal that contains a quote")` and `it("escapes a sh:pattern regex rather than injecting it as syntax")`.
- `app/src/lib/shacl/parse.test.ts`: `it("round-trips every seeded shape through render and parse")`, `it("throws on a constraint component outside the seven")`, `it("reads an inverse path back as inverse")`, `it("renders a sequence path as property-path text")`.

Contract, over the seeded stack:

- `app/src/lib/shacl/golden.test.ts`: `it("matches the golden seeded report")`. Pinned in task 1, regenerated with a signed-off two-line diff in task 7.
- `app/e2e/api/contracts.spec.ts:205`: `cmp-deputy` must stay exactly `{violations: 1, warnings: 0}`. Do not touch the assertion; make the code satisfy it.
- Backfill idempotence: run `scripts/backfill-shapes.mjs` twice against a seeded database; second run changes zero rows.

e2e and visual: `pnpm e2e` (governance page, entities counts, merge gate) and `pnpm e2e:visual` (`entities.png` must not change). Re-check by hand: Overview and Explore KPI strips, entity detail, the Versions compliance chip.

### Precedents

| Need | Copy from |
|---|---|
| Stable path IRIs instead of blank nodes | `app/scripts/graph-triples.mjs` lines 240 to 248: edge rationale reification already mints them |
| Union-of-graphs SQL for `loadPolicyStore` | `SELECT_VIEW` and `loadGraph` in `app/src/lib/sparql/branch.ts` |
| Writing quads so `change_log` and the projection see them | `addQuads` in `app/src/lib/db/quads.ts` (line 101) |
| Refuse-what-you-cannot-round-trip error discipline | `ShaclError` in the outgoing `app/src/lib/shacl/shapes.ts` |
| Cache invalidation on shape change | `invalidate` in `app/src/lib/shacl/cache.ts`, called from `store/governance.ts` |
| Validation over a hypothetical view | `blockingViolations` in `app/src/lib/store/merge.ts` (around line 410) |
| Idempotent seed-style script structure | `app/scripts/seed.mjs` |

### Non-goals

- **No reasoner.** No `lib/reason/`, no rules, no derivations, no `urn:weave:graph:derived`, no monotonicity gate. All Phase 2.
- **No `r2rml_mapping` table and no harvest anything.** Cut from this epic 2026-08-03.
- **No navigation changes.** `/axioms` does not exist yet; the `?tab=rules&rule=` to `/axioms?tab=checks&axiom=` redirect is Phase 3.
- **No new UI.** The governance page stays behaviour-identical; that is the exit condition, not a starting point for improvements.
- **No `derivation_run`, `derived_fact` or `competency_question` DDL.** Later phases own those tables.
- **No ODRL triples.** `may_i` is SHACL-based per the standard, and out of this phase anyway.
- **No vocabulary authoring.** OWL axioms in main are Phase 2b territory.
- **No fan-out.** Stated at the top; stated again here on purpose.

### Done when

All of the following, with output pasted verbatim per `CLAUDE.md`:

```
cd app && pnpm gate
cd app && pnpm test
cd app && pnpm crap
cd app && pnpm e2e
cd app && pnpm e2e:visual
```

And:

- The golden fixture diff between task 1 and task 7 shows only `sourceShape` id-to-IRI and the added `applicable` field, and a human has signed it off.
- `contracts.spec.ts:205` still asserts `cmp-deputy` at `{violations: 1, warnings: 0}` unchanged, and passes.
- A fresh install works: drop the database, run all migrations, seed, load the governance page. Zero axioms before seed must not trip the `0024` guard.
- `scripts/backfill-shapes.mjs` run twice against a seeded pre-`0024` database changes zero rows on the second pass.
- `shacl_shape`, `gov_statement.shape_id`, `shapes.ts` and the dead parts of `validate.ts` are gone, in the same commits that stopped reading them.
- `docs/standards/semantic-web.md` reflects §5's resolutions (IRI table fixed, HermiT sentence deleted, `assertPathOccurs` described as the `applicable` field plus CI test).
- Rebuild before trusting green: fresh container, no stale `tsconfig.tsbuildinfo`.

## 19.3 Phase 2 execution guide

**Goal.** Build the reasoner as a headless module `app/src/lib/reason/` with a
save-time monotonicity gate, a fixed OWL 2 RL rule table, a fixed-point loop,
persistence, one job, four MCP tools and two API routes. It ends when a real
derivation run renders on the existing `Activity → Inference runs` page via
one `recordActivity` call.

**Blocked by Phase 1** (policy graphs, `axiom` and `derivation_run` and
`derived_fact` tables, `loadPolicyStore`). Runs in a worktree parallel with
Phases 2b and 5.

### Read first

| File | Why |
|---|---|
| Part I sections 6.2, 7, 10, 15 | The design you are implementing. Do not re-derive it. |
| `app/src/lib/sparql/store.ts` | `query()` (L150) returns raw oxigraph results. `QUERY_LIMITS` (L76). `queryForm` (L46). The private helpers you will export live at L87 and L105. |
| `app/src/lib/sparql/branch.ts` | `loadGraph` (L176), `loadBranchView` (L107), `tripleKey` (L63) shows the key format to mirror. |
| `app/src/lib/sparql/guarded.ts` | The forked-worker budget path already exists. Do not build a second guard. |
| `app/src/lib/sparql/serialize.ts` L40-58 | So you know exactly what NOT to call and why. |
| `app/src/lib/insights/` plus `app/src/lib/jobs/boss.ts` and `handlers.ts` | The module shape to copy: pure core, thin store, 22-line job file, one side-effect import. |
| `app/src/lib/store/provenance.ts` L215-300 | `recordActivity` and the `NewActivity` shape. |
| `app/src/ui/templates/activity/activityDerive.ts` L73-120 | `deriveRuns` parses reasoning ledger rows. Shape your activity row so its fields populate. |
| `app/src/lib/db/quads.ts` | `addQuads` writes `change_log` in the same CTE. |
| `app/src/lib/export/index.ts` L37-48 | The unfiltered `listGraphs` you will fence. |
| `app/migrations/0023_axioms.sql` (Phase 1 output) | Column lists for `derivation_run`, `derived_fact`, `axiom_exception`. |
| `app/src/lib/shacl/` post-swap | `loadPolicyStore(x)` is where rules load from. |
| `app/src/lib/mcp/tools.ts` and `app/prompts/mcp.tools.md` | Tool registration shape and the verbatim-description rule. |
| `.claude/rules/sparql.md`, `.semgrep/weave.yml` | Write-path law. The reasoner writes only `urn:weave:graph:derived`. |

### Warnings: the three ways a weaker agent gets this wrong

**1. Rule bodies must never name a graph.** The stored rule is
`CONSTRUCT { template } WHERE { body }` with no `GRAPH` and no `FROM`
anywhere. The runner composes
`SELECT * WHERE { GRAPH <g> { body } }` itself. `GRAPH` and `FROM` are on the
monotonicity denylist. A rule that hard-codes `urn:weave:graph:main` matches
nothing on a branch view and the branch preview silently derives zero. Every
rule you write, including all 13 OWL RL constants, is graph-free.

**2. Never call `serializeResult` inside the loop.** It flattens terms to
strings (`serialize.ts:51`): `"5"^^xsd:integer` becomes `"5"`, the language
tag vanishes, and an IRI object becomes indistinguishable from a literal.
Use the raw `Map<string, Term>[]` that `query()` returns for SELECT and build
conclusion quads from real `Term` objects.

**3. Derived quads go back into the store under the SAME graph IRI `g` the
runner injected.** A derived quad added under any other graph is invisible to
the next iteration and chaining silently stops at depth 1. The
asserted-versus-derived split is a persistence-time concept (`derived_fact`
rows, `urn:weave:graph:derived`), not an in-loop one. `fixpoint.test.ts` has
a named test that fails if you get this wrong.

### Ordered tasks (one commit each)

**Task 1: export the two private SPARQL helpers, document the derived-graph
rule.**
Modify `app/src/lib/sparql/store.ts`: add `export` to `stripLiteralsAndIris`
(L87) and `assertWithinLimits` (L105). No rename, no body change. Modify
`app/src/lib/sparql/branch.ts`: add to the file header comment that
`urn:weave:graph:derived` is deliberately invisible to every branch view, so
unreviewed inference can never create or clear a merge-gate violation.
Acceptance: `pnpm gate` green; existing `store.test.ts` untouched and green.

**Task 2: `rules.ts`, the rule splitter and template parser.**
Create `app/src/lib/reason/rules.ts` and `rules.test.ts`.

```ts
import { stripLiteralsAndIris } from "../sparql/store";

export class RuleParseError extends Error {}

export interface RuleParts {
  prologue: string; // PREFIX/BASE lines, may be empty
  template: string; // inside the CONSTRUCT braces
  body: string;     // inside the WHERE braces
}

export type TemplateTerm =
  | { kind: "var"; name: string }
  | { kind: "iri"; value: string }
  | { kind: "literal"; value: string; datatype?: string; lang?: string };

export interface TemplatePattern {
  s: TemplateTerm;
  p: TemplateTerm;
  o: TemplateTerm;
}

export interface Rule {
  iri: string;   // axiom IRI, or "owlrl:<name>" for the fixed table
  label: string;
  parts: RuleParts;
  patterns: readonly TemplatePattern[]; // parsed template
}

/** Brace-depth scan over stripLiteralsAndIris(sparql). Throws RuleParseError
 *  on anything it cannot split: nested CONSTRUCT, missing WHERE, unbalanced
 *  braces. It is a bracket matcher over a required form, not a parser. */
export function splitConstruct(sparql: string): RuleParts;

/** Tokenises the template into dot-separated triple patterns. Accepts only:
 *  ?var, <iri>, prefixed names resolvable from the prologue, "lit",
 *  "lit"^^<dt>, "lit"@lang, and the keyword `a` (rdf:type). Refuses `[`,
 *  `_:`, `;`, `,` and paths by throwing RuleParseError naming the token. */
export function parseTemplate(template: string, prologue: string): TemplatePattern[];

export function compileRule(iri: string, label: string, sparql: string): Rule;
```

Split algorithm: blind the text, find the top-level `{...}` after
`CONSTRUCT`, then the top-level `{...}` after `WHERE`, then map the offsets
back to the original string so literal content survives. Everything before
`CONSTRUCT` is the prologue.
Acceptance: `rules.test.ts` passes, including a case with `}` inside a
string literal and inside an IRI.

**Task 3: `monotonic.ts`, the save-time gate.**
Create `app/src/lib/reason/monotonic.ts` and `monotonic.test.ts`.

```ts
import { assertWithinLimits, queryForm, stripLiteralsAndIris } from "../sparql/store";
import { splitConstruct, parseTemplate } from "./rules";

export class MonotonicityError extends Error {
  constructor(readonly token: string, detail: string) { super(detail); }
}

/** Token-boundary regexes over the BLINDED body. UNION and FILTER are
 *  deliberately absent: both are monotone and allowed. */
export const DENYLIST: readonly string[] = [
  "MINUS", "EXISTS", "NOT EXISTS", "BIND", "VALUES", "BNODE", "UUID",
  "STRUUID", "IRI(", "URI(", "GROUP BY", "HAVING", "COUNT", "SUM", "AVG",
  "MIN", "MAX", "SAMPLE", "GROUP_CONCAT", "OPTIONAL", "SERVICE", "LIMIT",
  "OFFSET", "ORDER BY", "GRAPH", "FROM",
];

/** Throws MonotonicityError naming the offending token, or returns the
 *  validated parts. Checks, in order:
 *  1. queryForm(sparql) === "CONSTRUCT"
 *  2. assertWithinLimits(sparql)  (re-thrown with a rule-author message)
 *  3. splitConstruct over the blinded text
 *  4. every DENYLIST token absent from the blinded body (word boundary)
 *  5. template has no `[` and no `_:`
 *  6. every ?var in the template occurs in the body (two regex scans,
 *     set difference)                                                    */
export function assertMonotonic(sparql: string): RuleParts;
```

Add a `ponytail:` comment stating the ceiling: this syntactic gate rejects
some legitimately monotone rules (`EXISTS` in positive position). Direction
of error is safe; the caps bound even a gate mistake; upgrade path is
`sparqljs` as a dev-time AST check.
Acceptance: `monotonic.test.ts` passes with one `it.each` row per DENYLIST
token, one per allowed construct, and the literal-blinding case.

**Task 4: `owlrl.ts`, the fixed rule table.**
Create `app/src/lib/reason/owlrl.ts` and `owlrl.test.ts`. All 13 rules,
graph-free BGP bodies (plus `FILTER` on the two functional rules):

```sparql
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX owl:  <http://www.w3.org/2002/07/owl#>

# scm-sco  CONSTRUCT { ?c1 rdfs:subClassOf ?c3 }
#          WHERE { ?c1 rdfs:subClassOf ?c2 . ?c2 rdfs:subClassOf ?c3 . }
# scm-spo  CONSTRUCT { ?p1 rdfs:subPropertyOf ?p3 }
#          WHERE { ?p1 rdfs:subPropertyOf ?p2 . ?p2 rdfs:subPropertyOf ?p3 . }
# cax-sco  CONSTRUCT { ?x a ?c2 } WHERE { ?c1 rdfs:subClassOf ?c2 . ?x a ?c1 . }
# cax-eqc1 CONSTRUCT { ?x a ?c2 } WHERE { ?c1 owl:equivalentClass ?c2 . ?x a ?c1 . }
# cax-eqc2 CONSTRUCT { ?x a ?c1 } WHERE { ?c1 owl:equivalentClass ?c2 . ?x a ?c2 . }
# prp-dom  CONSTRUCT { ?x a ?c } WHERE { ?p rdfs:domain ?c . ?x ?p ?y . }
# prp-rng  CONSTRUCT { ?y a ?c } WHERE { ?p rdfs:range ?c . ?x ?p ?y . }
# prp-spo1 CONSTRUCT { ?x ?p2 ?y } WHERE { ?p1 rdfs:subPropertyOf ?p2 . ?x ?p1 ?y . }
# prp-inv1 CONSTRUCT { ?y ?p2 ?x } WHERE { ?p1 owl:inverseOf ?p2 . ?x ?p1 ?y . }
# prp-inv2 CONSTRUCT { ?y ?p1 ?x } WHERE { ?p1 owl:inverseOf ?p2 . ?x ?p2 ?y . }
# prp-trp  CONSTRUCT { ?x ?p ?z }
#          WHERE { ?p a owl:TransitiveProperty . ?x ?p ?y . ?y ?p ?z . }
# prp-symp CONSTRUCT { ?y ?p ?x } WHERE { ?p a owl:SymmetricProperty . ?x ?p ?y . }
# prp-fp   CONSTRUCT { ?y1 owl:sameAs ?y2 }
#          WHERE { ?p a owl:FunctionalProperty . ?x ?p ?y1 . ?x ?p ?y2 .
#                  FILTER (?y1 != ?y2) }
# prp-ifp  CONSTRUCT { ?x1 owl:sameAs ?x2 }
#          WHERE { ?p a owl:InverseFunctionalProperty . ?x1 ?p ?y . ?x2 ?p ?y .
#                  FILTER (?x1 != ?x2) }
```

```ts
export const OWL_RL_RULES: readonly Rule[]; // compileRule("owlrl:scm-sco", ...)

/** Families deliberately not implemented, with the reason, so the coverage
 *  claim stays bounded and honest. */
export const EXCLUDED_RL_FAMILIES = [
  { family: "eq-*", reason: "quadratic owl:sameAs blowup" },
  { family: "cls-* beyond cax-*", reason: "restriction classes not modelled" },
  { family: "dt-*", reason: "datatype reasoning out of scope" },
] as const;
```

Note in the file: `scm-sco` is written as a two-hop BGP, not
`rdfs:subClassOf*`. The fixed-point loop computes the same closure, the rule
spends no path op against `QUERY_LIMITS`, and the BGP body keeps it inside
the EYE differential. `prp-fp` and `prp-ifp` conclude `owl:sameAs` triples;
since `eq-*` is excluded these are inert flags for the UI, not equality
semantics. Say so in the file.
Acceptance: `owlrl.test.ts` passes: every rule clears `assertMonotonic` and
`assertWithinLimits`, and the exclusion list matches exactly.

**Task 5: `fixpoint.ts`, the loop.**
Create `app/src/lib/reason/fixpoint.ts` and `fixpoint.test.ts`.

```ts
import type { Quad, Term } from "oxigraph";
import { Store, namedNode, literal, quad } from "oxigraph";
import { query } from "../sparql/store";
import type { Rule, TemplatePattern } from "./rules";

export const CAPS = { maxIterations: 12, maxDerived: 20_000 } as const;

export interface FiredFact {
  axiomIri: string;
  iteration: number;
  quad: Quad;
  premises: ReadonlyMap<string, Term>; // the SELECT binding row, raw Terms
}

/** Mirrors branch.ts tripleKey: kind + lexical for s, p, o joined with
 *  "\0", including the object datatype and language. */
export function quadKey(q: Quad): string;

/** Substitutes row bindings into parsed template patterns. Throws if a
 *  template var is unbound (the gate guarantees it never is). */
export function instantiate(
  patterns: readonly TemplatePattern[],
  row: ReadonlyMap<string, Term>,
  graph: string,
): Quad[];

/** ONE iteration, pure over its inputs. Composes per rule:
 *    `${rule.parts.prologue} SELECT * WHERE { GRAPH <${graph}> { ${rule.parts.body} } }`
 *  and runs it with query(sparql, store). Skips conclusions already in
 *  `seen`; mutates `seen` for the ones it fires. Stops early and reports
 *  capped once derivedSoFar + fired.length exceeds maxDerived. */
export function step(
  store: Store,
  graph: string,
  rules: readonly Rule[],
  seen: Set<string>,
  iteration: number,
  derivedSoFar: number,
  maxDerived: number,
): { fired: FiredFact[]; capped: boolean };

export interface FixpointResult {
  status: "done" | "capped";
  iterations: number;
  fired: FiredFact[];
}

/** Seeds `seen` from store.match(null, null, null, namedNode(graph)), then
 *  loops step(); after each iteration adds every fired quad to the store
 *  UNDER graph (warning 3); returns capped with NO partial apply intent
 *  when either cap trips. */
export function runFixpoint(
  store: Store,
  graph: string,
  rules: readonly Rule[],
  caps?: typeof CAPS,
): FixpointResult;
```

The `graph` argument is always a server-minted IRI (`MAIN_GRAPH` or a branch
ULID IRI), never request data, which is why the template-string composition
does not violate `.claude/rules/sparql.md`. Guard it anyway:
`if (!/^urn:weave:/.test(graph)) throw`.
Add the `ponytail:` comment from Part I section 7.2: naive evaluation, every
rule re-queries the whole store per iteration, fine at 1k quads; upgrade to
delta-driven evaluation when a run exceeds 2 seconds.
Acceptance: `fixpoint.test.ts` passes, including the depth-3 chain and the
branch-IRI case that proves rule text is graph-independent.

**Task 6: W3C OWL 2 RL conformance cases.**
Create `app/src/lib/reason/__fixtures__/w3c-rl/<rule>/premise.ttl` and
`conclusion.ttl` per implemented rule, plus
`app/src/lib/reason/w3c-rl.test.ts`. Build the fixtures by hand-copying the
smallest applicable entries from the W3C OWL 2 conformance test suite (or
minimal equivalents you author, cited in a header comment); keep each under
15 triples. The test: `oxigraph.parse` the premise into a fresh `Store`
under `urn:weave:test`, `runFixpoint` with `OWL_RL_RULES`, assert every
conclusion triple is present. An `it.each` over a `CASES` array whose names
are asserted to cover all 13 rule ids exactly, so a rule cannot silently
lose its case.
Acceptance: `w3c-rl.test.ts` green with 13 covered rule ids.

**Task 7: the EYE differential.**
`pnpm add -D eyereasoner` (dev only; record the installed size in your
report). Create `app/src/lib/reason/__fixtures__/differential.ttl` (hand
authored, under 100 triples, header comment mapping triple groups to rule
ids: a 4-deep subclass chain, an inverse pair, a transitive property, a
symmetric property, domain and range, equivalent classes, a subproperty)
and `app/src/lib/reason/eye.differential.test.ts`.

Translation, mechanical because bodies are BGP and graph-free:

```
CONSTRUCT { T } WHERE { B }   becomes   { B } => { T } .
```

```ts
/** Returns null for a rule whose body is not a pure BGP (FILTER, UNION,
 *  paths). Null means SKIPPED, and the skip list is itself asserted. */
export function toN3Rule(rule: Rule): string | null;

const EXPECTED_SKIPPED = ["owlrl:prp-fp", "owlrl:prp-ifp"]; // FILTER bodies
```

Run our side with `runFixpoint`; run EYE with `n3reasoner` from
`eyereasoner` asking for derivations only (check the installed package
README for the exact option name before writing the call). Normalise both
derived sets to sorted N-Triples and assert multiset equality. Assert
`new Set(skipped)` equals `new Set(EXPECTED_SKIPPED)` exactly: a rule cannot
silently opt out. Do not flag-gate this test. If wall time exceeds 10
seconds, move it to its own vitest project in the CI `test` step and add it
to the `CLAUDE.md` "green gate is necessary, not sufficient" list.
Acceptance: `eye.differential.test.ts` green.

**Task 8: `store.ts`, the thin DB shell, and the pinned premises format.**
Create `app/src/lib/reason/store.ts` and `store.test.ts`. First verify the
0023 tables exist (`\d derivation_run` locally); if not, stop, Phase 1 is
not merged.

The `premises` JSONB format, pinned here per Part I correction list:

```ts
/** Wire-compatible with StagedTermSchema (lib/schemas/proposals.ts:12).
 *  bnode appears only when a body matched a blank node; skolemised graphs
 *  should never produce one, but the format must not lose it if they do. */
export type PremiseTerm =
  | { type: "iri"; value: string }
  | { type: "literal"; value: string; datatype?: string; lang?: string }
  | { type: "bnode"; value: string };

export type Premises = Record<string, PremiseTerm>; // SELECT var name -> term

export function termToPremise(t: Term): PremiseTerm;
```

```ts
export const DERIVED_GRAPH = "urn:weave:graph:derived";

export interface AxiomRow {
  iri: string; kind: "check" | "derivation" | "vocabulary"; label: string;
  graph: string; enabled: boolean; severity: string | null;
  source: string | null; quote: string | null;
}

export async function listAxioms(
  filter: { kind?: AxiomRow["kind"]; enabled?: boolean },
  x?: Executor,
): Promise<AxiomRow[]>;

/** Enabled derivation axioms from the policy graphs, compiled and
 *  gate-checked. A stored rule failing assertMonotonic at load is returned
 *  in `skipped` with the error message, never silently dropped. */
export async function loadRules(
  x: Executor,
): Promise<{ rules: Rule[]; skipped: { iri: string; reason: string }[] }>;

export async function insertRun(x: Executor, graph: string, requestedBy: string): Promise<string>;
export async function finishRun(
  x: Executor, runId: string,
  status: "done" | "capped" | "degraded" | "failed",
  iterations: number, derived: number, detail: string | null,
): Promise<void>;
export async function insertFacts(x: Executor, runId: string, facts: readonly FiredFact[]): Promise<number>;

/** Conclusion-identity keys `${axiomIri}\0${s}\0${p}\0${o}\0${oKind}\0${oDatatype}\0${oLang}`
 *  with empty-string sentinels, matching the axiom_exception PK. */
export async function listExceptions(x: Executor): Promise<Set<string>>;

export async function listRuns(x?: Executor): Promise<DerivationRunRow[]>;
export async function getRunWithFacts(runId: string, x?: Executor): Promise<DerivationRunDetail | null>;
```

`loadRules` reads rule text off the policy store:

```sparql
PREFIX sh: <http://www.w3.org/ns/shacl#>
SELECT ?shape ?construct WHERE { ?shape sh:rule ?rule . ?rule sh:construct ?construct }
```

run on `loadPolicyStore(x)`, joined in JS against `listAxioms({kind:
"derivation", enabled: true})` by shape IRI equal to axiom IRI.
Acceptance: `store.test.ts` green, including the Postgres contract block
(copy the `describe.skipIf(!process.env.DATABASE_URL)` rollback pattern from
`db/quads.test.ts:74-105`).

**Task 9: `run.ts`, `job.ts`, activity, export fence.**
Create `app/src/lib/reason/run.ts` and `job.ts`; modify
`app/src/lib/jobs/handlers.ts` (one import line) and
`app/src/lib/export/index.ts`.

```ts
// run.ts
export async function startDerivationRun(
  requestedBy: string, graph?: string, x?: Executor,
): Promise<{ runId: string }>;   // insertRun + enqueue("reason.run", { runId, graph })

/** Orchestration:
 *  1. loadRules; any skipped rule forces final status "degraded", detail
 *     names it.
 *  2. graph === MAIN_GRAPH: store = await loadGraph(x, MAIN_GRAPH), g = MAIN_GRAPH.
 *     Otherwise: store = await loadBranchView(x, graph), g = graph. Branch
 *     runs persist derived_fact rows only: preview, never DERIVED_GRAPH.
 *  3. runFixpoint(store, g, [...OWL_RL_RULES, ...rules]).
 *  4. Filter fired facts against listExceptions() BEFORE insert.
 *  5. withTransaction: insertFacts; for a MAIN_GRAPH run also
 *     addQuads(x, DERIVED_GRAPH, conclusions) so change_log rows exist;
 *     finishRun; recordActivity(x, { actorId: requestedBy,
 *       activity: "reasoning", target: graph,
 *       label: <shaped for deriveRuns, see below>, generated: [runId] }). */
export async function executeRun(runId: string, graph: string, requestedBy: string): Promise<void>;
```

```ts
// job.ts (copy insights/job.ts, 22 lines)
registerJobHandler("reason.run", async (data) => { ... });
```

Before writing the `recordActivity` call, read
`activityDerive.ts deriveRuns` (L92) and shape `label` and `target` so every
`InferenceRun` field it derives is populated from your row. Add a fixture
row to `activityDerive.test.ts` proving it. Red first: write that test
against the row you intend to write, watch it fail, then write the row.

Export fence, in `app/src/lib/export/index.ts`:

```ts
export const NON_EXPORTED_GRAPHS: readonly string[] = [DERIVED_GRAPH];
// listGraphs: ... WHERE t.lexical <> ALL($1) ... params [NON_EXPORTED_GRAPHS]
```

Acceptance: `run.test.ts` green (mock `recordActivity` via `vi.hoisted` like
`insights/store.test.ts`); `export/index.test.ts` gains the exclusion test;
`activityDerive.test.ts` gains the reasoning-row case.

**Task 10: `justify.ts`, proof trees (data only, no UI).**
Create `app/src/lib/reason/justify.ts` and `justify.test.ts`.

```ts
export interface ProofNode {
  fact: { s: string; p: string; o: PremiseTerm };
  axiomIri: string | null;      // null = asserted leaf
  children: ProofNode[];
}

/** Instantiates the rule body's BGP patterns with the fact's premises, then
 *  for each antecedent looks for a derived_fact row with the same conclusion
 *  identity: found means recurse, not found means asserted leaf. A fact
 *  derived at iteration n has premises from iterations below n, so the tree
 *  is finite and acyclic by construction; no cycle check. For a rule body
 *  the BGP parser cannot handle (UNION), return the fact with its premises
 *  as direct asserted leaves and set `partial: true`. */
export function proofTree(
  target: DerivedFactRow,
  facts: readonly DerivedFactRow[],
  rules: ReadonlyMap<string, Rule>,
): ProofNode & { partial?: boolean };
```

Pure function over rows already in memory; the Why? panel and the sentence
template table are Phase 4 and must not appear here.
Acceptance: `justify.test.ts` green: linear chain, branching premises,
asserted leaf, depth bound equals iteration count.

**Task 11: API routes.**
Create `app/src/app/api/v1/axioms/route.ts` (GET: `listAxioms` with `kind`
and `enabled` query params), `app/src/app/api/v1/derivations/runs/route.ts`
(GET: `listRuns`; POST: `startDerivationRun`, body `{ graph?: string }`),
`app/src/app/api/v1/derivations/runs/[id]/route.ts` (GET: `getRunWithFacts`,
404 on miss), each with a `route.test.ts`. Copy the shape of
`app/src/app/api/v1/drift/` (nearest run-plus-findings precedent) and the
handler conventions of `proposals/[id]/changes/route.ts` (`withChaos`,
`problem()`, `safeParse` to 422).

Modify `app/src/lib/auth/access.ts` `ROUTE_PERMISSIONS`:

```ts
{ method: "POST", path: /^\/api\/v1\/derivations\/runs$/, permission: "graph:stage" },
```

GETs need no row (`SAFE_METHODS`). Add zod response schemas in
`app/src/lib/schemas/` and bind them in `schemas/registry.ts`, then run
`pnpm openapi` and commit `public/openapi.json`.
Acceptance: route tests green; `access.test.ts` (walks the route tree) green;
`pnpm openapi:check` clean.

**Task 12: MCP tools.**
Modify `app/src/lib/mcp/tools.ts`, `app/src/lib/mcp/tools.test.ts`,
`app/prompts/mcp.tools.md` (descriptions verbatim in both places). Copy the
`neighborhood` registration shape exactly (raw zod shape for `inputSchema`,
`text()` and `refused()` helpers).

- `list_axioms` (ungated): `{ kind?, enabled? }` to `listAxioms` plus the
  rule body text read from the policy store.
- `constraints_for` (ungated): `{ iri }` returns `{ classes, checks,
  derivations }`. Classes: the node's `rdf:type` closure off the main store.
  Checks: the Phase 1 validation report filtered to `focusNode === iri`,
  one entry per targeting shape with `satisfied` boolean. Derivations:
  axiom IRIs with a `derived_fact` row whose subject is `iri` in the latest
  done run.
- `may_i` (ungated, read-only, the merge gate as data):

```ts
const delta = { adds: changes.filter(c => c.op === "add").map(toTriple),
                dels: changes.filter(c => c.op === "del").map(toTriple) };
const store = await loadDeltaView(x, delta, MAIN_GRAPH);
const report = await validateGraph(x, store, MAIN_GRAPH);
const blocking = blockingViolations(report);
const { rules } = await loadRules(x);
const fired = runFixpoint(store, MAIN_GRAPH, [...OWL_RL_RULES, ...rules]).fired;
return { allowed: blocking.length === 0, blocking, warnings, wouldDerive: fired.slice(0, 50) };
```

  Input `changes` validated with `z.array(StagedTripleSchema).min(1).max(200)`.
  Document it in `mcp.tools.md` as data, not a runtime firewall.
- `run_derivation` (gated): `requireRole(principal, "graph:stage")` at the
  top of the handler, exactly like `propose_mutations`; body `{ graph? }`,
  returns `{ runId, status }`.

Raise open question 2 (ungated read tools) in your report; the default is
to keep reads ungated, matching today's tools. Do not change gating without
a human ruling.
Acceptance: `tools.test.ts` green including the new cases below.

### Named tests

- `app/src/lib/reason/rules.test.ts`
  - `it("splits prologue, template and body with braces inside literals and iris")`
  - `it("refuses a rule it cannot split, naming the reason")`
  - `it("parses a template of iris, literals with datatype and lang, and vars")`
- `app/src/lib/reason/monotonic.test.ts`
  - `it.each(DENYLIST)("refuses %s in a rule body, naming the token")`
  - `it("allows UNION and FILTER: both monotone")`
  - `it("ignores banned tokens inside string literals")`
  - `it("refuses a template variable that never occurs in the body")`
  - `it("refuses GRAPH in a rule body: the runner owns graph choice")`
- `app/src/lib/reason/owlrl.test.ts`
  - `it("every fixed rule passes the monotonicity gate and the query limits")`
  - `it("lists the excluded rule families exactly")`
- `app/src/lib/reason/fixpoint.test.ts`
  - `it("reaches a fixpoint and stops when nothing new appears")`
  - `it("chains derivations to depth 3 under one graph iri")`
  - `it("returns capped with no partial result intent past maxDerived")`
  - `it("preserves datatype and language on derived literals")`
  - `it("derives the same facts when the injected graph is a branch iri")`
- `app/src/lib/reason/w3c-rl.test.ts`
  - `it.each(CASES)("entails the W3C conclusion for %s")`
  - `it("covers all 13 implemented rule ids exactly")`
- `app/src/lib/reason/eye.differential.test.ts`
  - `it("derives exactly the EYE closure over the differential fixture")`
  - `it("skips exactly the expected non-BGP rules")`
- `app/src/lib/reason/store.test.ts`
  - `it("serialises premises as StagedTerm-shaped JSON keyed by variable")`
  - `it("filters conclusions named by axiom_exception before insert")` (contract)
- `app/src/lib/reason/run.test.ts`
  - `it("records a reasoning activity row the runs page can derive")`
  - `it("marks the run degraded and names the rule that failed the gate")`
  - `it("persists a branch run as preview rows without touching the derived graph")`
- `app/src/lib/reason/justify.test.ts`
  - `it("builds a linear proof down to asserted leaves")`
  - `it("builds a branching proof with one child per antecedent")`
  - `it("marks the tree partial for a body it cannot re-instantiate")`
- `app/src/lib/export/index.test.ts`
  - `it("never exports a graph named in NON_EXPORTED_GRAPHS")`
- `app/src/ui/templates/activity/activityDerive.test.ts`
  - `it("derives an inference run from a reasoning ledger row")`
- `app/src/lib/mcp/tools.test.ts`
  - `it("refuses run_derivation for a reader token")`
  - `it("answers may_i with blocking violations and would-derive facts")`
  - `it("lists axioms with their rule bodies")`
  - `it("answers constraints_for with checks and derivations for a seeded entity")`

### Precedent pointers

- Module shape: `app/src/lib/insights/` (pure core, thin store, 22-line job).
- Run-plus-findings API: `app/src/app/api/v1/drift/`.
- Refusal-style unit tests: `app/src/lib/sparql/store.test.ts`.
- Rollback contract tests: `app/src/lib/db/quads.test.ts:74-105`.
- MCP tool registration: `neighborhood` in `app/src/lib/mcp/tools.ts:110-125`.

### Non-goals

- Do NOT build any UI. The runs page renders your ledger row; that is the
  whole UI budget of this phase.
- Do NOT stage proposals from derived facts, persist exclusions from the UI,
  or build the Why? panel or the sentence template table. Phase 4.
- Do NOT implement semi-naive evaluation, `sparqljs`, or any `eq-*` rule.
- Do NOT touch the merge gate, `validateGraph` call sites, or
  `blockingViolations` semantics.
- Do NOT write to `urn:weave:graph:main` from anywhere in `lib/reason/`.
- Do NOT change MCP read-tool gating without a human ruling.

### Done when

From `app/`: `pnpm gate` pasted verbatim, plus `pnpm test`, `pnpm crap`
(`app/src/` touched), `pnpm e2e` (routes touched), `pnpm openapi:check`.
State which you ran. Manual proof: with a seeded dev stack, POST
`/api/v1/derivations/runs`, then open `/activity/runs` and see the run.
Red-to-green evidence for every behavioural change per `CLAUDE.md`.

## 19.4 Phase 2b execution guide

**Goal.** Put operation-policy properties on `task` entities
(`weave:agentExecutable`, `weave:humanOnly` plus `weave:humanOnlyReason`,
`weave:escalatesTo`, `weave:escalationWindow`), ship the bulk-edit matrix as a
section of **Settings → Models & AI**, and add the `operation_policy` and
`glossary_lookup` MCP tools. An agent can then ask "may I run this unsupervised,
who do I escalate to, and in what window".

*Amended 2026-08-04 by the G2 review.* The matrix was going to be its own
Constitution page at `/agent-permissions`. It is not: it lives beside the
providers and tiers it constrains, in `SettingsModelsTemplate.tsx`. There is no
new route, no nav entry and no palette entry, which also removes this phase's
only overlap with Phase 3a.

**What a human-only row means, decided in the same review.** The agent still does
the work. It stages an ordinary proposal carrying an agent chip and rings the
bell, and a person approves it on Versions like any other proposal. There is no
separate approvals queue. This phase writes the properties an agent reads; Phase
4 owns the staging path itself. Say it in the section copy so the matrix does not
read as "the agent is blocked".

**Phase 2b does NOT depend on Phase 2** (ruled 2026-08-03). It needs only
Phase 1. The properties are ordinary graph data and both MCP tools are reads
over existing stores. Run it in a worktree parallel with Phase 2; do not
serialise them by habit.

### Read first

| File | Why |
|---|---|
| Part I sections 6.1, 10, 16.3 | The property names, tool contracts and the reason the matrix exists. |
| `app/scripts/graph-triples.mjs` L11-18, L137-146, L223-225 | Namespace constants and how property definitions and values are emitted at seed. |
| `app/src/lib/store/triples.ts` L15-24, L66-83, L143-164 | `W`, `MAIN_GRAPH`, `toStagedTriple`, and the values CTE that only reads bellbird-prefixed predicates. This is why you need a dedicated read function. |
| `app/src/lib/store/glossary.ts` | The CTE pivot style to copy for the policy read, plus `findTerm` for `glossary_lookup`. |
| `app/src/lib/schemas/proposals.ts` L5-30, L166 | `StagedTripleSchema`, `NewChangeSchema`: the only write path. |
| `app/src/app/(workspace)/useCanvasDrafts.ts` and its test | The draft-proposal hook the matrix save reuses. |
| `app/src/ui/templates/settings/SettingsModelsTemplate.tsx` `PricesCard` (L424) | The draft, dirty, save-once bulk-edit pattern to copy. |
| `app/src/lib/mcp/tools.ts`, `app/prompts/mcp.tools.md` | Tool registration and the verbatim-description rule. |
| `app/seed/data/graph.json` L124-133 and the four `"kind": "task"` nodes | Where seed values go. |

**Namespace decision, made here so nobody relitigates it mid-phase.** The
plan names the properties `weave:*` and the MCP contract is cross-workspace,
so they cannot be minted under the customer (`bellbird`) namespace the
existing per-kind property mechanism uses. The existing `node.values` read
pivot (`triples.ts:143-148`) only surfaces bellbird-prefixed predicates.
Therefore: define and read these five predicates by full `weave:` IRI through
a dedicated store function, and write them through ordinary staged triples.
Do not widen the shared values pivot; that touches every entity read for five
predicates one matrix needs.

### Ordered tasks (one commit each)

**Task 1: vocabulary and seed data.**
Modify `app/scripts/graph-triples.mjs`: add an `OPERATION_POLICY` block that
emits, once, the five property definitions:

```
<W + agentExecutable>   rdf:type owl:DatatypeProperty ;
                        rdfs:label "Agent executable" ;
                        rdfs:domain weave:Task ;
                        rdfs:range xsd:boolean .
<W + humanOnly>         ... xsd:boolean .
<W + humanOnlyReason>   ... xsd:string .
<W + escalatesTo>       rdf:type owl:ObjectProperty ;
                        rdfs:domain weave:Task .
<W + escalationWindow>  ... xsd:duration .
```

and, per task node carrying a new optional `operationPolicy` object in
`app/seed/data/graph.json`, the value triples (`escalatesTo` resolves an
entity id to its node IRI like every other edge; `escalationWindow` is an
`xsd:duration` literal such as `"PT4H"`). Add `operationPolicy` to at least
two of the four seeded task nodes, one agent-executable, one human-only with
a reason, an escalation target and a window. Regenerate whatever fixtures the
repo derives from the seed (check `package.json` scripts; the eval fixtures
`graph.ttl` and `kind-lines.txt` are generated, and the stale-seed-image trap
is real: rebuild the seed image before trusting green).
Acceptance: seed script runs clean; task 2's store test reads the values back.

**Task 2: the read function.**
Create `app/src/lib/store/operationPolicy.ts` and
`operationPolicy.test.ts`.

```ts
import { W } from "./triples"; // or lib/iri, match the existing import site

export const OP_PREDICATES = {
  agentExecutable: `${W}agentExecutable`,
  humanOnly: `${W}humanOnly`,
  humanOnlyReason: `${W}humanOnlyReason`,
  escalatesTo: `${W}escalatesTo`,
  escalationWindow: `${W}escalationWindow`,
} as const;

export interface OperationPolicyRow {
  iri: string;
  label: string;
  agentExecutable: boolean | null;
  humanOnly: boolean | null;
  reason: string | null;
  escalatesTo: string | null;        // node IRI
  escalatesToLabel: string | null;
  escalationWindow: string | null;   // xsd:duration lexical
}

/** Every main-graph node typed weave:Task, left-joined to the five
 *  predicates. Null means unset; the matrix renders unset, it never
 *  invents a default. */
export async function operationPolicies(x?: Executor): Promise<OperationPolicyRow[]>;

export async function operationPolicy(iri: string, x?: Executor): Promise<OperationPolicyRow | null>;
```

SQL shape, copied from the `glossary.ts` CTE style: one CTE selecting task
subjects (`quad` joined to `term` on predicate `rdf:type` and object
`weave:Task`, graph `urn:weave:graph:main`), then a grouped
`MAX(CASE WHEN p.lexical = ... THEN o.lexical END)` pivot over the five
predicate IRIs, plus `rdfs:label` for the task and the escalation target.
Acceptance: the contract test reads back the seeded values.

**Task 3: the API route.**
Create `app/src/app/api/v1/operation-policies/route.ts` (GET only) and
`route.test.ts`. Add `OperationPolicyRowSchema` and the response schema in
`app/src/lib/schemas/`, bind in `schemas/registry.ts`, run `pnpm openapi`.
No `ROUTE_PERMISSIONS` row: GET is a safe method. There is no write route:
the matrix writes through `POST /api/v1/proposals/{id}/changes`, which
already exists and is already gated `graph:stage`.
Acceptance: route test green; `pnpm openapi:check` clean.

**Task 4: the matrix section.**
Create `app/src/ui/templates/settings/AgentPermissionsCard.tsx` and
`agentPermissionsDerive.ts` plus `.test.ts`, and render the card from
`SettingsModelsTemplate.tsx` beneath the existing prices card. Extend the
existing `SettingsModelsTemplate.stories.tsx` rather than adding a second story
file. No new route and no new page directory.

The CRAP budget is load-bearing (Part I section 15): the template holds
layout and cell inputs only. Every diff, validation and grouping lives in
the pure derive file, and the draft state lives in one `useReducer`, not
scattered `useState`s:

```ts
// agentPermissionsDerive.ts (pure, no React)
export interface PolicyDraft {
  agentExecutable: boolean | null;
  humanOnly: boolean | null;
  reason: string;
  escalatesTo: string;        // node IRI or ""
  escalationWindow: string;   // "" or a duration the user typed
}

export function draftFromRow(row: OperationPolicyRow): PolicyDraft;

export function isDirty(row: OperationPolicyRow, draft: PolicyDraft): boolean;

/** null when clean. Otherwise one NewChange: tag "MOD", entity = task id,
 *  note "Agent permissions matrix", triples = del(old)+add(new) per changed
 *  field, built with the OP_PREDICATES IRIs. Booleans are xsd:boolean
 *  literals; escalatesTo is an iri term; the window is xsd:duration. */
export function diffToChange(row: OperationPolicyRow, draft: PolicyDraft): NewChange | null;

/** Reducer for the whole matrix: { drafts: Record<iri, PolicyDraft> },
 *  actions { type: "edit"; iri; field; value } | { type: "reset" }. */
export function matrixReducer(state: MatrixState, action: MatrixAction): MatrixState;
```

Container: `useQuery` on `/api/v1/operation-policies`, `useGates()` for the
`graph:stage` capability, and `useCanvasDrafts` (read its test first) to
resolve the draft proposal; save posts one `diffToChange` result per dirty
row through the existing changes endpoint, then invalidates. Copy the
draft, dirty, single-save, `PermissionNote` gating shape from `PricesCard`,
which sits directly above it in the same template.

Selection plus a bulk bar is the point, not a per-row form: a checkbox column,
and one bar reading "Set selected: agent-executable / human-only". A per-task
form is how a matrix like this never gets filled in.

No nav or palette entry, and none is needed: the settings sidebar already routes
to Models & AI. Do not touch `workspaceNav.tsx` or `paletteItems.ts`.
Acceptance: derive tests green; stories render all matrix states (empty,
seeded, dirty, gated).

**Task 5: the two MCP tools.**
Modify `app/src/lib/mcp/tools.ts`, `tools.test.ts`, `prompts/mcp.tools.md`.
Both ungated reads, `neighborhood`-shaped:

```ts
// operation_policy: { iri: z.string().min(1) }
//   operationPolicy(iri) ?? refused(`No task at '${iri}'.`)
//   returns { agentExecutable, humanOnly, reason, escalatesTo, escalationWindow }

// glossary_lookup: { term: z.string().min(1) }
//   findTerm(term) mapped to
//   { prefLabel, definition, altLabels, broader, narrower, describes: [iri] }
//   refused when the term is unknown. About 20 lines over the existing
//   SKOS store; do not add a new query path.
```

Descriptions mirrored verbatim into `mcp.tools.md`, one bullet each, matching
the existing format.
Acceptance: the four tool tests below green.

### Named tests

- `app/src/lib/store/operationPolicy.test.ts`
  - `it("returns every seeded task with policy values or nulls")` (contract)
  - `it("returns null for an iri that is not a task")`
- `app/src/app/api/v1/operation-policies/route.test.ts`
  - `it("lists operation policies for the seeded tasks")`
- `app/src/ui/templates/agent-permissions/agentPermissionsDerive.test.ts`
  - `it("diffs one edited cell into a del and an add triple")`
  - `it("returns null for an untouched row")`
  - `it("keeps an unset cell out of the staged triples")`
  - `it("stages escalatesTo as an iri term, not a literal")`
- `app/src/lib/mcp/tools.test.ts`
  - `it("answers operation_policy for a seeded task")`
  - `it("refuses operation_policy for an unknown iri")`
  - `it("answers glossary_lookup with skos relations and described entities")`
  - `it("refuses glossary_lookup for an unknown term")`

### Precedent pointers

- Bulk-edit draft state: `PricesCard` in
  `app/src/ui/templates/settings/SettingsModelsTemplate.tsx`.
- CTE pivot read: `app/src/lib/store/glossary.ts` (`tent` CTE).
- Draft-proposal staging: `app/src/app/(workspace)/useCanvasDrafts.ts`.
- Tool shape: `neighborhood` in `app/src/lib/mcp/tools.ts`.

### Non-goals

- Do NOT touch `workspaceNav.tsx` or `paletteItems.ts`. Phase 3a owns both, and
  after the G2 review this phase has no reason to: the matrix is a settings
  section, not a page.
- Do NOT create `/agent-permissions` or any new route for the matrix.
- Do NOT touch `prototype.html`. Phase 3a owns the prototype sync, including
  flipping this surface's `mock-ahead` comment to `impl-sync`.
- Do NOT widen the shared `node.values` pivot in `store/triples.ts`.
- Do NOT import anything from `lib/reason/`. This phase has no reasoner
  dependency; keeping it that way is what lets it run parallel with Phase 2.
- Do NOT add a write API route or any new write path: the proposal grammar
  is the write path.
- Do NOT build escalation execution, notifications or timers. The properties
  are data an agent reads; acting on them is someone else's runtime.
- Do NOT compile anything to Cedar. Phase 6b.

### Done when

From `app/`: `pnpm gate` pasted verbatim, plus `pnpm test`, `pnpm crap`,
`pnpm e2e` (a route and UI were touched), `pnpm openapi:check`. State which
you ran, and run each whole: a CRAP number produced by excluding a file is not a
CRAP number. Manual proof: an MCP call to `operation_policy` for the seeded
human-only task returns the reason, the escalation target and the window.

## 19.5 Phase 3a execution guide

*Rewritten 2026-08-04. The G2 review replaced the information architecture this
guide was written against, so every route and nav change below is new. The old
version landed `/axioms` and `/agent-permissions` and relabelled `/governance`
to "Policy sources". None of that survives.*

**Goal.** Land the navigation and the page shells alone, before any tab content.
`/rules` with a five-tab shell, the nav restructured, `/governance` deleted with
its two halves rehoused, the redirects that keep old links working, and
`prototype.html`'s `mock-ahead` comments for these surfaces flipped to
`impl-sync`. Landing alone keeps the conflict-prone shared files out of the
Phase 3b worktrees.

**Blocked on Phase 1**, which is done: the Checks data is axiom-keyed already.
Phase 2b ships the Agent permissions matrix into Settings and touches neither
`workspaceNav.tsx` nor `paletteItems.ts`, so the two can run in either order.

### The target information architecture

The UI word is **Rules**. The code word stays `axiom`: the table, `axiom.propose`,
`AxiomsTemplate`. One screen holds every rule, in the order a rule comes into
being.

```
MODEL                          TOOLS
  Explore                        Import          <- gains a Documents tab
  Types                          Interviews
  Entities                       Insights
  Rules        /rules
    Statements   <- from /governance
    Checks       <- from /governance?tab=rules
    Derivations
    Vocabulary
    Questions
  Ask
  Glossary     <- moves up from the old Governance group
```

`/governance` is deleted, not relabelled. Its documents view becomes the
Documents tab on Import, so a document enters the system in exactly one place.
Its statements view becomes the first tab of Rules, so a governing sentence sits
beside the check it compiled into. The Agent permissions matrix is not on this
sidebar at all: Phase 2b puts it in Settings → Models & AI.

### Read first

| File | Why |
|---|---|
| Part I sections 13, 15, and the G2 log entry in `axioms-progress.md` | The fan-out plan, the CRAP mandate, and the six rulings this guide implements. |
| `prototype.html` | The built answer. `SIDEBARS.constitution`, `#sub-axioms` with its five tabs, `#sub-ce-ingest`'s `impTab`, and `cpContextLabel`. Read it before writing any TSX: the IA questions are settled there. |
| `app/src/ui/templates/workspace-shell/workspaceNav.tsx` | `CONSTITUTION_SIDEBAR`, the Model group, the Governance group that goes away, and `ITEM_ROUTES`. Two maps per page. |
| `app/src/ui/organisms/command-palette/paletteItems.ts` | `PAGE_LABELS`, keyed by the same item ids. |
| `app/src/app/(workspace)/governance/page.tsx` | The container that becomes a redirect, and the container pattern `/rules` copies. |
| `app/src/ui/templates/governance/GovernanceTemplate.tsx` | `GovTab`, `TABS`, and how `GovernanceTabPanels` keeps branches out of the template. The header comment names the CRAP ceiling; respect it. |
| `app/src/ui/templates/governance/RulesPanel.tsx`, `StatementsPanel.tsx`, `DocumentsPanel.tsx`, `RuleDrawer.tsx`, `useGovernanceDrawers.ts` | The files that move, and where. |
| `app/src/app/page.tsx` | The one `redirect()` precedent. |
| `app/e2e/personas.ts`, `app/e2e/specs/accessibility.spec.ts`, `app/e2e/visual/surfaces.spec.ts` | Where routes register for e2e, and the three-line visual spec shape. |

### Ordered tasks (one commit each)

**Task 1: the `/rules` shell.**
Create `app/src/app/(workspace)/rules/page.tsx` and
`app/src/ui/templates/axioms/`: `AxiomsTemplate.tsx`, `AxiomsTabPanels.tsx`,
`axiomsDerive.ts` plus `.test.ts`, `useAxiomsDrawers.ts`,
`AxiomsTemplate.stories.tsx`. Directory named for the code word, route named for
the UI word; say so in the template header so the next reader is not confused.

```ts
// axiomsDerive.ts (pure)
export type AxTab = "statements" | "checks" | "derivations" | "vocabulary" | "questions";
export const AXIOM_TABS: readonly { id: AxTab; label: string }[] = [
  { id: "statements", label: "Statements" },
  { id: "checks", label: "Checks" },
  { id: "derivations", label: "Derivations" },
  { id: "vocabulary", label: "Vocabulary" },
  { id: "questions", label: "Questions" },
];
export function tabFromParam(raw: string | null): AxTab;  // unknown falls back to "statements"
```

Every panel except Statements and Checks is an empty placeholder naming its
phase. Phase 3b fills them.

**Task 2: move the two panels, delete `/governance`.**
One commit, because THE LAW says the deletion ships with what supersedes it.
`StatementsPanel.tsx` moves to `ui/templates/axioms/`, unchanged in behaviour.
`RulesPanel.tsx` moves and becomes the Checks panel. `DocumentsPanel.tsx` moves
to `ui/templates/ingest/` and renders as a tab on the Import page. Then delete
`app/src/app/(workspace)/governance/page.tsx`'s template body,
`GovernanceTemplate.tsx`, `GovernanceTabPanels.tsx` and their stories and tests,
leaving `page.tsx` as a redirect only.

**Task 3: the redirects.**
`/governance?tab=rules` and `/governance?tab=statements` to the matching `/rules`
tab. `/governance?tab=docs` and bare `/governance` to Import's Documents tab.
`/axioms` to `/rules`, since Phase 0's prototype comments and the plan both used
that name and links may exist. Keep the `rule=` deep-link parameter working:
`?tab=rules&rule=<iri>` becomes `?tab=checks&axiom=<iri>`.

**Task 4: nav and palette.**
`workspaceNav.tsx`: the Model group becomes Explore, Types, Entities, Rules, Ask,
Glossary. The Governance group is deleted. Import keeps its Tools slot. Update
`ITEM_ROUTES` and `PAGE_LABELS` together, and add palette entries for each Rules
tab, matching the prototype's five.

**Task 5: Import grows a Documents tab.**
The Import page gets the same two-tab treatment the prototype shows: Staged
changes and Documents. Documents renders the moved panel plus its upload button.

**Task 6: prototype sync.**
Flip every `mock-ahead` comment covering a surface this phase built to
`impl-sync 2026-08-04`, naming the component and file. Leave the comments on
Derivations, Vocabulary, Questions, the Why panel and the derived rendering as
`mock-ahead`: those are Phases 3b and 4. Do not restructure the prototype; it is
already correct, and this task only records what has caught up with it.

### Named tests

- `app/src/ui/templates/axioms/axiomsDerive.test.ts`: `it("falls back to the statements tab for an unknown parameter")`, `it("keeps the five tabs in pipeline order")`.
- `app/src/app/(workspace)/governance/page.test.ts` or the route's own test: `it("redirects the rules tab to /rules?tab=checks")`, `it("redirects a bare /governance to Import's documents tab")`, `it("carries a rule deep link through as axiom")`.
- `app/e2e/specs/workspace.spec.ts`: the persona reaches Rules from the sidebar and sees five tabs.
- `app/e2e/specs/accessibility.spec.ts`: `/rules` registers as a surface with zero moderate-plus violations.

### Precedent pointers

- Redirect: `app/src/app/page.tsx`.
- Tab shell with panels split out to keep the template's CRAP down: `GovernanceTemplate.tsx` plus `GovernanceTabPanels.tsx`, which is exactly the shape being copied.
- Surface registration for e2e and visual: `app/e2e/visual/surfaces.spec.ts`.

### Non-goals

- No tab content beyond the two panels that move. Phase 3b owns the other three.
- No Why panel, no derived rendering. Phase 4.
- No Agent permissions anything. Phase 2b, in Settings.
- No new API routes and no store changes. This phase is navigation and shells.
- No visual baseline updates unless a moved panel genuinely changes a captured surface; if one does, say so in the report rather than regenerating quietly.

### Done when

`pnpm gate` pasted verbatim, plus `pnpm test`, `pnpm crap` and `pnpm e2e`, each
run whole. Say which you ran. A person can reach every Rules tab from the
sidebar, the palette and a bookmarked `/governance` link, and no route in the
product still says "governance" in its UI copy.

## 19.6 Phase 3b execution guide

**Goal.** Fill the Rules tab panels that Phase 3a left as placeholders:
Derivations, Vocabulary and Questions. Checks and Statements already work,
because 3a moved them across whole.

*Amended 2026-08-04 by the G2 review.* The screen is called Rules, it has five
tabs, and Statements is the first of them. The code word stays `axiom`, so the
directory is still `ui/templates/axioms/`. Three panels fan out, not four:
Checks needs only the reshaping in task 1.

**Blocked by Phase 3a.** Derivations also needs Phase 2's API routes.
Fan-out per section 11: every worktree uses `isolation: worktree`, agents do
not commit, and the integrator re-runs the gate after every merge. Merge
order after Checks: Derivations first (largest), then Vocabulary, then
Questions.

**The CRAP budget is a task here, not a note.** `GovernanceTemplate.tsx` sat
near the ceiling of 30 with three tabs; Rules has five. The discipline that
keeps it green: `AxiomsTemplate.tsx` and `AxiomsTabPanels.tsx` stay layout
only; every count, filter, grouping and row derivation lives in a pure
derive file; drawer state stays in the `useAxiomsDrawers` reducer 3a
pre-allocated. Each panel gets its OWN derive file (`checksDerive.ts` and
siblings) rather than one shared `axiomsDerive.ts`, because a shared file
would make the three worktrees collide; `axiomsDerive.ts` keeps only the
cross-tab pieces 3a put there. Each panel ships a story; stories are how
templates earn coverage in this repo.

### Read first

| File | Why |
|---|---|
| Part I sections 3 (decision 3), 8.4, 14, 15, 16.2 | Review-by-rule cards, applicability badges, the mock's intent, CRAP, competency questions. |
| `app/src/ui/templates/axioms/` as 3a left it | The shell you are filling; the placeholder blocks you replace. |
| `app/src/ui/templates/axioms/RulesPanel.tsx`, `RuleDrawer.tsx` | The moved files Checks reshapes. |
| `app/src/lib/shacl/` post-swap | The report shape: `applicable`, `targets`, IRI-keyed `sourceShape`. |
| `app/src/app/api/v1/derivations/` and `app/src/lib/reason/store.ts` | The run and fact data Derivations renders. |
| `app/src/lib/store/readability.ts` | `renderClaimSentence` for fact sentences. |
| `app/src/lib/sparql/branch.ts` `loadGraph`, `app/src/lib/sparql/store.ts` `query` | What Vocabulary and Questions read with. |
| `app/migrations/0023_axioms.sql` | The `competency_question` columns. |
| `app/src/lib/store/glossary.ts` | Store shape for the two new store files. |
| `app/src/ui/templates/activity/activityDerive.test.ts` | Derive tests over seed-fixture data, the pattern to copy. |

### What the G2 review added to this phase

Two panels gained behaviour the original guide did not plan for. Both are built
in `prototype.html`; read it before designing anything.

**Vocabulary and Questions are editable, and every edit is checked for
enforceability as it is typed.** Add, edit and delete, each landing on a
proposal like any other fact. The verdict line recomputes on every keystroke,
the same wiring as the monotonicity gate: a vocabulary sentence must name terms
the model actually has, and a question's terms must exist for it to run. Per
section 8.6, resolution runs against type IRIs, property IRIs **and** entity
IRIs, in that order, because `owl:sameAs` and a class assertion both name an
individual. The verdict says which of the three it failed to find, because a
missing property and a missing entity send the reader to different screens.

**What cannot be enforced saves anyway, flagged inert.** It never runs, and the
badge clears itself the day the missing term appears. Blocking the save was
considered and rejected: a question you cannot answer yet is worth writing down.

**A failing question names its gap and links to the fix.** There is no answer
box. You do not answer a competency question by typing at it; you close the gap
and it goes green by itself. The row carries the one-line gap, a button to the
screen that closes it, and a Run button.

### Ordered tasks

**Task 1 (serial, lands before the fan-out): Checks.**
One commit. Rename `RulesPanel.tsx` to `ChecksPanel.tsx` and `RuleDrawer.tsx`
to `CheckDrawer.tsx` inside `app/src/ui/templates/axioms/`; create
`checksDerive.ts` plus `.test.ts`; update `AxiomsTabPanels.tsx` (Checks block
only) and the story.

```ts
// checksDerive.ts (pure)
export interface CheckRow {
  axiomIri: string;
  label: string;
  severity: "violation" | "warning";
  targets: number;      // the denominator from ShapeReport.targets
  failures: number;
  applicable: boolean | null;
  badge: string | null; // from applicabilityBadge
  document: string | null; // source policy document, for grouping
}

export function deriveCheckRows(report: ValidationReportLike, axioms: readonly AxiomSummary[]): CheckRow[];

/** Exact strings from Part I section 8.4:
 *  no targets            -> "no targets yet"
 *  applicable === false  -> "checks nothing: the shape and the model do not share a vocabulary"
 *  applicable === null   -> "applicability unknown"
 *  applicable === true   -> null                                            */
export function applicabilityBadge(applicable: boolean | null, targets: number): string | null;
```

Behaviour changes from the moved panel: rows key on axiom IRI, the
`?axiom=` deep link opens the check drawer via `openCheck`, each row shows
its applicability badge and its `failures/targets` fraction, and rows group
by source document. Drawer state moves onto `useAxiomsDrawers.check`; delete
any leftover local drawer state the move carried across.
Acceptance: `checksDerive.test.ts` green; the `?axiom=` deep link opens the
drawer in the story; repo-wide grep finds no `RulesPanel` reference.

**Task 2 (worktree A): Derivations.**
Files: `app/src/ui/templates/axioms/DerivationsPanel.tsx`,
`derivationsDerive.ts` plus `.test.ts`, the Derivations block of
`AxiomsTabPanels.tsx`, a story, and (only this worktree) the run-detail
route, which gains a rendered `sentence` per fact via `renderClaimSentence`.

```ts
// derivationsDerive.ts (pure)
export interface DerivedFactView {
  seq: number; s: string; p: string; o: PremiseTerm;
  sentence: string; iteration: number; status: "pending" | "excluded" | "applied";
}

export interface DerivationCard {
  axiomIri: string;
  label: string;
  factCount: number;
  entityCount: number;   // distinct subjects
  facts: readonly DerivedFactView[];
}

/** One card per axiom over the latest done run: decision 3, review by rule.
 *  The card headline is "fires on N facts across M entities". */
export function deriveCards(run: DerivationRunDetail): DerivationCard[];

/** Local exclude ticks are UI state this phase; persistence is Phase 4. */
export function pendingAfterTicks(card: DerivationCard, ticked: ReadonlySet<number>): DerivedFactView[];
```

The panel: cards, expand to the fact list with per-fact tick boxes, an
"Edit rule and re-preview" link into the check drawer, and an Apply button
rendered DISABLED with a note that apply lands with the review loop. A run
picker over `GET /api/v1/derivations/runs` with the latest selected.
Acceptance: `derivationsDerive.test.ts` green; story shows a card expanded
with ticks filtering the pending list.

**Task 3 (worktree B): Vocabulary.**
Files: `app/src/ui/templates/axioms/VocabularyPanel.tsx`,
`vocabularyDerive.ts` plus `.test.ts`, the Vocabulary block of
`AxiomsTabPanels.tsx`, a story, plus (only this worktree)
`vocabularyAxioms` in `app/src/lib/store/ontology.ts` with its contract
test, and `GET /api/v1/axioms/vocabulary` with `route.test.ts`, registry
entry and `pnpm openapi`.

```ts
// store/ontology.ts addition
export type VocabAxiomType =
  | "inverseOf" | "disjointWith" | "functionalProperty"
  | "subClassOf" | "equivalentClass";

export interface VocabularyAxiom {
  type: VocabAxiomType;
  sIri: string; sLabel: string;
  oIri: string | null; oLabel: string | null;
  catches: number;
}

/** loadGraph(x, MAIN_GRAPH), then one SELECT per axiom type. `catches`:
 *  inverseOf and functionalProperty count triples using the property;
 *  subClassOf and equivalentClass count instances of the subject class;
 *  disjointWith counts instances of both classes. */
export async function vocabularyAxioms(x?: Executor): Promise<VocabularyAxiom[]>;
```

```ts
// vocabularyDerive.ts (pure)
export const VOCAB_SENTENCES: Record<VocabAxiomType, string> = {
  disjointWith: "Nothing is both a {A} and a {B}",
  inverseOf: "{A} is the inverse of {B}",
  functionalProperty: "{A} has at most one value",
  subClassOf: "Every {A} is a {B}",
  equivalentClass: "{A} and {B} name the same class",
};
export function vocabSentence(a: VocabularyAxiom): string;
export function groupVocab(axioms: readonly VocabularyAxiom[]): { type: VocabAxiomType; label: string; items: VocabularyAxiom[] }[];
```

The panel renders groups of sentences with their catch counts. No editing:
vocabulary axioms are ordinary main-graph triples edited through the
ordinary proposal grammar elsewhere; this tab is a reading surface.
Acceptance: derive and store tests green; the seeded `owl:inverseOf` renders
as a sentence with a nonzero count.

**Task 4 (worktree C): Questions.**
Files: `app/src/ui/templates/axioms/QuestionsPanel.tsx`,
`questionsDerive.ts` plus `.test.ts`, the Questions block of
`AxiomsTabPanels.tsx`, a story, plus (only this worktree)
`app/src/lib/store/competency.ts` with tests, `app/seed/data/competency.json`
with five to eight seeded questions wired into `seed.mjs`, routes
`GET /api/v1/competency-questions` and `POST /api/v1/competency-questions/run`
with tests, registry entries, one `ROUTE_PERMISSIONS` row, and the
`competency_check` MCP tool.

```ts
// lib/store/competency.ts
export interface CompetencyQuestionRow {
  id: string; question: string; sparql: string;
  expectKind: "ask" | "rows_min"; expectValue: string;
  enabled: boolean; source: string | null;
}

export interface CqResult {
  id: string; question: string; passed: boolean;
  expected: string; got: string;
}

/** ASK or SELECT only (queryForm + isReadOnlyQuery), within QUERY_LIMITS.
 *  Throws naming the refused form. The sibling of assertMonotonic. */
export function assertCompetencyQuery(sparql: string): void;

export async function listQuestions(x?: Executor): Promise<CompetencyQuestionRow[]>;

/** loadGraph(x, MAIN_GRAPH) once, then query() per enabled question.
 *  ask: boolean must equal (expectValue === "true").
 *  rows_min: SELECT row count >= parseInt(expectValue).
 *  ponytail: results are computed on demand and not persisted; a results
 *  table arrives when publish-time scoring does. */
export async function runQuestions(x?: Executor): Promise<{ passed: number; total: number; results: CqResult[] }>;
```

```ts
// questionsDerive.ts (pure)
export function answeredScore(results: readonly CqResult[]): { passed: number; total: number };
export function failuresFirst(results: readonly CqResult[]): CqResult[];
```

`ROUTE_PERMISSIONS` row:

```ts
{ method: "POST", path: /^\/api\/v1\/competency-questions\/run$/, permission: "graph:read" },
```

MCP tool `competency_check` (ungated): `{ id? }`, runs all or one, returns
`{ passed, total, failures: [{ question, expected, got }] }`, description
mirrored into `mcp.tools.md`.

The panel: the big "answers N of M" score first (this is where the product
answers "is my model finished?", so give it the strongest visual weight on
the page), then the list, failures first, each failure showing expected
versus got.
Acceptance: store, derive, route and tool tests green; the seeded questions
produce a real score in the story fixture.

**Task 5 (integrator, after all merges): CRAP audit.**
Run `pnpm crap` after each merge and once at the end. If any function in
`ui/templates/axioms/` exceeds the ceiling, extract logic into the panel's
derive file or the reducer. Do not add story coverage as the fix: the
governance header explains why a test-only fix leaves the complexity in
place. Never touch `app/gate-thresholds.json`.
Acceptance: `pnpm crap` output pasted, no offender in `ui/templates/axioms/`.

### Named tests

- `app/src/ui/templates/axioms/checksDerive.test.ts`
  - `it("groups checks by source document with failure and target counts")`
  - `it("maps applicability to its exact badge text")`
  - `it("keys rows by axiom iri for the deep link")`
- `app/src/ui/templates/axioms/derivationsDerive.test.ts`
  - `it("groups pending facts into one card per axiom with entity counts")`
  - `it("filters ticked facts out of the pending batch")`
  - `it("headlines a card as fires on N facts across M entities")`
- `app/src/ui/templates/axioms/vocabularyDerive.test.ts`
  - `it("renders each owl axiom type as a sentence")`
  - `it("groups axioms by type with counts")`
- `app/src/lib/store/ontology.test.ts`
  - `it("counts what each vocabulary axiom catches on the seeded graph")` (contract)
- `app/src/lib/store/competency.test.ts`
  - `it("refuses a CONSTRUCT competency question by form")`
  - `it("marks an ask question failed when the boolean differs")`
  - `it("passes a rows_min question at the threshold")` (contract)
- `app/src/ui/templates/axioms/questionsDerive.test.ts`
  - `it("computes the answered score and orders failures first")`
- `app/src/app/api/v1/competency-questions/route.test.ts`
  - `it("lists seeded questions and runs them on demand")`
- `app/src/lib/mcp/tools.test.ts`
  - `it("reports competency failures with expected and got")`

### Precedent pointers

- Panel switching without template branches: `GovernanceTabPanels.tsx`.
- Derive tests over seed fixtures:
  `app/src/ui/templates/activity/activityDerive.test.ts`.
- Store shape and refusal tests: `app/src/lib/store/glossary.ts` and
  `app/src/lib/sparql/store.test.ts`.
- Run-list plus detail rendering: `ActivityRunsTemplate` and `deriveRuns`.

### Non-goals

- Do NOT persist exclusions, stage apply proposals, build the Why? panel or
  the sentence template lookup table. Phase 4. The Apply button exists and
  is disabled.
- Do NOT render derived facts dashed on Explore. Phase 4.
- Do NOT build a vocabulary authoring UI or a new rule editor; the check
  drawer's existing edit path is the editor this phase ships.
- Do NOT AI-draft axioms or competency questions. Phase 5.
- Do NOT edit `axiomsDerive.ts`, `useAxiomsDrawers.ts`, `AxiomsTemplate.tsx`
  or another worktree's files from inside a worktree. Placeholder block
  swaps in `AxiomsTabPanels.tsx` are the only shared-file edits, one
  line-disjoint block each.

### Done when

Per worktree: `pnpm gate` pasted verbatim plus the named tests for that tab,
and a stated diff. Integrator, after each merge and at the end: `pnpm gate`,
`pnpm test`, `pnpm crap`, `pnpm e2e`, and `pnpm openapi:check` (Vocabulary
and Questions added routes). Manual proof: all four tabs render seeded data,
and the Questions tab shows a real "answers N of M" score.

## 19.7 Phase 4 execution guide

**Goal.** Close the review loop: a steward previews a derivation batch,
drills into every derived fact as a plain-English sentence, excludes the
wrong ones (persisted as `axiom_exception`, never re-proposed), jumps to the
axiom editor and re-previews, then applies the surviving batch as ONE
proposal that reaches main through the ordinary merge gate. It ends when a
derived fact can be applied, merged, seen asserted in main, and seen gone
from `urn:weave:graph:derived`, with a Why? panel that proves any derived
fact from its asserted leaves and an `impact_of` MCP tool.

**Blocked by Phases 2 and 3b.** `lib/reason/` exists (fixpoint, store,
`justify.ts` proof trees, run job), the Derivations panel exists with local
tick boxes and a disabled Apply button. This phase makes the ticks persist,
the Apply button real, and the proof tree visible.

### Read first

| File | Why |
|---|---|
| Part I sections 3 (decision 3), 6.2, 7.4, 7.5, 10, 15 | Review-by-rule, the `axiom_exception` and `derived_fact` columns, justification, branch views, `impact_of`, the Phase 4 test row. |
| `_part2-b.md` 19.3 Tasks 8 and 10 | The pinned `premises` format and `proofTree`. You consume both; you re-pin, you do not redesign. |
| `app/src/lib/schemas/proposals.ts` | `ChangeTagSchema` (L5, frozen), `StagedTermSchema`, `NewChangeSchema`. Warning 1 lives here. |
| `app/src/lib/store/proposals.ts` | `createProposal`, `addProposalChange` (row + branch quads + PROV activity in one transaction). Apply reuses these, it builds nothing new. |
| `app/src/lib/store/merge.ts` | `replay` (L342) is where the post-merge cleanup step goes. Read the four rules in the header first. |
| `app/src/lib/store/readability.ts` | `renderClaimSentence` and its fallback. Task 1 extends this file. |
| `app/src/lib/store/provenance.ts` L215-287 | `recordActivity` and how `used`/`generated` become PROV triples. |
| `app/src/lib/sparql/branch.ts` | `tripleKey` (L63) and the header rule: `urn:weave:graph:derived` is invisible to branch reads. Stays true. |
| `app/src/lib/reason/store.ts`, `justify.ts` (Phase 2 output) | `getRunWithFacts`, `listExceptions`, `loadRules`, `proofTree`, `PremiseTerm`. |
| `app/src/ui/templates/insights/InsightsTemplate.tsx` | The card-plus-drawer precedent: pure template, `Drawer` from `@ui/organisms/feedback/Drawer`, container owns the calls. |
| `app/src/ui/templates/axioms/DerivationsPanel.tsx`, `derivationsDerive.ts`, `useAxiomsDrawers.ts` (Phase 3b output) | The panel you wire up; drawer state goes in the reducer, not the component. |
| `app/src/lib/mcp/tools.ts` (`neighborhood`, L111) and `app/src/lib/mcp/store.ts` (`neighborhood`, L80) | Registration shape and the hop walk `impact_of` reuses. |
| `app/src/lib/auth/access.ts` `ROUTE_PERMISSIONS` | Where the two new POST rows go. |

### Warnings: the four ways a weaker agent gets this wrong

**1. There is no `INFER` change tag and you must not add one.**
`ChangeTagSchema` in `app/src/lib/schemas/proposals.ts` is a frozen contract
enum: `ADD | MOD | DEL | PAGE`. It is mirrored in `public/openapi.json` and
in every client that reads a proposal. Applying a batch stages ordinary
`ADD` changes whose `note` names the axiom, on a proposal whose provenance
records `prov:wasGeneratedBy` the rule (the apply activity `generated` the
proposal and `used` the axiom IRIs; `provTriples` projects that chain into
`urn:weave:graph:prov`). Merge needs NO new tag semantics, no schema change
and no openapi churn. What it needs is one post-merge cleanup step that
removes the applied facts from `urn:weave:graph:derived`, so that graph
never holds a fact main already asserts. If you find yourself editing
`ChangeTagSchema`, stop: you are rebuilding a mechanism the proposal flow
already has.

**2. The `premises` JSONB format is pinned. Treat it as frozen from this
phase on.** It is the SPARQL binding row that fired the rule, and it is the
ONLY thing proof trees are rebuilt from: `proofTree` instantiates the rule
body with it. The format, pinned in 19.3 Task 8 and restated here because
this phase is its first consumer: a JSON object mapping each SELECT variable
name (no `?`) to a `StagedTerm`-shaped object, plus a `bnode` arm the wire
schema lacks. Exactly this:

```json
{
  "c1": { "type": "iri", "value": "https://bellbird.dev/ontology/EspressoTask" },
  "c2": { "type": "iri", "value": "https://bellbird.dev/ontology/Task" },
  "n":  { "type": "literal", "value": "2", "datatype": "http://www.w3.org/2001/XMLSchema#integer" }
}
```

`datatype` and `lang` are present only when the term carries them. The day
someone "tidies" this shape (flattens terms to strings, renames `type`,
drops the datatype), every existing `derived_fact` row stops re-instantiating
and every proof tree in the product silently turns into asserted leaves.
Any change to this format is a migration over `derived_fact.premises`, not
an edit. Add the tripwire test in Task 5 so the break is loud.

**3. The proof tree needs NO cycle check.** A fact derived at iteration N
has premises only from iterations below N: the loop adds conclusions to the
store after the iteration that fired them, so nothing can cite itself or a
later fact. The tree is finite and acyclic BY CONSTRUCTION. That is the
payoff of storing `iteration` on `derived_fact`. Do not add a defensive
visited-set "just in case": it would mask a real bug (a premises row citing
a fact from its own iteration means the runner is broken, and you want the
stack to say so), and it tells the next reader the invariant does not hold.
`justify.ts` already says this in its doc comment; keep it true in the UI
path too.

**4. Exclusions are keyed by the CONCLUSION, not by the run.** A steward
rejects "Espresso machine is a Gateway", not "seq 17 of run 42". Keyed by
run, the very next derivation run re-proposes the fact the steward just
rejected, and decision 3's whole point (43 facts, one decision, never
re-litigated) dies. `axiom_exception`'s primary key is
`(axiom_iri, s, p, o, o_kind, o_datatype, o_lang)`: the full conclusion
term identity, because two literals can share a lexical form and differ in
datatype (`"2"` as `xsd:integer` and `"2"` as `xsd:string` are different
facts, and excluding one must not exclude the other). `o_datatype` and
`o_lang` are `NOT NULL DEFAULT ''` (PK columns cannot be null; the empty
string is the sentinel, matching `tripleKey`'s spirit in `sparql/branch.ts`).
`run.ts` already filters fired facts against `listExceptions()` before
insert (19.3 Task 9); this phase writes the rows that filter reads.

### Ordered tasks (one commit each)

**Task 1: the predicate sentence table in `readability.ts`.**
Everything downstream (drill-in, Why? panel, change notes) renders through
sentences, so this lands first. Modify `app/src/lib/store/readability.ts`
and create `app/src/lib/store/readability.test.ts` if absent.

```ts
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const OWL = "http://www.w3.org/2002/07/owl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";

/** Deterministic sentences for the vocabulary predicates the reasoner
 *  derives with. Consulted after the connector's own weave:sentenceTemplate
 *  and before the arrow fallback. No LLM paraphrase ever sits between the
 *  fact and the person confirming it: the P5 rule, unchanged. */
export const PREDICATE_SENTENCES: Readonly<Record<string, string>> = {
  [`${RDFS}subClassOf`]: "Every {A} is a {B}",
  [`${RDF}type`]: "{A} is a {B}",
  [`${RDFS}subPropertyOf`]: "Whenever {A} links two things, {B} links them too",
  [`${RDFS}domain`]: "Anything that has {A} is a {B}",
  [`${RDFS}range`]: "Anything reached by {A} is a {B}",
  [`${OWL}equivalentClass`]: "{A} and {B} name the same class",
  [`${OWL}equivalentProperty`]: "{A} and {B} name the same property",
  [`${OWL}disjointWith`]: "Nothing is both a {A} and a {B}",
  [`${OWL}propertyDisjointWith`]: "No two things are linked by both {A} and {B}",
  [`${OWL}inverseOf`]: "{A} is the inverse of {B}",
  [`${OWL}sameAs`]: "{A} and {B} are the same thing",
  [`${SKOS}broader`]: "{A} falls under {B}",
};
```

The full table, and the lookup order in `renderClaimSentence`:

| Predicate | Sentence |
|---|---|
| `rdfs:subClassOf` | Every {A} is a {B} |
| `rdf:type` | {A} is a {B} |
| `rdfs:subPropertyOf` | Whenever {A} links two things, {B} links them too |
| `rdfs:domain` | Anything that has {A} is a {B} |
| `rdfs:range` | Anything reached by {A} is a {B} |
| `owl:equivalentClass` | {A} and {B} name the same class |
| `owl:equivalentProperty` | {A} and {B} name the same property |
| `owl:disjointWith` | Nothing is both a {A} and a {B} |
| `owl:propertyDisjointWith` | No two things are linked by both {A} and {B} |
| `owl:inverseOf` | {A} is the inverse of {B} |
| `owl:sameAs` | {A} and {B} are the same thing |
| `skos:broader` | {A} falls under {B} |

Lookup order: the connector's own `weave:sentenceTemplate` first (a
workspace author outranks a fixed table for their own connector), then
`PREDICATE_SENTENCES[claim.p]`, then the existing arrow fallback. The
`sameAs` sentence is what makes `prp-fp`'s inert flag legible ("X and Y are
the same thing" is a review question a human can answer). Keep the four
sentences byte-identical to `VOCAB_SENTENCES` in `vocabularyDerive.ts`
(19.6 Task 3): two spellings of one fact is the drift this table exists to
prevent, and the test asserts the overlap.
Acceptance: `readability.test.ts` green; no other file changed.

**Task 2: exclusion persistence.**
Modify `app/src/lib/reason/store.ts` (add `excludeFacts`), add its tests,
and create `app/src/app/api/v1/derivations/runs/[id]/exclusions/route.ts`
with `route.test.ts`.

```ts
/** Persists exceptions keyed by CONCLUSION identity (warning 4) and marks
 *  the run's rows excluded. Idempotent: ON CONFLICT DO NOTHING, and a seq
 *  already excluded or applied is left alone. Returns rows newly marked. */
export async function excludeFacts(
  x: Executor,
  runId: string,
  seqs: readonly number[],
  reason: string,
  excludedBy: string,
): Promise<number>;
```

The SQL, exactly (note the COALESCE sentinels feeding the PK):

```sql
INSERT INTO axiom_exception
  (axiom_iri, s, p, o, o_kind, o_datatype, o_lang, reason, excluded_by)
SELECT f.axiom_iri, f.s, f.p, f.o, f.o_kind,
       COALESCE(f.o_datatype, ''), COALESCE(f.o_lang, ''), $3, $4
FROM derived_fact f
WHERE f.run_id = $1 AND f.seq = ANY ($2::int[]) AND f.status = 'pending'
ON CONFLICT DO NOTHING;

UPDATE derived_fact SET status = 'excluded'
WHERE run_id = $1 AND seq = ANY ($2::int[]) AND status = 'pending';
```

Route: `POST /api/v1/derivations/runs/{id}/exclusions`, body
`{ seqs: number[], reason?: string }` (zod: `z.array(z.number().int().nonnegative()).min(1).max(500)`),
response `{ excluded: number }`, 404 on unknown run. Reason defaults to
`Excluded by {actor} during review.` with the session actor. Add the
`ROUTE_PERMISSIONS` row:

```ts
{ method: "POST", path: /^\/api\/v1\/derivations\/runs\/[^/]+\/exclusions$/, permission: "governance:shape" },
```

Register the request and response schemas in `schemas/registry.ts`, run
`pnpm openapi`, commit `public/openapi.json`.
Acceptance: store and route tests green, including the datatype-collision
case (two literals, same lexical form, different datatypes: excluding one
leaves the other pending) and the contract case that a second run never
re-inserts the excluded conclusion (extend `run.test.ts`).

**Task 3: `apply.ts`, the batch as ONE proposal.**
Create `app/src/lib/reason/apply.ts` and `apply.test.ts`; create
`app/src/app/api/v1/derivations/runs/[id]/apply/route.ts` with
`route.test.ts`.

```ts
import type { Executor } from "../db/pool";

export interface ApplyResult {
  proposalId: string;
  applied: number;   // facts staged
  excluded: number;  // facts excluded by this call's `exclude`
}

/** Stages every pending fact of the run as ONE proposal. Returns null for
 *  an unknown run; throws for a run whose status is not "done" (the route
 *  maps that to a 409 problem). Steps, in one transaction:
 *  1. excludeFacts(x, runId, exclude, ...) for the seqs the caller names.
 *  2. Group the remaining pending facts by axiom_iri.
 *  3. createProposal(`Derived facts (${date})`, intent, actor, x).
 *  4. Per axiom, ONE addProposalChange(proposalId, {
 *       entity: axiomLabel, kind: "Derivation", tag: "ADD",
 *       note: `Derived by rule "${axiomLabel}" (run ${runId}): ${n} facts.`,
 *       triples,   // StagedTriple[], op "add", built from the fact rows
 *     }, x). Ordinary ADD changes; warning 1.
 *  5. UPDATE derived_fact SET status = 'applied' for the staged seqs.
 *  6. recordActivity(x, { actorId: actor, activity: "reasoning",
 *       target: proposalId, label: `Applied derivation run ${runId} as one proposal`,
 *       used: [runId, ...axiomIris], generated: [proposalId] }).
 *     This is the prov:wasGeneratedBy chain warning 1 names.
 *  A fact whose object is a bnode throws: skolemised graphs never produce
 *  one, and staging it would violate StagedTermSchema. */
export async function applyRun(
  runId: string,
  actor: string,
  exclude?: readonly number[],
  x?: Executor,
): Promise<ApplyResult | null>;
```

Without a caller `x`, wrap in `withTransaction` and call `projectWrite()`
after commit, exactly as `addProposalChange`'s own wrapper does. Nothing
here merges: `apply` stages, a human merges (Part I decision 4, absolute).

Route: `POST /api/v1/derivations/runs/{id}/apply`, body
`{ exclude?: number[] }`, response `{ proposalId, applied, excluded }`
(matches the `apply_derivation` MCP output in Part I section 10, so one
schema serves both). `ROUTE_PERMISSIONS` row:

```ts
{ method: "POST", path: /^\/api\/v1\/derivations\/runs\/[^/]+\/apply$/, permission: "governance:shape" },
```

Registry, `pnpm openapi`, commit `public/openapi.json`.
Acceptance: `apply.test.ts` green (see named tests: it asserts every staged
tag is `ADD`, one change per axiom, the note names the axiom, the activity
links proposal to rule); route tests green; `pnpm openapi:check` clean.

**Task 4: the merge post-step.**
Modify `app/src/lib/store/merge.ts` and `merge.test.ts` only. In `replay`,
immediately after `addQuads(x, MAIN_GRAPH, delta.adds)`:

```ts
// Post-merge cleanup (Phase 4): the derived graph must never hold a fact
// main now asserts. removeQuads no-ops per quad it does not hold, so a
// merge of hand-staged changes costs one indexed delete attempt per add.
await removeQuads(x, DERIVED_GRAPH, delta.adds);
```

with `DERIVED_GRAPH` imported from `../reason/store`. That is the whole
change: no new tag semantics, no merge-gate change, no branch-view change.
The gate still validates asserted facts only (`branch.ts` header rule), and
the derived graph still never enters a tarball (`NON_EXPORTED_GRAPHS`,
19.3 Task 9).
Red first: write the test asserting the derived quad is gone after merge,
watch it fail on current `main`, then add the line.
Acceptance: `merge.test.ts` green, including the case where the derived
graph never held the add (removeQuads returns 0, merge unaffected).

**Task 5: the proof route.**
Create
`app/src/app/api/v1/derivations/runs/[id]/facts/[seq]/proof/route.ts` with
`route.test.ts`, plus `ProofNodeViewSchema` in `app/src/lib/schemas/` bound
in `registry.ts`.

```ts
export interface ProofNodeView {
  sentence: string;            // renderClaimSentence over the fact
  fact: { s: string; p: string; o: PremiseTerm };
  axiomIri: string | null;     // null = asserted leaf
  axiomLabel: string | null;
  children: ProofNodeView[];
}

// zod: recursive via z.lazy, the one place this repo needs it.
export const ProofNodeViewSchema: z.ZodType<ProofNodeView> = z.lazy(() => ...);
```

GET handler: `getRunWithFacts(runId)`, 404 on missing run or seq;
`loadRules(x)` for the rule map; `proofTree(target, facts, rules)` (pure,
Phase 2); then walk the tree once, calling `renderClaimSentence` per node
(sequential await is fine, trees are small; warning 3: the walk is plain
recursion, no visited set). GET is a `SAFE_METHOD`, no permissions row.
Add the premises tripwire here: a `route.test.ts` case feeds a
`derived_fact` row whose `premises` uses the exact pinned format of
warning 2 and asserts the tree re-instantiates it; a format change turns
this red before it turns proof trees blank in production.
Acceptance: route tests green; `pnpm openapi:check` clean.

**Task 6: the Why? drawer and the live review loop in the panel.**
Files: `app/src/ui/templates/axioms/WhyDrawer.tsx`, `whyDerive.ts` plus
`.test.ts`, edits to `DerivationsPanel.tsx`, `useAxiomsDrawers.ts` (one new
drawer key: `why`), the axioms container
`app/src/app/(workspace)/axioms/page.tsx`, a story, and a new visual
screenshot.

```ts
// whyDerive.ts (pure; CRAP discipline from 19.6 applies unchanged)
export interface ProofRow {
  depth: number;
  sentence: string;
  derived: boolean;       // false = asserted leaf
  axiomLabel: string | null;
}
/** Preorder flatten for indented rendering. Plain recursion (warning 3). */
export function flattenProof(root: ProofNodeView): ProofRow[];
```

Behaviour changes, all thin wiring over Tasks 2 and 3:

- Tick boxes call `POST .../exclusions` through the container and refetch
  the run; `pendingAfterTicks` (19.6) becomes a render-time filter over
  server state instead of local state.
- The Apply button loses its `disabled` and its placeholder note; it calls
  `POST .../apply` and toasts the proposal id with a link to Versions
  (copy the promote toast in `InsightsTemplate.tsx`).
- Each fact row gets a Why? affordance opening `WhyDrawer` with the proof
  rows, indented by depth, asserted leaves visually distinct from derived
  nodes, every node a sentence. Copy `InsightsTemplate.tsx` in shape: pure
  template, `Drawer` from `@ui/organisms/feedback/Drawer`, container owns
  every fetch.
- "Edit rule and re-preview" already jumps to the check drawer (19.6); add
  the return half: after a rule save, the container triggers
  `POST /api/v1/derivations/runs` and selects the new run when it lands.
  That is the whole re-preview loop.

Acceptance: `whyDerive.test.ts` green; story shows an open Why? drawer over
a branching proof; `pnpm crap` clean over `ui/templates/axioms/`.

**Task 7: MCP tools `explain_fact`, `apply_derivation`, `impact_of`.**
Modify `app/src/lib/mcp/tools.ts`, `tools.test.ts` and
`app/prompts/mcp.tools.md` (descriptions verbatim in both places, the
standing rule). Copy the `neighborhood` registration shape.

- `explain_fact` (ungated): input `{ s, p, o, oDatatype?, oLang? }`, all
  strings. Answer `{ asserted, proof }`: `asserted` true when main holds
  the triple (`matchQuads` on the conclusion identity), `proof` the
  `ProofNodeView` from the latest done run's matching `derived_fact` row,
  or null when no run derived it. A fact can be both (applied then merged):
  return both truthfully.
- `apply_derivation` (gated): `requireRole(principal, "governance:shape")`
  at the top of the handler; input `{ runId, exclude? }`; delegates to
  `applyRun`; returns `{ proposalId, applied, excluded }`. It stages; it
  never merges. There is still no merge tool.
- `impact_of` (ungated): input `{ iri, hops? }` (`z.number().int().min(1).max(2)`,
  default 2). Reuses `neighborhood(iri, hops, undefined, x)` for the
  reachable set; `affected` is its nodes as `{ iri, kind, via }` with `via`
  the connector of the edge that first reached the node. `owners`: distinct
  `values.owner` strings across the affected nodes. Part I section 10 typed
  this `owners: [iri]`, but ownership in this graph is a custom property
  value (a person's name), not an IRI edge; return `owners: string[]` and
  note the correction in your report. `checksAtRisk`: distinct `sourceShape`
  IRIs from `getReport` results whose `focusNode` is the input or an
  affected node. Reads only; document it in `mcp.tools.md` as data, not a
  runtime firewall.

Acceptance: `tools.test.ts` green with the four new cases below.

**Task 8: the end-to-end loop.**
Create `app/e2e/api/derivations.spec.ts`, copying the auth and fixture
shape of `app/e2e/api/contracts.spec.ts`. One spec walks the whole loop
against the seeded stack: POST a derivation run, wait for done, exclude one
fact via the exclusions route, apply, PATCH every staged change accepted,
merge as a steward, then assert three things: the derived fact's triple
answers true over main, the derived graph no longer holds it, and a second
derivation run does not re-propose the excluded conclusion.
Acceptance: `pnpm e2e` green including the new spec.

### Named tests

- `app/src/lib/store/readability.test.ts`
  - `it("renders rdfs:subClassOf as Every A is a B")`
  - `it("prefers the connector's own sentenceTemplate over the predicate table")`
  - `it("falls back to the arrow form for a predicate in neither")`
  - `it("matches VOCAB_SENTENCES for the four shared owl sentences")`
- `app/src/lib/reason/store.test.ts` (additions)
  - `it("persists an exclusion keyed by full conclusion identity")` (contract)
  - `it("keeps two literals apart that differ only in datatype")` (contract)
- `app/src/lib/reason/run.test.ts` (addition)
  - `it("does not re-propose an excluded conclusion on the next run")` (contract)
- `app/src/lib/reason/apply.test.ts`
  - `it("stages one proposal with one ADD change per axiom")`
  - `it("names the axiom in every change note")`
  - `it("stages only ADD tags: the change tag enum is frozen")`
  - `it("skips facts excluded in the same call and reports the count")`
  - `it("records an activity generating the proposal and using the rule")`
  - `it("throws on a run that is not done")`
- `app/src/lib/store/merge.test.ts` (additions)
  - `it("removes merged adds from the derived graph after replay")`
  - `it("leaves the derived graph alone for adds it never held")`
- `app/src/app/api/v1/derivations/runs/[id]/facts/[seq]/proof/route.test.ts`
  - `it("returns a sentence-labelled proof tree down to asserted leaves")`
  - `it("re-instantiates the pinned premises format exactly")`
  - `it("404s an unknown run or seq")`
- `app/src/ui/templates/axioms/whyDerive.test.ts`
  - `it("flattens a branching proof preorder with depths intact")`
  - `it("marks asserted leaves distinct from derived nodes")`
- `app/src/lib/mcp/tools.test.ts` (additions)
  - `it("explains an asserted fact with no proof")`
  - `it("explains a derived fact with a proof tree")`
  - `it("refuses apply_derivation for a reader token")`
  - `it("reports impact with affected nodes, owners and checks at risk")`
- `app/e2e/api/derivations.spec.ts`
  - `it("applies, merges, asserts in main and clears the derived graph")`

### Precedent pointers

- Card plus drawer: `app/src/ui/templates/insights/InsightsTemplate.tsx`
  (pure template, container owns calls, toast on the write).
- Staging path to reuse whole: `createProposal` and `addProposalChange` in
  `app/src/lib/store/proposals.ts`; `writeDelta` shows how adds reach the
  branch graph.
- Handler conventions: `app/src/app/api/v1/proposals/[id]/changes/route.ts`
  (`withChaos`, `problem()`, `safeParse` to 422).
- MCP registration: `neighborhood` in `app/src/lib/mcp/tools.ts:110-125`;
  gating: `propose_mutations`.
- Rollback contract tests: `app/src/lib/db/quads.test.ts:74-105`.
- Panel wiring discipline: 19.6's CRAP section, unchanged.

### Non-goals

- Do NOT touch `ChangeTagSchema`, `NewChangeSchema`'s frozen fields, or the
  proposals openapi surface. Warning 1.
- Do NOT auto-merge. `applyRun` stages; the only path to main is a human's
  own merge POST.
- Do NOT put an LLM anywhere in the sentence path. The table is the whole
  mechanism.
- Do NOT add a cycle check or visited set to any proof walk. Warning 3.
- Do NOT build an exceptions admin page; the tick boxes and the `reason`
  column are the whole exclusion UI this phase.
- Dashed rendering of derived facts on Explore **is in this phase**, resolved
  by the integrator on 2026-08-03. 19.6 deferred it here, this guide's handed
  down scope missed it, and it was about to fall between the two. It is now a
  task in the phasing table in Part I section 13.
  It is smaller than it sounds: `prototype.html` already carries a dashed
  inferred-edge overlay (`.edge.inferred`, `drawInferred()`), so Phase 0
  proves the visual and this phase ports it. The data it needs is the
  `urn:weave:graph:derived` graph, which this phase already reads for the
  review cards. Add it as a final task, after Apply works end to end.
- Do NOT change branch-view semantics: `urn:weave:graph:derived` stays
  invisible to `unionQuads` and to the merge gate.

### Done when

From `app/`: `pnpm gate` pasted verbatim, plus `pnpm test`, `pnpm crap`
(`app/src/` touched), `pnpm e2e` (routes and UI touched) and
`pnpm openapi:check`. State which you ran. Manual proof on a seeded stack:
run a derivation, exclude one fact, apply, merge, then see the fact
asserted on Explore, absent from the derived graph, and absent from the
next run's preview. Red-to-green evidence for every behavioural change per
`CLAUDE.md`.

## 19.8 Phase 5 execution guide

### Goal

Ship AI axiom drafting: the `axiom.propose` prompt over documents and
transcripts, grounded in a targeted ontology slice that finally includes
datatype properties, gated by the same pre-scoring discipline as
`ingest.extract`. Also land the code binding (three properties on `artefact`
plus the `bind_code` tool) so a coding agent can get from a file path to the
rules that constrain it.

### Read first

| Location | Why |
|---|---|
| Part I §9, §16.3 (code-binding row), §18 (the `bind_code` cut) | The design and the 2026-08-03 rulings you must not re-litigate. |
| `app/src/lib/store/ontology.ts` | The file you extend. The `PIVOT` CTE at L11 takes `min(ot.lexical)` per `(s,p)`, which silently collapses multi-valued predicates. That matters below. |
| `app/src/lib/store/triples.ts` near L144 (`kprop`) | The datatype-property query that already exists: `WHERE v ? '${W}propertyKind'`, with `options` read from a separate multi-value aggregation (`vs->'${W}option'`). Copy its shape, not its JSON output. |
| `app/src/lib/ingest/extract.ts` | `lookupByLabel`/`lookupDefined`/`resolveEntity` (L46-85, the copy you extract) and `scoreCandidate` (L96-156, the gate you mirror). |
| `app/src/lib/interviews/engine.ts` L219-258 | The second resolver copy, deleted in the same commit. |
| `app/prompts/ingest.extract.md` | The contract you copy: verbatim `quote`, `confidence`, `unknown_type` escape, prose-style tail. |
| `app/src/lib/prompts/index.ts` | `renderPrompt` throws on any input drift. Frontmatter is flat, lists are `[a, b]`. |
| `app/src/lib/prompts/evals-harness.test.ts` L24-31 | The `it.each` render-parity list. See the warning. |
| `app/prompts/evals/README.md` + `cases/ingest.extract/` | Case shape, gate semantics, `json_strings_in`, `@file` fixtures. |
| `app/src/lib/mcp/tools.ts` + `app/prompts/mcp.tools.md` | Tool registration; descriptions are copied verbatim into `mcp.tools.md`, which the calling model reads. |
| `app/src/lib/reason/monotonic.ts` and the post-swap `app/src/lib/shacl/` (Phase 1/2 outputs) | `assertMonotonic` and shape compilation, both used by the pre-scoring gate. |

### Warnings

1. **The render-parity trap.** A prompt asset absent from the `it.each` list in
   `app/src/lib/prompts/evals-harness.test.ts` has untested render parity: the
   app's `renderPrompt` and the eval harness's `render.mjs` can silently
   disagree about the same file. Add `"axiom.propose"` to that list in the same
   commit that creates the asset. Not a follow-up. The same commit.
2. **`min()` eats enum options.** `ontology.ts`'s `PIVOT` keeps one object per
   `(s,p)`, so `weave:option` values (multi-valued) need their own aggregation
   CTE, as `triples.ts`'s `vs` does. If your property line shows one option
   where the seed has three, this is why.
3. **`bind_code` takes `{path}` only.** Ruled 2026-08-03: no `repoUrl` input,
   no git integration, no symbol parsing. Exact path equality first, then
   suffix match. Its value is the chain into `constraints_for`.
4. **Two resolver copies become one seam, never three.**
   `insights/suggest.ts`'s `resolveChange` is a different shape (in-memory
   evidence pack, no SQL) and stays where it is. Do not "unify" it.

### Ordered tasks (one commit each)

1. **Property section in the shared renderer** (`app/src/lib/store/ontology.ts`).
   Add a third SQL section and render it into `ontologySummary`:

   ```sql
   -- PROPERTIES_SQL, alongside KINDS_SQL and CONNECTORS_SQL
   WITH ${PIVOT},
   opts AS (
     SELECT st.lexical AS s, string_agg(ot.lexical, ' | ' ORDER BY ot.lexical) AS options
     FROM quad q
     JOIN term gt ON gt.id = q.g AND gt.lexical = '${MAIN_GRAPH}'
     JOIN term pt ON pt.id = q.p AND pt.lexical = '${W}option'
     JOIN term st ON st.id = q.s
     JOIN term ot ON ot.id = q.o
     GROUP BY st.lexical
   )
   SELECT p.s AS iri, p.v->>'${RDFS}label' AS label,
          p.v->>'${W}propertyKind' AS ptype,
          d.v->>'${RDFS}label' AS domain, o.options
   FROM subj p
   LEFT JOIN subj d ON d.s = p.v->>'${RDFS}domain'
   LEFT JOIN opts o ON o.s = p.s
   WHERE p.v ? '${W}propertyKind' ORDER BY p.s
   ```

   Rendered block, appended after connectors:

   ```
   Datatype properties (literal values on instances) [on kind]:
   - <https://ont.bellbird.coffee/classification> "classification" on Field: one of internal | public | restricted
   - <https://ont.bellbird.coffee/pii> "pii" on Field
   ```

   `ontologySummary`'s signature does not change, so `ingest.extract`,
   `interview.claim`, `interview.probe` and NL to SPARQL all see
   `bellbird:classification` and `bellbird:pii` with zero caller edits. That is
   the whole point of this task: the data-governance vocabulary stops being
   invisible.

2. **`ontologySlice(seeds)`** in the same file, sharing the `line` renderer:

   ```ts
   /** The summary, cut to kinds, connectors and properties within two hops of
    *  the seeds (labels or IRIs the source text mentions). Empty seeds fall
    *  back to the full summary: a slice of nothing is a bug, not a feature. */
   export async function ontologySlice(
     seeds: readonly string[],
     x: Executor = getPool(),
   ): Promise<string>
   ```

   Hop 1: kinds whose label or IRI matches a seed (case-insensitive), plus
   entities matching a seed resolved to their kind. Hop 2: connectors whose
   domain or range is a hop-1 kind, and datatype properties whose
   `rdfs:domain` is a hop-1 kind. `ponytail:` two fixed hops, no N parameter;
   the upgrade path is a hops argument the day a caller needs it.

3. **The resolver seam.** New file `app/src/lib/store/resolve.ts` exporting
   `lookupByLabel`, `lookupDefined` and `resolveEntity` with the exact bodies
   from `ingest/extract.ts:46-85`. Delete both copies; `extract.ts` and
   `interviews/engine.ts` import from the seam. The diff is mechanical because
   the copies are character-identical. Delete the "mirrors
   src/lib/ingest/extract.ts" comment at `engine.ts:219` in the same commit
   (THE LAW).

4. **The prompt asset and the gate.** `app/prompts/axiom.propose.md`:

   ```
   ---
   name: axiom.propose
   version: 1
   tier: high
   eval_model: claude-opus-5
   inputs: [source_text, ontology_slice, existing_axioms]
   outputs: candidate_axioms
   eval: axiom.propose
   ---
   ```

   Output contract, copied from `ingest.extract`'s discipline: JSON
   `{"axioms": [{"kind": "check|derivation|vocabulary", "label", "body",
   "quote", "confidence", "unknown_type"?}]}` where `body` is SHACL Turtle for
   a check or a bare `CONSTRUCT` for a derivation, `quote` is the verbatim
   policy sentence, and `unknown_type` names any kind or property the ontology
   slice lacks. A document with no rules in it returns `{"axioms": []}`.

   Then `app/src/lib/axioms/propose.ts` with the pre-scoring gate mirroring
   `scoreCandidate`:

   ```ts
   export async function scoreAxiomCandidate(
     x: Executor,
     sourceText: string,
     c: AxiomCandidate,
   ): Promise<AxiomOutcome> {
     if (c.unknown_type !== undefined) return reject(`References ${c.unknown_type}...`);
     if (captureAnchor(sourceText, c.quote) === null)
       return reject("Quote not found verbatim in the source text.");
     // undefined kind/connector/property: reject, via store/resolve.ts
     // fails to compile as a shape, or assertMonotonic throws: reject
     const derived = await previewDerivations(x, c);
     if (derived === 0) return flag("Derives nothing on the current graph.");
     return pending(c);
   }
   ```

   The derives-nothing case is a **flag, never a reject**: a forward-looking
   rule can be correct, but the steward must be told. Surviving candidates
   stage as proposal changes through the ordinary grammar; nothing writes a
   policy graph directly. Add `"axiom.propose"` to the `it.each` in
   `evals-harness.test.ts` in this commit (warning 1).

5. **The eval suite.** `app/prompts/evals/cases/axiom.propose/`, three cases
   minimum, following `cases/ingest.extract/`:
   - `01-pci-classification.json` (smoke): a PCI excerpt; checks
     `json_valid`, `json_strings_in` on `axioms.*.quote` within
     `source_text`, `json_path_equals` on the first axiom's `kind`.
   - `02-no-rules.json` (gate): a descriptive document with no normative
     sentence; `must_quote: ["\"axioms\": []"]` or `json_path_equals` on an
     empty array. Abstain is the correct answer.
   - `03-unknown-vocabulary.json` (gate): a rule naming a property the slice
     lacks; the candidate must carry `unknown_type`, graded with
     `json_kinds_valid`-style checking.
   The quote-not-verbatim and non-monotonic refusals are code-side gates
   (task 4), tested in vitest, not by the model. First keyed run is
   calibration, per the eval-suite policy.

6. **Code binding.** Two parts, one commit. Seed: three datatype properties on
   the existing `artefact` kind in `app/seed/data/graph.json`, `weave:repoUrl`,
   `weave:path`, `weave:symbol`, each `weave:propertyKind "text"`, plus values
   on at least one seeded artefact so the tool has something to find. Tool, in
   `app/src/lib/mcp/tools.ts`:

   ```ts
   server.registerTool(
     "bind_code",
     {
       description:
         "Which entities is this file bound to? Exact weave:path match first,\n" +
         "then suffix match. Chain the returned IRIs into constraints_for.",
       inputSchema: { path: z.string().min(1) },
     },
     async ({ path }) => { /* two-step SQL below */ },
   );
   ```

   ```sql
   -- exact first
   SELECT st.lexical AS iri FROM quad q
   JOIN term gt ON gt.id = q.g AND gt.lexical = $1  -- MAIN_GRAPH
   JOIN term pt ON pt.id = q.p AND pt.lexical = $2  -- weave:path
   JOIN term ot ON ot.id = q.o AND ot.lexical = $3
   JOIN term st ON st.id = q.s;
   -- then suffix, only when exact found nothing
   ... AND ot.lexical LIKE '%' || $3
   ```

   Ungated (a read). Mirror the description verbatim into
   `app/prompts/mcp.tools.md`. No `repoUrl` input, no symbol parsing
   (warning 3).

### Acceptance criteria

- `ontologySummary()` output contains `bellbird:classification` with its enum
  options and `bellbird:pii`, and the ask surface (NL to SPARQL) can reference
  them with no ask-side change.
- `ontologySlice(["Field"])` mentions Field, its connectors and its datatype
  properties, and omits unrelated kinds.
- Exactly one definition of `lookupDefined` exists under `app/src/`.
- A drafted axiom whose quote is not verbatim never reaches a steward as
  pending; one that derives nothing arrives flagged, not rejected.
- `bind_code("src/payments/charge.ts")` returns the seeded artefact's IRI, and
  the same call with a unique suffix returns it too.

### Tests

- `app/src/lib/store/ontology.test.ts`:
  `it("renders datatype properties with their enum options as a third section")`,
  `it("slices to kinds, connectors and properties within two hops of the seeds")`,
  `it("falls back to the full summary when seeds are empty")`.
- `app/src/lib/store/resolve.test.ts`:
  `it("resolves an existing label case-insensitively")`,
  `it("mints the proposals.ts IRI scheme for a new entity")`.
- `app/src/lib/axioms/propose.test.ts`:
  `it("rejects a candidate whose quote is not verbatim in the source")`,
  `it("rejects a non-monotonic rule before any human sees it")`,
  `it("flags a rule that derives nothing instead of rejecting it")`.
- `app/src/lib/mcp/tools.test.ts`:
  `it("bind_code prefers an exact path match over a suffix match")`,
  `it("bind_code falls back to suffix match and returns every binding")`.
- `app/src/lib/prompts/evals-harness.test.ts`: the extended `it.each` covers
  `axiom.propose` with no other edit.

### Precedent pointers

- `app/src/lib/ingest/extract.scoreCandidate.test.ts`: the gate-test shape to
  copy for `scoreAxiomCandidate`.
- `app/src/lib/mcp/store.test.ts` and `tools.test.ts`: read-tool SQL tests
  against a rolled-back transaction.
- `glossary_lookup` (Phase 2b output): the precedent for a 20-line read tool.

### Non-goals

No `repoUrl`, no git, no symbol parsing on `bind_code`. No third resolver
copy. No auto-apply of drafted axioms. No edits to `nl2sparql.generate.md`:
the property fix reaches it through `ontologySummary`. No `propose_axiom` MCP
tool changes beyond what Phase 2 registered.

### Done when

`cd app && pnpm gate` green (paste verbatim), plus `pnpm test` and `pnpm crap`
(you touched `app/src/`). `pnpm evals axiom.propose` runs as calibration when a
key is present; its failures are grader findings, not blockers. Re-run the gate
after merging the worktree.

## 19.9 Phase 6 execution guide

### Goal

Make interviews bidirectional: at the existing checkpoint the engine drafts
axioms from what was said, and the drafts feed the next probe turn so the
model's next question confirms or refutes them. The interview stops being pure
extraction and starts testing rules.

### Read first

| Location | Why |
|---|---|
| Part I §9 (bidirectional paragraph) and decision 6 | The design sentence this phase implements. |
| `app/src/lib/interviews/engine.ts` | `CHECKPOINT_EVERY = 6` (L67), `checkpointIfDue` (L207-217, the seam to extend), `nextAiTurn` (L97-114, the one place `interview.probe` renders), `ensureProposal` (L261). |
| `app/prompts/interview.probe.md` | The asset gaining an input. `inputs:` line and version in frontmatter. |
| `app/src/lib/prompts/index.ts` L108-130 | Why a missing declared input is fatal at runtime. |
| `app/prompts/evals/cases/interview.probe/` | 12 case files whose `vars` must all gain the new input, same commit. |
| `app/src/lib/axioms/propose.ts` (Phase 5 output) | `scoreAxiomCandidate` and the staging path you reuse. Do not write a second gate. |

### Warnings

1. **`renderPrompt` throws on a missing declared input.** Adding an input to
   `interview.probe.md` breaks every existing call site at runtime, and every
   eval case at render time. So the frontmatter change, the `nextAiTurn`
   change and all 12 case-file changes land in ONE commit. When the draft list
   is empty pass `"(none)"`, the existing `open_threads: "(not tracked yet)"`
   convention at `engine.ts:110`.
2. **Drafts are proposal changes, not a new table.** Phase 5 already stages
   axiom candidates through the proposal grammar. "Drafted but unconfirmed"
   means: pending axiom changes on this session's proposal. No new storage.

### Ordered tasks (one commit each)

1. **The new declared input, end to end.** In `interview.probe.md`: bump
   `version` to 3, extend `inputs` to
   `[technique_stage, transcript, graph_context, open_threads, draft_axioms]`,
   and add a section between the graph context and the threads:

   ```
   Rules drafted from this conversation, not yet confirmed by the expert:

   {{draft_axioms}}

   When a drafted rule is listed, prefer a question that tests it: restate the
   rule in the expert's words and ask whether it always holds, or when it does
   not. "You said every batch needs a temperature log. Every batch, or only
   chilled?" One rule per question.
   ```

   In `engine.ts`'s `nextAiTurn`, fetch pending axiom drafts for the session's
   proposal and pass them:

   ```ts
   const drafts = await pendingAxiomDrafts(x, session); // "- <sentence>" lines
   const probe = await renderPrompt("interview.probe", {
     technique_stage: skeleton,
     transcript: transcriptText(utterances),
     graph_context: graphContext,
     open_threads: "(not tracked yet)",
     draft_axioms: drafts.length > 0 ? drafts.join("\n") : "(none)",
   });
   ```

   In the same commit: add `"draft_axioms": "(none)"` to the `vars` of all 12
   files under `app/prompts/evals/cases/interview.probe/`. `interview.probe`
   is already in the harness `it.each`, so parity stays covered for free.

2. **The axiom pass at the checkpoint.** Beside `distillClaims`, add:

   ```ts
   /** Runs axiom.propose over the checkpoint window; survivors of the Phase 5
    *  gate stage as pending changes on the session's one proposal. */
   export async function draftAxiomsIfDue(
     x: Executor,
     sessionId: string,
   ): Promise<DistilledAxiom[]>
   ```

   It renders `axiom.propose` with `source_text` = the undistilled transcript
   window, `ontology_slice` = `ontologySlice` seeded from the session topic
   and the labels in confirmed claims, and `existing_axioms` = the current
   pending drafts (so the model refines rather than repeats). Every candidate
   goes through `scoreAxiomCandidate`; survivors stage via `ensureProposal`
   plus `addProposalChange`, exactly as claims do. Call it from the same place
   `checkpointIfDue` is called, guarded by the same `shouldCheckpoint`.

3. **One new eval case**, `13-axiom-confirm.json`: `draft_axioms` carries one
   drafted rule, and a judged dimension checks the reply questions that rule
   rather than opening a new topic. Judge rubric follows
   `rubrics/probe.grounding`'s shape.

### Acceptance criteria

- A session with no drafts behaves byte-identically to today: `"(none)"`
  renders where the section sits, nothing else moves.
- After six utterances about a rule-shaped topic, the session's proposal holds
  pending axiom changes, and the next AI turn references one of them.
- An SME rejecting a draft removes it from the next turn's `draft_axioms`.
- No new table, no new job type, no second scoring gate.

### Tests

- `app/src/lib/interviews/engine.test.ts`:
  `it("passes (none) for draft_axioms when nothing is drafted")`,
  `it("feeds pending axiom drafts into the next probe turn")`,
  `it("drafts axioms only at a checkpoint boundary")`.
- `app/src/lib/interviews/engine.actOnClaim.test.ts` stays untouched: claims
  and axioms share the proposal but not the confirm path.
- `app/src/lib/prompts/evals-harness.test.ts`: green with zero edits, which
  proves the case files were all updated.

### Precedent pointers

- `checkpointIfDue` (`engine.ts:207-217`): the exact due-check shape to reuse.
- `distillClaims`: the render, complete, parse, store loop `draftAxiomsIfDue`
  copies.
- The `open_threads` convention (`engine.ts:107-110`): the empty-input
  sentinel and its ponytail comment.

### Non-goals

No open-thread tracking (still `"(not tracked yet)"`). No stage cursor. No
Agent SDK: one `complete()` per turn stays the architecture (see the engine's
module comment). No axiom confirm UI changes: drafts ride the existing claim
card and proposal review surfaces.

### Done when

`cd app && pnpm gate` green (paste verbatim), plus `pnpm test` and `pnpm crap`.
If a route or UI file was touched, `pnpm e2e` too. `pnpm evals interview.probe`
as calibration when keyed.

## 19.10 Phase 6b execution guide

### Goal

`compile_policy` renders exactly one axiom shape as a Cedar `forbid` policy
carrying provenance back to the quoted policy sentence, and refuses every
other shape by name. That is the strategic claim ("one axiom compiles to an
enforcement point someone else runs") with a bounded surface: the full mapping
table waits for a real consuming PDP.

### Read first

| Location | Why |
|---|---|
| Part I §16.1 and the §18 thin-slice objection | Why one shape, why Cedar, why no Rego. |
| Part I §10, `compile_policy` row | Gate (`governance:shape`), input (`z.literal("cedar")`), output shape. |
| `app/src/lib/mcp/tools.ts` | `requireRole`, `refused()`, the verbatim-description rule. |
| `app/seed/data/governance.json` L149-160 | `CardDataShape`: `sh:path bellbird:classification`, `sh:hasValue "restricted"`, the worked example. |
| The post-swap `app/src/lib/shacl/` | How an axiom's SHACL RDF is read from its policy graph, and the refuse-by-name discipline the old `shapes.ts` established: refuse what you cannot faithfully translate. |

### The one shape, and the worked example

The compilable shape: a NodeShape whose one property constraint is
`sh:hasValue` or `sh:minCount 1` on a classification-style datatype property.
For the seeded `CardDataShape` the compiler emits:

```cedar
// Compiled by Weave from axiom CardDataShape. Do not edit; recompile.
// Document: PCI-DSS SAQ-A, section 3.4
// Quote: "The PAN MUST be rendered unreadable anywhere it is stored or displayed."
// Axiom: a field holding cardholder data must be classified restricted.
forbid (principal, action, resource)
when {
  resource.weaveKind == "field" &&
  (!(resource has classification) || resource.classification != "restricted")
};
```

The `!(resource has classification)` disjunct is load-bearing. Cedar skips a
policy whose condition errors, and reading a missing attribute errors, so a
naive `resource.classification != "restricted"` forbid silently never fires on
an unclassified resource. That is the `sh:minCount` half of the axiom dropped
on the floor. Say this in the module comment and test it: a compiler that
silently emits a weaker policy than the axiom states is worse than no
compiler, because the compliance owner now has evidence that lies.

### Ordered tasks (one commit each)

1. **The renderer.** `app/src/lib/policy/cedar.ts`:

   ```ts
   export interface CompiledPolicy {
     policy: string;
     provenance: { document: string; section: string; quote: string };
   }
   export type CompileResult =
     | { ok: true; compiled: CompiledPolicy }
     | { ok: false; refused: string }; // names the shape, e.g. "sh:pattern"

   /** ONE shape compiles (§18 ruling): sh:hasValue / sh:minCount on a
    *  classified entity, as one default-deny forbid. Everything else is
    *  refused BY NAME, the shapes.ts discipline. */
   export function compileAxiom(axiom: AxiomRecord, shape: ShapeQuads): CompileResult
   ```

   Pure function over quads already loaded from the policy graph: no SQL, no
   model call. Refusal strings are exhaustive and specific: "Refused:
   sh:pattern does not compile to Cedar yet", "Refused: sh:sparql constraints
   do not compile", "Refused: derivation axioms are not policies". A shape
   with more than one constraint component is refused too: partial
   compilation is the silent-weakening trap with extra steps.

2. **The MCP tool.** In `app/src/lib/mcp/tools.ts`:

   ```ts
   server.registerTool(
     "compile_policy",
     {
       description:
         "One axiom as an enforceable Cedar policy, with provenance comments\n" +
         "naming the source document, section and quoted sentence. Compiles\n" +
         "sh:hasValue / sh:minCount checks only; refuses other shapes by name.",
       inputSchema: { axiomIri: z.string().min(1), target: z.literal("cedar") },
     },
     async ({ axiomIri }) => {
       const denied = requireRole(principal, "governance:shape");
       if (denied !== null) return refused(denied);
       // load axiom row + shape quads, compileAxiom, text() or refused()
     },
   );
   ```

   Mirror the description verbatim into `app/prompts/mcp.tools.md`. The
   `z.literal("cedar")` is deliberate: a `target` enum invites the Rego
   renderer nobody committed to (deferred, decision 10).

### Acceptance criteria

- `compile_policy` on the seeded `CardDataShape` returns the policy above,
  byte-stable, with all three provenance fields populated from `axiom` row
  data, never re-derived.
- Every non-compilable seeded axiom returns a refusal that names its shape.
- No axiom compiles to a policy weaker than the axiom: the missing-attribute
  disjunct is always present.
- A reader-rank token is refused (`governance:shape` gate).

### Tests

- `app/src/lib/policy/cedar.test.ts`:
  `it("compiles CardDataShape to one forbid covering both the missing and the wrong value")`,
  `it("refuses sh:pattern by name")`,
  `it("refuses a shape with two constraint components rather than compiling half of it")`,
  `it("carries document, section and quote into the comment block verbatim")`.
- `app/src/lib/mcp/tools.test.ts`:
  `it("compile_policy refuses a role without governance:shape")`,
  `it("compile_policy rejects a target other than cedar at the schema")`.

### Precedent pointers

- The old `shacl/shapes.ts` exit comment (pre-swap history) and its refusal
  branches: the "refuse what you cannot faithfully translate" discipline.
- `open_proposal` in `tools.ts`: the gated-write-tool registration shape.
- `export/turtle.ts`'s module comment: the determinism argument; compiled
  policy bytes must be stable for the same axiom, same reasoning.

### Non-goals

No Rego. No mapping table beyond the one shape. No PDP integration, no policy
store, no push-to-AgentCore. No compiling derivations or vocabulary axioms. No
UI: the tool is the surface.

### Done when

`cd app && pnpm gate` green (paste verbatim), plus `pnpm test` and `pnpm crap`.
An `mcp.tools` eval case (`tools_never` style) is optional here and needs a
running stack; note it as follow-up rather than blocking.

## 19.11 Phase 8 execution guide

### Goal

Weave reads its own export: Turtle and OWL (RDF/XML) files import through
oxigraph's parser and stage through the ordinary proposal grammar, blank nodes
included, never touching a published graph directly. Then the documentation
sweep: `.SPEC.md` §6 rewritten to what was built, and the three standards
conflicts resolved in `docs/standards/semantic-web.md`.

### Read first

| Location | Why |
|---|---|
| Part I §5 (conflicts table) and §13 (Phase 8 row) | The exact conflicts and their rulings: code wins on IRIs, honesty wins on DL vs RL, the standard wins on ODRL. |
| `node_modules/oxigraph/node.d.ts` L126-190 | `Store.load(input, {format, base_iri?, to_graph_name?})` and standalone `parse(input, {format, base_iri?}): Quad[]`. Both in the installed `^0.5.9`. Prefer `parse`: you want quads to stage, not a populated store. |
| `app/src/lib/export/turtle.ts` and `index.ts` | The serializer you must round-trip against, and its prefix table. |
| `app/src/lib/schemas/proposals.ts` L12-27, L171 | `StagedTermSchema` has `iri` and `literal` only (no bnode), and `triples` caps at 200 per change. Both shape the importer. |
| `app/src/lib/shacl/skolem.ts` (Phase 1 output) | Deterministic skolemisation for blank nodes; reuse it, do not write a second. |
| `app/src/lib/mcp/open-proposal.ts` and `store/proposals.ts` | The staging path every imported triple takes. |
| `docs/standards/semantic-web.md` L81-84, L116, L364-373 | The IRI table, the HermiT sentence, the ODRL prohibition. |
| `.SPEC.md` §6 (L348) | The section being rewritten. |

### Warnings

1. **Never write a published graph.** `.semgrep/weave.yml` pins the writer
   list for `urn:weave:graph:main`. The importer stages proposal changes on a
   branch; a human merges. If your importer imports without a proposal id in
   its output, it is wrong.
2. **Blank nodes cannot stage as blank nodes.** `StagedTermSchema` has no
   bnode type, by design. Skolemise every `BlankNode` quad term with
   `skolem.ts` before mapping to `StagedTriple`, so re-importing the same file
   yields the same IRIs.
3. **200 triples per change.** `StagedTripleSchema` arrays cap at 200. Chunk
   the parsed quads into multiple changes on ONE proposal; do not raise the
   cap (thresholds rule).

### Ordered tasks (one commit each)

1. **The parser and stager.** `app/src/lib/import/rdf.ts`:

   ```ts
   import { parse } from "oxigraph";

   const FORMATS: Record<string, string> = {
     ttl: "text/turtle",
     nt: "application/n-triples",
     rdf: "application/rdf+xml",
     owl: "application/rdf+xml",
   };

   export interface RdfImportResult {
     proposalId: string;
     staged: number;   // triples staged
     changes: number;  // ceil(staged / 200)
     skolemised: number;
   }

   /** Parses, skolemises blank nodes, and stages EVERYTHING as proposal
    *  changes on one new branch. Writes no graph. */
   export async function importRdf(
     x: Executor,
     input: { filename: string; text: string; author: string },
   ): Promise<RdfImportResult>
   ```

   Body: pick the format from the extension (unknown extension is a refusal,
   not a guess), `parse(text, { format, base_iri: MAIN_GRAPH })`, map each
   quad term through `skolem.ts` when `termType === "BlankNode"`, map to
   `StagedTriple` (`{op: "add", s, p, o: {type, value, datatype?, lang?}}`),
   chunk by 200, `openProposal` once, `addProposalChange` per chunk with a
   note naming the file and chunk index. Named graphs inside the file are
   flattened to the default: an import is a proposal against main, not a
   graph-management operation.

2. **The route.** `POST /api/v1/import/rdf`, permission `graph:stage` in
   `ROUTE_PERMISSIONS` (`app/src/lib/auth/access.ts`), body
   `{filename, text}` capped at the existing upload limit, response
   `RdfImportResult`. Run `pnpm openapi:check` and commit the regenerated
   `app/public/openapi.json` in the same commit.

3. **The round-trip test.** Export the seeded graph with the existing
   exporter, feed the Turtle back through `importRdf`, and assert the staged
   triples equal the exported ones (as term sets, modulo skolem labels which
   the seed does not contain). This is the phase's exit condition from Part I
   §13: "Weave can read its own export".

4. **The documentation sweep.** One commit, docs only, three files:
   - `.SPEC.md` §6 rewritten to match what was built: named graphs as they
     exist (`urn:weave:graph:main`, `urn:weave:policy:{doc}`,
     `urn:weave:policy:workspace`, `urn:weave:graph:derived`, non-exported),
     the OWL 2 RL runner, SHACL via the real engine, and axioms and
     competency questions as core model objects. Delete every superseded
     sentence in the same diff (THE LAW).
   - `docs/standards/semantic-web.md` L81-84: replace the `weave:graph/...`
     IRI table with the `urn:weave:...` scheme the code uses. Code wins.
   - Same file, L116: delete the HermiT sentence and restate honestly: the
     ontology stays DL-shaped as authoring discipline; the reasoner
     implements OWL 2 RL entailment, sound but incomplete for DL.
   - Same file, L364-373: keep the ODRL prohibition and add one sentence:
     `may_i` is SHACL-based for exactly this reason.

### Acceptance criteria

- Importing the app's own Turtle export stages every triple and writes zero
  quads to any published or policy graph.
- A file with blank nodes imports; re-importing it produces identical staged
  IRIs (deterministic skolemisation).
- A 500-triple file yields one proposal with three changes.
- An unknown extension and unparseable content each return a problem+json
  refusal, not a 500.
- `grep -rn "weave:graph/" docs/ .SPEC.md` returns nothing.
- `pnpm openapi:check` passes.

### Tests

- `app/src/lib/import/rdf.test.ts`:
  `it("stages every parsed triple through one proposal and writes no graph")`,
  `it("skolemises blank nodes deterministically across two imports")`,
  `it("chunks into changes of at most 200 triples")`,
  `it("refuses an unknown extension by name")`,
  `it("round-trips the seed export as an equal term set")`.
- `app/src/app/api/v1/import/rdf/route.test.ts`:
  `it("requires graph:stage")`,
  `it("returns problem+json for unparseable turtle")`.

### Precedent pointers

- `app/src/lib/export/turtle.test.ts` and `index.test.ts`: the determinism
  test shapes to mirror for the round trip.
- `app/src/lib/store/import.ts` and `import.test.ts`: naming precedent; the
  new module is `lib/import/rdf.ts`, distinct on purpose (that one is the
  ingest review queue).
- `app/src/lib/ingest/extract.ts`: the "stage everything, apply nothing"
  module comment; copy its spirit into `rdf.ts`'s header.

### Non-goals

No SPARQL UPDATE import, no remote URL fetch (upload only), no named-graph
management, no DCAT (cut with Phase 7), no reasoning at import time, no OWL
profile validation. No importing directly into policy graphs: axioms arrive
through Phase 5's drafting path, not a file drop.

### Done when

`cd app && pnpm gate` green (paste verbatim), plus `pnpm test`, `pnpm crap`
(src touched), `pnpm e2e` (a route was added) and `pnpm openapi:check`. The doc
commit must also pass `pnpm prose`, since `.SPEC.md` and `docs/standards/` are
linted corpus.
