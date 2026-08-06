---
type: Standard
title: Semantic Web Standards
description: "OWL/SHACL/SPARQL/PROV conventions for the ontology and graph layer."
tags: [standards, semantic-web, rdf]
timestamp: 2026-07-31T00:00:00Z
resource: docs/standards/semantic-web.md
---

# Semantic Web Standards

**ADVISORY**: whole document. Semantic-web modelling guidance. The product ships an on-demand derivation reasoner (`app/src/lib/reason/`, `.SPEC.md` section 10). No reasoner or ontology check runs in CI. The CI-reasoning steps described below are design intent, not wired gates.

The ontology layer builds on the full W3C semantic web stack: RDF/OWL 2 DL,
SHACL, SPARQL 1.1, SKOS, and PROV-O, held as quads in Postgres and queried through the
in-process `oxigraph` library. These conventions ensure the graph stays
parseable, valid, and portable across tools.

The product ships a process-centric, ArchiMate-3-aligned **BPMO upper-ontology framework**, not a
populated business taxonomy. Clients build their own domain vocabulary and instances on top of
it ("the platform provides the grammar, the company writes the sentences"). The shipped
framework is:

- **~13 structural kinds** with `weave:Process` at the centre: `weave:Process`,
  `weave:Activity`, `weave:Event`, `weave:DataAsset`, `weave:Field`, `weave:System`,
  `weave:Service`, `weave:BusinessCapability`, `weave:BusinessDomain`, `weave:Policy`,
  `weave:Goal`, `weave:Actor`, `weave:Concept`, `weave:Class`.
- **The relationship types** connecting those kinds (`performedBy`, `consumes`, `produces`,
  `runsOn`, `realizes`, `governedBy`, …), drawn from the ArchiMate-3 relationship grammar.
  The backend registers the canonical set and serves it via `GET /api/ontology/types`.
  Treat that endpoint, not this list, as authoritative for the exact set.
- **W3C scaffolding:** SHACL shapes, PROV-O provenance, and SKOS concept-scheme structure.

Do **not** ship or assume populated client taxonomy terms in the upper ontology. The standard
enforces the framework, the constraints, and the AI-assisted authoring layer, not
a vocabulary the client must fight. Generated code that hard-codes domain-specific classes into
the shipped ontology violates this standard.

## Turtle serialisation

Turtle is the canonical serialisation. Never check in N-Triples or RDF/XML
as primary source files.

**IRI/prefix declarations at the top:**

```turtle
@prefix rdf:   <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs:  <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl:   <http://www.w3.org/2002/07/owl#> .
@prefix sh:    <http://www.w3.org/ns/shacl#> .
@prefix skos:  <http://www.w3.org/2004/02/skos/core#> .
@prefix prov:  <http://www.w3.org/ns/prov#> .
@prefix xsd:   <http://www.w3.org/2001/XMLSchema#> .
@prefix weave: <https://weave.io/ontology/> .
@prefix ex:    <https://weave.io/instances/> .
```

**Formatting rules:**

- 2-space indent inside predicate-object lists.
- One predicate per line when a subject has multiple predicates.
- Align the first object after the predicate. Continuation objects indent 2 beyond the predicate.
- Blank line between top-level subject blocks.

```turtle
weave:BusinessActor
    a owl:Class ;
    rdfs:label "Business Actor"@en ;
    rdfs:comment "A person, role, or organisation that performs business behaviour."@en ;
    rdfs:subClassOf weave:ActiveStructureElement ;
    skos:exactMatch <http://www.opengroup.org/xsd/archimate3/archimate#BusinessActor> .
```

## IRI naming

| Kind                               | Pattern                   | Example                          |
| ---------------------------------- | ------------------------- | -------------------------------- |
| Ontology class                     | `weave:PascalCase`        | `weave:BusinessActor`            |
| Object property                    | `weave:camelCase`         | `weave:assignedTo`               |
| Datatype property                  | `weave:camelCase`         | `weave:label`                    |
| Named graph (main)                 | `urn:weave:graph:main`    | `urn:weave:graph:main`           |
| Named graph (branch)               | `urn:weave:branch:{ulid}` | `urn:weave:branch:01H...`        |
| Named graph (policy, per document) | `urn:weave:policy:{doc}`  | `urn:weave:policy:hand-authored` |
| Named graph (derived facts)        | `urn:weave:graph:derived` | `urn:weave:graph:derived`        |
| Named graph (provenance)           | `urn:weave:graph:prov`    | `urn:weave:graph:prov`           |
| Curated vocabulary term            | `weave:vocab/slug`        | `weave:vocab/billing-process`    |
| Runtime instance                   | UUID IRI                  | `ex:e4b1a2f0-...`                |

Never abbreviate IRIs with `[]` blank nodes for an entity referenced more
than once. Use blank nodes only for structurally anonymous
shapes (e.g. SHACL constraints that are never reused).

Store absolute IRIs, not curies, in triples. The store keeps no record of which
prefix a term used at write time, so a reader cannot expand a curie back
(`app/src/lib/shacl/render.ts`).

## Canvas and legend presentation are not graph content

Colour, shape, and canvas position count as UI presentation. The store keeps them as
a SHACL row, not graph triples (`app/src/lib/store/types.ts`, `putPresentation`). Do
not treat them as ontology facts when you query or reason over the graph.

## OWL 2 DL

The ontology targets **OWL 2 DL**, the profile that supports complete reasoning with
guaranteed decidability. Avoid constructs that tip into OWL Full:

**Allowed:**

```turtle
weave:assignedTo
    a owl:ObjectProperty ;
    rdfs:domain weave:BusinessRole ;
    rdfs:range weave:BusinessActor ;
    owl:inverseOf weave:performs .
```

**Avoid:**

| Pattern                                                                          | Why                                                                   |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Using `rdfs:Class` and `owl:Class` interchangeably                               | Mixing metaclasses tips to OWL Full                                   |
| `owl:Thing` / `owl:Nothing` as domain/range                                      | Weakens reasoning. Be specific                                        |
| Class/individual punning (one IRI as both `owl:Class` and `owl:NamedIndividual`) | Not used here. Distinct from the blessed class/concept identity below |
| Role-chain axioms combined with universal restrictions on the same property      | Can breach DL decidability                                            |

The ontology stays DL-shaped as authoring discipline. No CI reasoner enforces
it. The reasoner Weave ships (`app/src/lib/reason/`) implements OWL 2 RL
entailment over the ontology, not DL classification: sound but incomplete for
DL. Nothing runs HermiT or any other DL reasoner in CI.

### Class + concept identity (blessed punning pattern)

A single URI is **simultaneously** an `owl:Class` and a `skos:Concept`. The structural
class and its business-glossary term are one resource, never two linked URIs. This is a
deliberate, documented form of OWL 2 punning: the business vocabulary and the structural model
can never drift out of sync because they share identity.

```turtle
weave:ContractualObligation
    a owl:Class, skos:Concept ;
    rdfs:label "Contractual Obligation"@en ;
    rdfs:subClassOf weave:BusinessElement ;
    skos:prefLabel "Contractual Obligation"@en ;
    skos:definition "A duty a party owes under a contract."@en ;
    skos:inScheme weave:BusinessGlossaryScheme .
```

**Rules:**

- Do **not** introduce a separate linking property (no `weave:denotes`, no `owl:equivalentClass`
  between two URIs). The two types live on one subject.
- **Scope: structural classes only.** This rule governs the identity of a _class_ and the
  glossary term that names that class. It does **not** govern the relationship between a
  glossary concept and an _individual_, which is a different relation with a different
  cardinality, covered below.
- Because the same URI carries both `owl:Class` semantics and `skos:Concept` annotations,
  DL-completeness is **not** load-bearing here. **SHACL validation runs with `inference='none'`**
  so the class/concept punning never forces the reasoner into OWL Full during
  validation. Reasoning (consistency, inference materialisation) is a separate publish-time step
  (see _Versioned named graphs_), not part of the SHACL gate.
- Testable: a reconciliation query for a term (e.g. "show everything about `ContractualObligation`")
  must return both its OWL axioms and its SKOS annotations from the one URI. A query that assumes
  two distinct URIs must return empty.
- Testable: the SHACL validator must run with inference disabled. Grep the validation
  call site for `inference='none'` (or the validator's equivalent flag). `inference='rdfs'`/`'owl'`
  on the SHACL gate violates this standard.

### Concept → individual is a link, not identity (`weave:describes`)

`weave:describes` annotates a business-glossary concept onto the _instances_ it
describes. It is a property between two URIs, and that is correct rather than a
lapse from the punning pattern above.

```turtle
bellbird:term/cash-up
    a skos:Concept ;
    skos:prefLabel "Cash-up"@en ;
    skos:definition "Counting the till and reconciling takings at close."@en ;
    skos:inScheme bellbird:BusinessGlossaryScheme ;
    weave:describes bellbird:process/end-of-day-reconciliation ,
                    bellbird:component/square-pos .
```

**Why this does not violate the punning rule.** Punning asserts _identity_: one
resource, two types. Identity is one-to-one and total. The concept→individual relation is
neither. In the shipped Bellbird dataset "Cash-up" describes **two** entities and "Crema"
describes **none**.

A term and an entity cannot be the same resource when one term covers
two entities. A term with no entity would have nothing to be identical to. Collapsing
the URIs is not a stricter reading of the standard, it is an unsatisfiable one.

**Rules:**

- `weave:describes` links a `skos:Concept` to one or more individuals. Never to a class:
  a class's glossary term is the class (punning), so a `weave:describes` whose object is an
  `owl:Class` is a modelling error, not a shortcut.
- Concepts carry `skos:inScheme`. The shipped meta-model's kinds are in
  `weave:MetaModelScheme`. A client's business vocabulary gets its own scheme
  (`bellbird:BusinessGlossaryScheme` in the seeded dataset). The scheme is what keeps the
  two vocabularies distinguishable now that a kind is a `skos:Concept` too.
- Testable: `weave:Dataset` returns both its OWL axioms and its SKOS annotations from the
  one URI (punning, structural class). `bellbird:term/cash-up` returns two
  `weave:describes` objects (link, individuals). A query that assumes either pattern holds
  everywhere returns the wrong answer for the other.

## SHACL shapes

SHACL is the primary mechanism for:

- Validating user-provided graph edits
- Driving the UI form structure (shape-to-form generation)
- Gating what is "complete" enough to build downstream artefacts from

**Structure:**

```turtle
weave:BusinessActorShape
    a sh:NodeShape ;
    sh:targetClass weave:BusinessActor ;
    sh:property [
        sh:path weave:label ;
        sh:datatype xsd:string ;
        sh:minCount 1 ;
        sh:maxCount 1 ;
        sh:maxLength 255 ;
        sh:severity sh:Violation ;
        sh:message "Every BusinessActor must have exactly one label."@en ;
    ] ;
    sh:property [
        sh:path weave:description ;
        sh:datatype xsd:string ;
        sh:maxCount 1 ;
        sh:severity sh:Warning ;
    ] .
```

**Severity levels:**

| Level          | When to use                                                           |
| -------------- | --------------------------------------------------------------------- |
| `sh:Violation` | Hard constraint. The entity is invalid without it. Blocks save.       |
| `sh:Warning`   | Best practice. The entity is incomplete but saveable. Surfaced in UI. |
| `sh:Info`      | Hint / suggestion. Surfaced as a nudge, never blocks.                 |

**Principles:**

- **A shape's `sh:path` must occur at least once in the graph it targets.** A shape whose
  predicate nobody asserts can neither pass nor fail: min-count fails every focus node for
  a reason that has nothing to do with the focus node, has-value does the same, and both
  produce reports that look like findings and are not. This is not hypothetical: the
  seeded shapes and the seeded model once shared no vocabulary at all, so the governance
  layer ran green while checking nothing. Testable: every report carries an
  `applicable: boolean | null` field (`app/src/lib/shacl/applicability.ts`):
  `false` when the shape has no targets or its path never occurs, `true` when
  it does, `null` for a path this engine cannot resolve to a single predicate
  (a sequence, alternative, or `sh:zeroOrMorePath`). `applicability.test.ts`
  is the CI guard: every seeded axiom must report `applicable: true`. A
  validator that reports conformance for a shape with `applicable: false`
  violates this standard.
- One `sh:NodeShape` per class. Do not scatter constraints across multiple shapes.
- Reuse `sh:PropertyShape` nodes (give them IRIs) when the same constraint appears on multiple classes.
- Keep OWL axioms (subclassing, domain/range) in the ontology. Keep cardinalities and data constraints in SHACL. Do not duplicate in both.

## SPARQL

**Named query files.** Complex queries live in `queries/*.sparql`, not as inline string
literals. Load them at startup:

```ts
const FIND_BY_TYPE = await readFile(
  path.join(__dirname, "queries", "find_by_type.sparql"),
  "utf-8",
);
```

**Parameterise with VALUES, not string concatenation:**

```sparql
# Good — type_uri is injected as a VALUES binding
SELECT ?subject ?label WHERE {
  VALUES ?type { <TYPE_PLACEHOLDER> }
  ?subject a ?type ;
           weave:label ?label .
}
```

Replace `<TYPE_PLACEHOLDER>` via string substitution only for IRIs validated
against a whitelist. Never interpolate user-supplied strings directly into SPARQL.

**Naming convention for query files:**

```
queries/
├── find_entities_by_type.sparql
├── find_relationships.sparql
└── validate_shape.sparql
```

**SPARQL Update:** Only via the service layer (an `OntologyStore`-style module), never
directly from route handlers. Each update must produce a corresponding PROV-O
activity record.

## SKOS (vocabulary / concept management)

SKOS provides the human-readable vocabulary layer above the OWL ontology.

```turtle
weave:BillingProcess
    a skos:Concept ;
    skos:prefLabel "Billing Process"@en ;
    skos:altLabel "Invoicing Process"@en ;
    skos:definition "The set of activities that create, send, and track customer invoices."@en ;
    skos:broader weave:FinanceProcess ;
    skos:inScheme weave:BusinessProcessScheme ;
    skos:exactMatch <http://purl.org/vocab/aiiso/schema#Process> .
```

**Rules:**

- One `skos:prefLabel` per language per concept.
- `skos:altLabel` for synonyms and abbreviations. Do not create duplicate concepts.
- `skos:broader` / `skos:narrower` are vocabulary hierarchy, not ontological subclassing. If something is both, link with `skos:exactMatch` to the OWL class separately.
- Use `skos:exactMatch` for confirmed cross-vocabulary equivalence. Use `skos:closeMatch` when approximate.

## PROV-O (provenance)

Every write to the graph must produce a provenance record. The mechanism is the proposal
grammar, and a merge appends its activity in the same transaction as the quads.

Three writers reach `urn:weave:graph:main` directly, and `.semgrep/weave.yml` enforces
that the list stays exactly three: the proposal merge (`store/merge.ts`), glossary term
drafting (`store/glossary.ts`), and type creation (`store/types.ts`). The last two have
no draft state to merge from, so the seat holds the line instead. Anything else that
wants to write the published graph routes through a proposal. Type creation does not
yet append a provenance row, which is a known gap recorded in `audit-immutability.md`.

```turtle
ex:activity/a1b2c3
    a prov:Activity ;
    prov:startedAtTime "2026-06-26T10:00:00Z"^^xsd:dateTime ;
    prov:endedAtTime   "2026-06-26T10:00:01Z"^^xsd:dateTime ;
    prov:wasAssociatedWith ex:agent/user-42 ;
    rdfs:label "Create entity weave:BillingProcess"@en .

ex:entity/billing-process
    a prov:Entity ;
    prov:wasGeneratedBy ex:activity/a1b2c3 .
```

Provenance triples live in a dedicated named graph (`urn:weave:graph:prov`), never
mixed into the primary data graph. See [`audit-immutability.md`](audit-immutability.md) for
how this feeds the append-only provenance table.

## Versioned named graphs

**Built today: one mutable graph, and versions are cuts in its log.** Every quad lives
in `urn:weave:graph:main` (`app/src/lib/store/triples.ts`). A branch under
`urn:weave:branch:{ulid}` holds a proposal's delta until merge replays it into main.
Projected provenance lives in `urn:weave:graph:prov`.

Publishing mints a `model_version` row, moves the `is_current` flag, and records
`change_log_version`: the head of the append-only `change_log` at that instant
(`app/migrations/0031_version_watermark.sql`). That watermark is what makes a past
state readable. `app/src/lib/store/history.ts` reconstructs it by walking the log back
from the present, so "the graph as it stood at v14" is a query, and the export tarball
for a version carries that version's triples rather than today's.

**Replay, not copy.** There is no snapshot graph per version and there must not be one.
Every quad that reaches any graph goes through `addQuads`/`removeQuads`
(`app/src/lib/db/quads.ts`), which write the quad and its `change_log` row in one
statement, so the history is already recorded in full. Copying the model on every
publish would duplicate it, mint a graph term every reader would have to learn, and
hand the oxigraph projector a fresh copy each time, to buy a read that is rare. The
0031 header argues it at length.

**Still not built.** A mutable draft graph distinct from main, a per-version graph of
inferred facts, and `?version=<iri|semver|latest>` resolution with a 404 for an unknown
version. History leaves derived facts out on purpose: the reasoner writes to
`urn:weave:graph:derived`, and re-running it over a past state gives that state's
inference, so nothing stores it beside the triples.

A derivation reasoner exists (`app/src/lib/reason/`, `.SPEC.md` section 10). It
forward-chains monotone CONSTRUCT rules and OWL 2 RL builtins to a naive
fixpoint, capped at 12 iterations and 20,000 derived facts. Each run loads the
whole graph into an in-process oxigraph WASM store and writes to one graph,
`urn:weave:graph:derived`, never to a per-version inferred graph. No surface
may claim a consistency check ran, because none runs (P6 decisions).

## Data classification & sensitive-data handling

ODRL policy enforcement is **not** in scope. Instead, **SHACL constraints plus
data-classification properties** on data assets express PII and sensitive-data handling.
The `may_i` merge-gate tool (`app/src/lib/tools/registry.ts`) is SHACL-based for exactly
this reason: no `odrl:` triples anywhere in the model. The published MCP surface holds that
tool back (2026-08-07, nothing consumes it), so a caller reaches it through
`WEAVE_TOOLS_EXTRA`. The merge gate it mirrors still runs at merge time regardless.

- Classify data assets with a `weave:dataClassification` property whose object is one of a
  closed `skos:Concept` set (e.g. `Public`, `Internal`, `Restricted`, `SensitivePersonalData`).
- Enforce coverage with SHACL: a `DataAsset` classified sensitive with no governance coverage
  must raise an `sh:Violation`. Testable: a sensitive-classified data asset
  missing required governance triples fails the SHACL gate.
- Do **not** author `odrl:` triples or assume an ODRL runtime. Generated code that depends
  on ODRL policy evaluation violates this standard.

## ArchiMate alignment

The upper-ontology framework (see the intro) stands on ArchiMate 3. This is a layer
mapping, orthogonal to the ~13 structural kinds, which classify _what_ an entity is. The
ArchiMate layer classifies _which architectural plane_ it sits on. The mapping is:

| ArchiMate Layer | Weave OWL namespace        |
| --------------- | -------------------------- |
| Strategy        | `weave:StrategyElement`    |
| Business        | `weave:BusinessElement`    |
| Application     | `weave:ApplicationElement` |
| Technology      | `weave:TechnologyElement`  |
| Physical        | `weave:PhysicalElement`    |
| Motivation      | `weave:MotivationElement`  |

Cross-notation alignment uses `skos:exactMatch` (confirmed equivalent) or
`skos:closeMatch` (approximate). Do not add `owl:equivalentClass` across
notation namespaces without a documented reasoning justification.
