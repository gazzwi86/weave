---
type: Pattern
title: "Semantic Web — SPARQL Query & Update (rdf)"
description: "SPARQL 1.1 SELECT, CONSTRUCT and INSERT/DELETE UPDATE with injection-safe VALUES binding."
tags: [standards, patterns, semantic-web, rdf]
timestamp: 2026-07-01
resource: docs/standards/patterns/semantic-web/sparql-query-update.md
topic: semantic-web
stack: rdf
verification: "rdflib prepareQuery OK for SELECT and CONSTRUCT; rdflib Dataset().update parses and applies the DELETE/INSERT (draft label rewritten as asserted)"
---

# Semantic Web: SPARQL Query & Update (rdf)

**ADVISORY**: reference pattern. No command enforces this document.

SPARQL 1.1 against the RDF store: quads persisted in Postgres, served through the in-process
`oxigraph` npm package (loaded into memory at app boot, the same store in every environment,
not a dev/test-only substitute). Read with `SELECT` (tabular) and `CONSTRUCT` (subgraph
projection). Mutate the draft graph with a single `DELETE`/`INSERT`/`WHERE` UPDATE.
Caller-supplied values enter **only** through `VALUES` bindings: never via string
interpolation.

**SELECT**: instances of a caller-chosen kind, with labels. The service layer binds `?kind`
through the `VALUES` clause, so the request never touches the query text:

```sparql
PREFIX weave: <https://weave.io/ontology/>
PREFIX rdfs:  <http://www.w3.org/2000/01/rdf-schema#>

SELECT ?process ?label WHERE {
  VALUES ?kind { weave:Process }
  ?process a ?kind ;
           weave:label ?label .
}
ORDER BY ?label
LIMIT 500
```

**CONSTRUCT**: project a process and its performing actors into a small subgraph for the
explorer:

```sparql
PREFIX weave: <https://weave.io/ontology/>
PREFIX rdf:   <http://www.w3.org/1999/02/22-rdf-syntax-ns#>
PREFIX rdfs:  <http://www.w3.org/2000/01/rdf-schema#>

CONSTRUCT {
  ?process a weave:Process ;
           weave:label ?label ;
           weave:performedBy ?actor .
  ?actor a weave:Actor ;
         weave:label ?actorLabel .
}
WHERE {
  VALUES ?process { <https://weave.io/instances/process-invoicing> }
  ?process a weave:Process ;
           weave:label ?label ;
           weave:performedBy ?actor .
  ?actor weave:label ?actorLabel .
}
```

**UPDATE**: rename a process. Every quad lives in the single named graph
`urn:weave:graph:main` (`docs/standards/semantic-web.md`, `app/src/lib/store/triples.ts`).
There is no separate draft graph. A slash inside a prefixed-name local part is not valid
Turtle/SPARQL, so the query gives the graph a full `<...>` IRI instead of a prefixed name.
Process IRI and new label arrive as `VALUES` bindings:

```sparql
PREFIX weave: <https://weave.io/ontology/>
PREFIX xsd:   <http://www.w3.org/2001/XMLSchema#>

DELETE {
  GRAPH <urn:weave:graph:main> {
    ?process weave:label ?oldLabel .
  }
}
INSERT {
  GRAPH <urn:weave:graph:main> {
    ?process weave:label ?newLabel .
  }
}
WHERE {
  VALUES ( ?process ?newLabel ) {
    ( <https://weave.io/instances/process-invoicing> "Customer Billing"^^xsd:string )
  }
  GRAPH <urn:weave:graph:main> {
    ?process weave:label ?oldLabel .
  }
}
```

**Why.** `SELECT` returns bindings, `CONSTRUCT` returns triples you can splice straight into the
graph explorer, and the `DELETE`/`INSERT`/`WHERE` form is the atomic idiom for a mutation:
remove the old value and add the new one in one operation, guarded by the `WHERE` so it no-ops
when the precondition is absent. Writes target the single `urn:weave:graph:main` graph.
Publishing cuts a version at the head of `change_log` rather than snapshotting a
separate graph, and a read of a past state replays that log
(`docs/standards/semantic-web.md`). Complex queries live in `queries/*.sparql` files, loaded
at startup:

```ts
const FIND_BY_TYPE = await readFile(
  path.join(__dirname, "queries", "find_by_type.sparql"),
  "utf-8",
);
```

Do not build them as inline template-literal string concatenation.

**Security: SPARQL injection.** Never string-concatenate untrusted input into a query. Bind
values through `VALUES` (or the driver's parameterised-binding equivalent), which the parser
treats as data, so a hostile string can neither escape its literal nor inject a new pattern
(for example a `SERVICE` call or a `DROP GRAPH`). Textual IRI substitution is legal
only after validation against an allow-list. The read surface is SELECT-only, `SERVICE`-blocked,
and paginated.

All mutation goes through the ontology store's service layer, which emits a
PROV-O activity per write. Never issue UPDATE directly from a route handler.

**Anti-patterns.**

- `` `... <${userIri}> ...` `` template-literal interpolation, or any code that concatenates
  untrusted input into a query: the classic injection hole. Use `VALUES` / parameterised
  bindings.
- Running UPDATE from a route handler, bypassing the ontology store and its PROV-O record.
- Assuming a separate immutable per-version graph exists to write into. It does not: publishing
  records a watermark over `urn:weave:graph:main`, and a history read replays `change_log`
  (`docs/standards/semantic-web.md`).
- An unbounded read query with no `LIMIT` on the paginated read surface.
- A slash in a prefixed-name local part of a graph name: invalid Turtle/SPARQL syntax. Use a
  full `<...>` IRI for a graph name instead, as in the examples above.
