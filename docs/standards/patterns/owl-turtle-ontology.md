---
type: Pattern
title: "Semantic Web — OWL 2 DL Ontology (rdf)"
description: "A small BPMO-aligned OWL 2 DL fragment in Turtle: class, subClassOf, object + datatype properties."
tags: [standards, patterns, semantic-web, rdf]
timestamp: 2026-07-01
resource: docs/standards/patterns/semantic-web/owl-turtle-ontology.md
topic: semantic-web
stack: rdf
verification: "rdflib Turtle parse OK (syntax only; no CI reasoner enforces OWL 2 DL profile conformance — see docs/standards/semantic-web.md)"
---

# Semantic Web: OWL 2 DL Ontology (rdf)

**ADVISORY**: reference pattern. No command enforces this document.

A minimal OWL 2 DL fragment in Turtle (the canonical serialisation): a class, an
`rdfs:subClassOf`, an `owl:ObjectProperty` with `rdfs:domain`/`rdfs:range`, and an
`owl:DatatypeProperty`. Classes are `weave:PascalCase`, properties `weave:camelCase`. This is
BPMO-aligned framework, not populated taxonomy. `weave:Process` is one example kind. The
authoritative kind set comes from a `GET /api/ontology/types` route handler backed by the
Postgres-resident quad store, never hard-coded.

```turtle
@prefix rdf:   <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix rdfs:  <http://www.w3.org/2000/01/rdf-schema#> .
@prefix owl:   <http://www.w3.org/2002/07/owl#> .
@prefix skos:  <http://www.w3.org/2004/02/skos/core#> .
@prefix xsd:   <http://www.w3.org/2001/XMLSchema#> .
@prefix weave: <https://weave.io/ontology/> .

weave:BusinessBehaviourElement
    a owl:Class ;
    rdfs:label "Business Behaviour Element"@en ;
    rdfs:comment "Anything the business does over time."@en ;
    rdfs:subClassOf weave:BusinessElement .

# weave:Process is one BPMO kind. Its URI is simultaneously an owl:Class and a
# skos:Concept (blessed class/concept punning, decision B1) — structural model and
# business-glossary term share identity and can never drift apart.
weave:Process
    a owl:Class, skos:Concept ;
    rdfs:label "Process"@en ;
    rdfs:comment "A repeatable sequence of activities that produces business value."@en ;
    rdfs:subClassOf weave:BusinessBehaviourElement ;
    skos:prefLabel "Process"@en ;
    skos:definition "A repeatable sequence of activities that produces business value."@en ;
    skos:inScheme weave:BusinessGlossaryScheme ;
    skos:exactMatch <http://www.opengroup.org/xsd/archimate3/archimate#BusinessProcess> .

weave:Actor
    a owl:Class ;
    rdfs:label "Actor"@en ;
    rdfs:subClassOf weave:BusinessElement .

weave:performedBy
    a owl:ObjectProperty ;
    rdfs:label "performed by"@en ;
    rdfs:comment "Links a process to the actor that carries it out."@en ;
    rdfs:domain weave:Process ;
    rdfs:range weave:Actor ;
    owl:inverseOf weave:performs .

# OWL 2 DL requires a declaration axiom for every entity, so the inverse
# property is declared explicitly rather than left implicit via owl:inverseOf.
weave:performs
    a owl:ObjectProperty ;
    rdfs:label "performs"@en ;
    rdfs:comment "Links an actor to the process it carries out."@en ;
    rdfs:domain weave:Actor ;
    rdfs:range weave:Process .

weave:processCode
    a owl:DatatypeProperty, owl:FunctionalProperty ;
    rdfs:label "process code"@en ;
    rdfs:comment "Stable business identifier, e.g. PRC-0042."@en ;
    rdfs:domain weave:Process ;
    rdfs:range xsd:string .
```

**Why.** OWL 2 DL is the profile that supports complete, decidable reasoning. Concrete
`rdfs:domain`/`rdfs:range` (never `owl:Thing`) keep inference sharp. Object properties relate
individuals. Datatype properties relate an individual to a literal. Keeping them distinct is a
DL requirement.

The class/concept punning (decision B1) gives the structural class and its
glossary term one identity, so an OWL axiom and its SKOS definition are always about the same
resource. The SHACL gate runs `inference='none'` precisely so this punning never forces the
reasoner toward OWL Full during validation. SKOS `skos:exactMatch` records ArchiMate 3
alignment without an `owl:equivalentClass` across notations.

**Security.** An ontology is a trusted-framework artifact, not user input. Humans author and review it.
No request supplies it. Client extensions and instances enter through the ontology
store's write path (in-process `oxigraph`, quads persisted in Postgres, with PROV-O and SHACL
validation), never by editing the shipped upper ontology. Generated code that bakes
domain-specific classes into the shipped ontology violates the framework-not-taxonomy
rule.

**Anti-patterns.**

- Mixing `rdfs:Class` and `owl:Class` for the same resource, or using `owl:Thing`/`owl:Nothing`
  as domain/range: this tips the ontology into OWL Full and weakens reasoning.
- Class/individual punning (one IRI as both `owl:Class` and `owl:NamedIndividual`). OWL 2 DL
  _permits_ this (it does not tip to OWL Full), but as a house convention we do not use
  it: it blurs whether an IRI denotes a type or a thing. This is a house rule, not a W3C
  constraint, and is distinct from the blessed class/concept identity above.
- Checking in N-Triples or RDF/XML as the primary source: Turtle is canonical.
- Hard-coding "8" / "13" / "14" kinds anywhere. Resolve the kind set from the
  `GET /api/ontology/types` route handler.
- Trusting a bare `rdflib`/parser call as an OWL 2 DL check: it verifies **syntax only**.
  No CI reasoner checks profile conformance or consistency. DL-shape stays an authoring
  discipline only (`docs/standards/semantic-web.md`).
