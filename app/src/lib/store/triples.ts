/**
 * The shared vocabulary and the SQL pivot every graph-backed slice reads through.
 *
 * `scripts/seed.mjs` is the forward map (entity → triples); this is the inverse it
 * has to agree with, so the prefixes live here once rather than in each slice. The
 * pivot is done in SQL — one `jsonb_object_agg` per subject — rather than in
 * TypeScript, because the alternative is a loop per predicate per response shape and
 * every one of those loops is untested branching in a process with no database.
 *
 * Every IRI below is a module constant interpolated into the statement text; caller
 * values are always parameters. `$1` is the named graph (a graph IS a branch, §7).
 */
import type { Triple } from "../db/quads";
import type { Term } from "../db/terms";
import { B, RDF, RDFS, W } from "../iri.ts";
import type { StagedTriple } from "../schemas/proposals";

/* The prefixes, the slug and the kind-class mint moved to `../iri` when the
 * Explore canvas started staging drafts through the same grammar (2026-07-31) —
 * the browser needs them too, and `store/*` is not importable from a component.
 * Re-exported here so every existing server caller reads the same names. */
export { B, kindIri, RDF, RDFS, slug, W } from "../iri.ts";

export const MAIN_GRAPH = "urn:weave:graph:main";

export const SKOS = "http://www.w3.org/2004/02/skos/core#";
export const OWL = "http://www.w3.org/2002/07/owl#";

/** The meta-model's own SKOS scheme — every kind (built-in or custom) is `inScheme` it. */
export const META_SCHEME = `${W}MetaModelScheme`;

/**
 * Stratum id -\> the abstract class its kinds subclass (scripts/seed.mjs's `graph.json`
 * `strata[id].class`). Hardcoded rather than read back from the graph because a new
 * custom type is written in the same transaction that creates it — there is no row to
 * join against yet, and the four strata are fixed (§7, no stratum-authoring surface).
 */
export const STRATUM_CLASS: Record<string, string> = {
  generics: "GenericsElement",
  triggers: "TriggerElement",
  technology: "TechnologyElement",
  data: "DataElement",
};

// Narrowed deliberately: these always construct one member of the union, and typing
// them as the whole `Term` threw that away at every call site — which is what made
// `probe = iri(...)` in roundtrip.test.ts a type error against a correct annotation.
export const iri = (value: string): Extract<Term, { kind: "iri" }> => ({
  kind: "iri",
  value,
});
export const lit = (value: string): Extract<Term, { kind: "literal" }> => ({
  kind: "literal",
  value,
});

/**
 * WIRE ⇄ STORE for one staged triple. `StagedTriple` is what `proposal_change.payload`
 * records and what the API echoes; `Triple` is what `db/quads.ts` writes. Staging
 * derives the first from the second, and merge replays the second from the first, so
 * the pair lives here rather than in either caller.
 *
 * ponytail: a bnode serialises as an IRI — `StagedTermSchema` has two facets and main
 * holds no blank nodes. Ceiling: the day it does, this records the label, not the node.
 */
export const toStagedTriple = (op: "add" | "del", t: Triple): StagedTriple => ({
  op,
  s: t.s.value,
  p: t.p.value,
  o:
    t.o.kind === "literal"
      ? { type: "literal", value: t.o.value, datatype: t.o.datatype, lang: t.o.lang }
      : { type: "iri", value: t.o.value },
});

export const toTriple = (t: StagedTriple): Triple => ({
  s: iri(t.s),
  p: iri(t.p),
  o:
    t.o.type === "iri"
      ? iri(t.o.value)
      : { kind: "literal", value: t.o.value, datatype: t.o.datatype, lang: t.o.lang },
});

/** 1-based cut point that turns a full IRI back into its CURIE local part. */
const after = (prefix: string): string => String(prefix.length + 1);

/**
 * Subject-wise pivot of one named graph.
 *
 * `v` is predicate → first object, `vs` is predicate → all objects as an array;
 * multi-valued predicates (skos:altLabel, weave:option) need the second, and
 * `jsonb_object_agg` would raise on the duplicate key without the GROUP BY.
 */
const PIVOT = `
  q AS (
    SELECT st.lexical AS s, pt.lexical AS p, ot.lexical AS o, ot.kind AS o_kind
    FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term st ON st.id = qd.s
    JOIN term pt ON pt.id = qd.p
    JOIN term ot ON ot.id = qd.o
  ),
  props AS (
    SELECT s, p, min(o) AS o, jsonb_agg(o ORDER BY o) AS os, bool_and(o_kind = 2) AS lit
    FROM q GROUP BY s, p
  ),
  subj AS (
    SELECT s, jsonb_object_agg(p, o) AS v, jsonb_object_agg(p, os) AS vs
    FROM props GROUP BY s
  )`;

/**
 * Presentation, which is NOT in the graph (migrations/0007).
 *
 * Canvas coordinates, kind colours and connector line style are facts about one
 * renderer, not about the business, so they live in the `presentation` table and
 * are joined back in here. Keys are the API's own field names, so each slot below
 * reads `pr.pv->>'x'` where it used to read `sj.v->>'weave:canvasX'` — the response
 * shape is unchanged, which is the point (public/openapi.json is frozen).
 *
 * ponytail: no graph filter — presentation is not branch-scoped (see 0007).
 */
const PRESENTATION = `
  pres AS (
    SELECT iri, jsonb_object_agg(key, value) AS pv FROM presentation GROUP BY iri
  )`;

/**
 * A stratum is a class, not a legend heading: `weave:GenericsElement` &c. are the
 * abstract superclasses the kinds sit under and the connectors state their domains
 * and ranges in terms of. `weave:stratumId` carries the API's id, the same way
 * `weave:kindId` does for a kind, because the IRI is PascalCase per the naming table
 * in docs/standards/semantic-web.md.
 */
const STRATA = `
  strata AS (
    SELECT s AS iri, v->>'${W}stratumId' AS id,
           jsonb_build_object('label', v->>'${RDFS}label', 'description', v->>'${RDFS}comment') AS stratum
    FROM subj WHERE v ? '${W}stratumId'
  )`;

/** Custom-property values: the bellbird-prefixed predicates with literal objects. */
const VALUES = `
  vals AS (
    SELECT s, jsonb_object_agg(substring(p from ${after(B)}), o) AS obj
    FROM props WHERE lit AND p LIKE '${B}%' GROUP BY s
  )`;

const KINDS = `
  kprop AS (
    SELECT v->>'${RDFS}domain' AS kind_iri,
           jsonb_strip_nulls(jsonb_build_object(
             'key', substring(s from ${after(B)}),
             'label', v->>'${RDFS}label',
             'kind', v->>'${W}propertyKind',
             'required', (v->>'${W}required')::boolean,
             'options', vs->'${W}option'
           )) AS prop
    FROM subj WHERE v ? '${W}propertyKind'
  ),
  kprops AS (
    SELECT kind_iri, jsonb_agg(prop ORDER BY prop->>'key') AS props
    FROM kprop GROUP BY kind_iri
  ),
  kinds AS (
    SELECT sj.s AS iri, sj.v->>'${W}kindId' AS id,
           jsonb_strip_nulls(jsonb_build_object(
             'label', sj.v->>'${RDFS}label',
             'stratum', st.id,
             'color', pr.pv->>'color',
             'shape', pr.pv->>'shape',
             'solid', pr.pv->>'solid',
             'description', sj.v->>'${RDFS}comment',
             'properties', kp.props,
             'custom', CASE WHEN sj.v ? '${W}custom' THEN true ELSE null END
           )) AS kind
    FROM subj sj
    LEFT JOIN kprops kp ON kp.kind_iri = sj.s
    LEFT JOIN strata st ON st.iri = sj.v->>'${W}stratum'
    LEFT JOIN pres pr ON pr.iri = sj.s
    WHERE sj.v ? '${W}kindId'
  )`;

/**
 * One row per entity, with the filterable attributes as columns beside the rendered
 * node. `/entities` filters and pages on the columns; everything else takes `node`.
 */
const NODES = `
  nodes AS (
    SELECT sj.s AS iri, sj.v->>'${W}nodeId' AS id, k.id AS kind, k.kind AS kind_obj,
           k.kind->>'stratum' AS stratum,
           sj.v->>'${RDFS}label' AS name, sj.v->>'${W}status' AS status,
           sj.v->>'${W}domain' AS domain, sj.v->>'${W}updatedBy' AS "updatedBy",
           sj.v->>'${RDFS}comment' AS description,
           jsonb_strip_nulls(jsonb_build_object(
             'id', sj.v->>'${W}nodeId',
             'iri', 'bellbird:' || substring(sj.s from ${after(B)}),
             'kind', k.id,
             'name', sj.v->>'${RDFS}label',
             'x', (pr.pv->>'x')::int,
             'y', (pr.pv->>'y')::int,
             'status', sj.v->>'${W}status',
             'updated', sj.v->>'${W}updated',
             'updatedBy', sj.v->>'${W}updatedBy',
             'domain', sj.v->>'${W}domain',
             'description', sj.v->>'${RDFS}comment',
             'values', vl.obj,
             'tags', sj.vs->'${W}tag'
           )) AS node
    FROM subj sj
    JOIN kinds k ON k.iri = sj.v->>'${RDF}type'
    LEFT JOIN vals vl ON vl.s = sj.s
    LEFT JOIN pres pr ON pr.iri = sj.s
    WHERE sj.v ? '${W}nodeId'
  )`;

export const CONNECTORS = `
  conns AS (
    SELECT sj.s AS iri, sj.v->>'${W}connectorId' AS id,
           jsonb_build_object(
             'label', sj.v->>'${RDFS}label',
             'description', sj.v->>'${RDFS}comment',
             'dash', COALESCE(pr.pv->>'dash', ''),
             'markerStart', COALESCE(pr.pv->>'markerStart', ''),
             'markerEnd', COALESCE(pr.pv->>'markerEnd', ''),
             'weight', pr.pv->>'weight'
           ) AS conn
    FROM subj sj LEFT JOIN pres pr ON pr.iri = sj.s
    WHERE sj.v ? '${W}connectorId'
  )`;

/**
 * An edge is a quad whose predicate is a connector. Its rationale is a fact ABOUT
 * that quad, so it hangs off the reification the seeder writes at a deterministic
 * IRI — which is what makes this a join rather than a second lookup.
 */
export const EDGES = `
  edges AS (
    SELECT ns.id AS source, nt.id AS target, c.id AS connector,
           jsonb_strip_nulls(jsonb_build_object(
             'source', ns.id, 'target', nt.id, 'connector', c.id,
             'rationale', r.v->>'${W}rationale'
           )) AS edge
    FROM q e
    JOIN conns c ON c.iri = e.p
    JOIN nodes ns ON ns.iri = e.s
    JOIN nodes nt ON nt.iri = e.o
    LEFT JOIN subj r ON r.s = '${B}edge/' || ns.id || '-' || c.id || '-' || nt.id
  )`;

/**
 * Register order: down the strata the way the legend reads them, then by type, then
 * by name — the model's own grouping rather than an id nobody sorts by. `id` last
 * makes it a TOTAL order, without which rows shift between pages.
 */
export const NODE_ORDER = `CASE stratum
    WHEN 'generics' THEN 0 WHEN 'triggers' THEN 1 WHEN 'technology' THEN 2 ELSE 3
  END, kind, name, id`;

/**
 * `q` / `props` / `subj` / `pres` / `strata` / `vals` / `kinds` / `nodes` — the
 * shared read surface. `strata` is in here rather than bolted on by the caller
 * because `kinds` now joins it for the stratum id.
 */
export const GRAPH_PIVOT = `${PIVOT}, ${PRESENTATION}, ${STRATA}, ${VALUES}, ${KINDS}, ${NODES}`;
