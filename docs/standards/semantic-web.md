---
type: Standard
title: Semantic Web Standards
description: "OWL/SHACL/SPARQL/PROV conventions for the ontology and graph layer."
tags: [standards, semantic-web, rdf]
timestamp: 2026-06-30T00:00:00Z
resource: docs/standards/semantic-web.md
---

# Semantic Web Standards

**ADVISORY** — whole document. Semantic-web modelling guidance; no reasoner or ontology check runs in CI today. The CI-reasoning steps described below are design intent, not wired gates.

The ontology layer is built on the full W3C semantic web stack: RDF/OWL 2 DL,
SHACL, SPARQL 1.1, SKOS, and PROV-O, held as quads in Postgres and queried through the
in-process `oxigraph` library. These conventions ensure the graph stays
parseable, valid, and portable across tools.

The product ships a process-centric, ArchiMate-3-aligned **BPMO upper-ontology framework** — not a
populated business taxonomy. Clients build their own domain vocabulary and instances on top of
it ("the platform provides the grammar; the company writes the sentences"). The shipped
framework is:

- **~13 structural kinds** with `weave:Process` at the centre: `weave:Process`,
  `weave:Activity`, `weave:Event`, `weave:DataAsset`, `weave:Field`, `weave:System`,
  `weave:Service`, `weave:BusinessCapability`, `weave:BusinessDomain`, `weave:Policy`,
  `weave:Goal`, `weave:Actor`, `weave:Concept`, `weave:Class`.
- **The relationship types** connecting those kinds (`performedBy`, `consumes`, `produces`,
  `runsOn`, `realizes`, `governedBy`, …), drawn from the ArchiMate-3 relationship grammar.
  The canonical set is registered by the backend and served via `GET /api/ontology/types` —
  treat that endpoint, not this list, as authoritative for the exact set.
- **W3C scaffolding:** SHACL shapes, PROV-O provenance, and SKOS concept-scheme structure.

Do **not** ship or assume populated client taxonomy terms in the upper ontology. The standard
enforces the framework, the constraints, and the AI-assisted authoring layer — not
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
- Align the first object after the predicate; continuation objects indent 2 beyond the predicate.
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

| Kind                                | Pattern                         | Example                       |
| ----------------------------------- | ------------------------------- | ----------------------------- |
| Ontology class                      | `weave:PascalCase`              | `weave:BusinessActor`         |
| Object property                     | `weave:camelCase`               | `weave:assignedTo`            |
| Datatype property                   | `weave:camelCase`               | `weave:label`                 |
| Named graph (draft)                 | `weave:graph/draft`             | `weave:graph/draft`           |
| Named graph (published version)     | `weave:graph/<semver>`          | `weave:graph/v1.2.0`          |
| Named graph (inferred, per version) | `weave:graph/<semver>/inferred` | `weave:graph/v1.2.0/inferred` |
| Named graph (provenance)            | `weave:graph/prov`              | `weave:graph/prov`            |
| Curated vocabulary term             | `weave:vocab/slug`              | `weave:vocab/billing-process` |
| Runtime instance                    | UUID IRI                        | `ex:e4b1a2f0-...`             |

Never abbreviate IRIs with `[]` blank nodes for entities that need to be
referenced more than once. Use blank nodes only for structurally anonymous
shapes (e.g. SHACL constraints that are never reused).

## OWL 2 DL

The ontology targets **OWL 2 DL** — the profile that supports complete reasoning with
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
| `owl:Thing` / `owl:Nothing` as domain/range                                      | Weakens reasoning; be specific                                        |
| Class/individual punning (one IRI as both `owl:Class` and `owl:NamedIndividual`) | Not used here; distinct from the blessed class/concept identity below |
| Role-chain axioms combined with universal restrictions on the same property      | Can breach DL decidability                                            |

Run `owl-api-tools` or `HermiT` reasoning in CI to verify the ontology stays within DL.

### Class + concept identity (blessed punning pattern)

A single URI is **simultaneously** an `owl:Class` and a `skos:Concept` — the structural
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
  cardinality and is covered below.
- Because the same URI carries both `owl:Class` semantics and `skos:Concept` annotations,
  DL-completeness is **not** load-bearing here. **SHACL validation runs with `inference='none'`**
  so the class/concept punning never forces the reasoner into OWL Full during
  validation. Reasoning (consistency, inference materialisation) is a separate publish-time step
  (see _Versioned named graphs_), not part of the SHACL gate.
- Testable: a reconciliation query for a term (e.g. "show everything about `ContractualObligation`")
  must return both its OWL axioms and its SKOS annotations from the one URI; a query that assumes
  two distinct URIs must return empty.
- Testable: the SHACL validator must be invoked with inference disabled — grep the validation
  call site for `inference='none'` (or the validator's equivalent flag); `inference='rdfs'`/`'owl'`
  on the SHACL gate is a violation of this standard.

### Concept → individual is a link, not identity (`weave:describes`)

A business-glossary concept that describes _instances_ is annotated onto them with
`weave:describes`. It is a property between two URIs, and that is correct rather than a
lapse from the punning pattern above.

```turtle
bellbird:term/cash-up
    a skos:Concept ;
    skos:prefLabel "Cash-up"@en ;
    skos:definition "Counting the till and reconciling takings at close."@en ;
    skos:inScheme bellbird:BusinessGlossaryScheme ;
    weave:describes bellbird:subprocess/end-of-day-reconciliation ,
                    bellbird:component/square-pos .
```

**Why this is not a violation of the punning rule.** Punning asserts _identity_: one
resource, two types. Identity is one-to-one and total. The concept→individual relation is
neither. In the shipped Bellbird dataset "Cash-up" describes **two** entities and "Crema"
describes **none** — a term and an entity cannot be the same resource when one term covers
two entities, and a term with no entity would have nothing to be identical to. Collapsing
the URIs is not a stricter reading of the standard, it is an unsatisfiable one.

**Rules:**

- `weave:describes` links a `skos:Concept` to one or more individuals. Never to a class:
  a class's glossary term is the class (punning), so a `weave:describes` whose object is an
  `owl:Class` is a modelling error, not a shortcut.
- Concepts carry `skos:inScheme`. The shipped meta-model's kinds are in
  `weave:MetaModelScheme`; a client's business vocabulary gets its own scheme
  (`bellbird:BusinessGlossaryScheme` in the seeded dataset). The scheme is what keeps the
  two vocabularies distinguishable now that a kind is a `skos:Concept` too.
- Testable: `weave:Dataset` returns both its OWL axioms and its SKOS annotations from the
  one URI (punning, structural class); `bellbird:term/cash-up` returns two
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

| Level          | When to use                                                            |
| -------------- | ---------------------------------------------------------------------- |
| `sh:Violation` | Hard constraint — the entity is invalid without it. Blocks save.       |
| `sh:Warning`   | Best practice — the entity is incomplete but saveable. Surfaced in UI. |
| `sh:Info`      | Hint / suggestion — surfaced as a nudge, never blocks.                 |

**Principles:**

- **A shape's `sh:path` must occur at least once in the graph it targets.** A shape whose
  predicate nobody asserts can neither pass nor fail: min-count fails every focus node for
  a reason that has nothing to do with the focus node, has-value does the same, and both
  produce reports that look like findings and are not. This is not hypothetical — the
  seeded shapes and the seeded model once shared no vocabulary at all, so the governance
  layer ran green while checking nothing. Testable: the validator throws on a
  zero-occurrence path (`assertPathOccurs` in `app/src/lib/shacl/validate.ts`); a validator
  that reports conformance for such a shape is a violation of this standard.
- One `sh:NodeShape` per class. Do not scatter constraints across multiple shapes.
- Reuse `sh:PropertyShape` nodes (give them IRIs) when the same constraint appears on multiple classes.
- Keep OWL axioms (subclassing, domain/range) in the ontology; keep cardinalities and data constraints in SHACL. Do not duplicate in both.

## SPARQL

**Named query files.** Complex queries live in `queries/*.sparql` — not as inline string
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

SKOS is used for the human-readable vocabulary layer above the OWL ontology.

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
- `skos:altLabel` for synonyms and abbreviations — do not create duplicate concepts.
- `skos:broader` / `skos:narrower` are vocabulary hierarchy, not ontological subclassing. If something is both, link with `skos:exactMatch` to the OWL class separately.
- Use `skos:exactMatch` for confirmed cross-vocabulary equivalence; `skos:closeMatch` when approximate.

## PROV-O (provenance)

Every write to the graph must produce a provenance record. The mechanism is the proposal
grammar: nothing writes to the published graph outside the merge path, and a merge appends
its activity in the same transaction as the quads. Do not write triples anywhere else.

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

Provenance triples live in a dedicated named graph (`weave:graph/prov`) — never
mixed into the primary data graph. See [`audit-immutability.md`](audit-immutability.md) for
how this feeds the append-only provenance table.

## Versioned named graphs

The graph is partitioned into named graphs by lifecycle state. Editing happens in a draft;
publishing snapshots the draft into an immutable, version-named graph.

**Graph naming:**

| Graph                  | IRI pattern                     | Mutable?    | Holds                                               |
| ---------------------- | ------------------------------- | ----------- | --------------------------------------------------- |
| Draft                  | `weave:graph/draft`             | Yes         | The single working graph; all edits land here first |
| Published version      | `weave:graph/<semver>`          | **No**      | A point-in-time snapshot, e.g. `weave:graph/v1.2.0` |
| Inferred (per version) | `weave:graph/<semver>/inferred` | **No**      | Materialised inferences for that one version        |
| Provenance             | `weave:graph/prov`              | Append-only | PROV-O activity/entity records                      |

**Rules — each is testable and gates generated code:**

- **Published graphs are immutable.** Publishing snapshots the draft into a new
  `weave:graph/<semver>` and never alters an existing published graph. Testable:
  after publishing a later version, every prior `weave:graph/<semver>` is **byte-identical**
  to its pre-publish state. A code path that writes triples into an existing published version
  graph is a violation.
- **Draft isolation.** Edits target `weave:graph/draft` only (or `target: "draft"` in the
  write-apply payload). No write ever lands directly in a published
  or inferred graph. A draft is never readable through a pinned `?version=<semver>` query.
- **Inference materialises at publish, per version (when materialisation is enabled).** When
  OWL inference is materialised, it runs **at publish time** (not per-commit) and writes into
  that version's `weave:graph/<semver>/inferred` graph, with inferred triples labelled as
  inferred, not asserted. Testable (version isolation): a pinned read of
  `v1.2.0` never returns an inferred triple produced for `v1.3.0`. A conformant deployment
  **may** run a consistency check without full materialisation, in which
  case the inferred graph can remain empty; do not assert "the inferred graph is always populated
  after publish" as a hard rule.
- **Reasoner-timeout blocks publish.** If inference exceeds the reasoner budget (default 30 s,
  tunable per workspace), publish **fails** with a reasoner-timeout error and commits **no
  partial inferred graph**. A publish never ships unchecked: a reasoner-unavailable or timed-out
  publish is rejected, leaving prior published versions and the draft intact. Testable: after a
  forced reasoner timeout, no new `weave:graph/<semver>` and no `weave:graph/<semver>/inferred`
  exist.
- **`?version=` resolves to a named graph.** `GET /api/sparql?version=<iri|semver|latest>`
  binds the query's default graph to the matching `weave:graph/<semver>`.
  `version=latest` resolves to the **newest published version** — testable:
  after publishing `v1.3.0`, `latest` resolves to `weave:graph/v1.3.0`, and downstream
  consumers auto-track `latest` unless they pin a specific version IRI.
- **Unknown version → 404.** A `?version=` naming a graph that does not exist returns `404`,
  never a silent fall-through to draft or latest.

## Data classification & sensitive-data handling

ODRL policy enforcement is **not** in scope. Instead, PII and sensitive-data handling is
expressed with **SHACL constraints plus data-classification properties** on data assets.

- Classify data assets with a `weave:dataClassification` property whose object is one of a
  closed `skos:Concept` set (e.g. `Public`, `Internal`, `Restricted`, `SensitivePersonalData`).
- Enforce coverage with SHACL: a `DataAsset` classified sensitive with no governance coverage
  must raise an `sh:Violation`. Testable: a sensitive-classified data asset
  missing required governance triples fails the SHACL gate.
- Do **not** author `odrl:` triples or assume an ODRL runtime. Generated code that depends
  on ODRL policy evaluation violates this standard.

## ArchiMate alignment

The upper-ontology framework (see the intro) is grounded in ArchiMate 3. This is a layer
mapping — orthogonal to the ~13 structural kinds, which classify _what_ an entity is; the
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
