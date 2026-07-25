/**
 * The shared vocabulary and the SQL pivot every graph-backed slice reads through.
 *
 * `scripts/seed.mjs` is the forward map (entity -> triples); this is the inverse it
 * has to agree with, so the prefixes live here once rather than in each slice. The
 * pivot is done in SQL — one `jsonb_object_agg` per subject — rather than in
 * TypeScript, because the alternative is a loop per predicate per response shape and
 * every one of those loops is untested branching in a process with no database.
 *
 * Every IRI below is a module constant interpolated into the statement text; caller
 * values are always parameters. `$1` is the named graph (a graph IS a branch, §7).
 */
import type { Term } from "../db/terms";

export const MAIN_GRAPH = "urn:weave:graph:main";

export const W = "https://weave.io/ontology/";
export const B = "https://ont.bellbird.coffee/";
export const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
export const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
export const SKOS = "http://www.w3.org/2004/02/skos/core#";

export const iri = (value: string): Term => ({ kind: "iri", value });
export const lit = (value: string): Term => ({ kind: "literal", value });

/** Lowercase, punctuation-free, stable: "86'd" -> "86-d". Mirrors seed.mjs. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** 1-based cut point that turns a full IRI back into its CURIE local part. */
const after = (prefix: string): string => String(prefix.length + 1);

/**
 * Subject-wise pivot of one named graph.
 *
 * `v` is predicate -> first object, `vs` is predicate -> all objects as an array;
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
             'stratum', substring(sj.v->>'${W}stratum' from ${after(`${W}stratum/`)}),
             'color', sj.v->>'${W}color',
             'shape', sj.v->>'${W}shape',
             'description', sj.v->>'${RDFS}comment',
             'properties', kp.props
           )) AS kind
    FROM subj sj LEFT JOIN kprops kp ON kp.kind_iri = sj.s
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
             'x', (sj.v->>'${W}canvasX')::int,
             'y', (sj.v->>'${W}canvasY')::int,
             'status', sj.v->>'${W}status',
             'updated', sj.v->>'${W}updated',
             'updatedBy', sj.v->>'${W}updatedBy',
             'domain', sj.v->>'${W}domain',
             'description', sj.v->>'${RDFS}comment',
             'values', vl.obj
           )) AS node
    FROM subj sj
    JOIN kinds k ON k.iri = sj.v->>'${RDF}type'
    LEFT JOIN vals vl ON vl.s = sj.s
    WHERE sj.v ? '${W}nodeId'
  )`;

export const CONNECTORS = `
  conns AS (
    SELECT s AS iri, v->>'${W}connectorId' AS id,
           jsonb_build_object(
             'label', v->>'${RDFS}label',
             'description', v->>'${RDFS}comment',
             'dash', COALESCE(v->>'${W}dash', ''),
             'markerStart', COALESCE(v->>'${W}markerStart', ''),
             'markerEnd', COALESCE(v->>'${W}markerEnd', ''),
             'weight', v->>'${W}weight'
           ) AS conn
    FROM subj WHERE v ? '${W}connectorId'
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

export const STRATA = `
  strata AS (
    SELECT substring(s from ${after(`${W}stratum/`)}) AS id,
           jsonb_build_object('label', v->>'${RDFS}label', 'description', v->>'${RDFS}comment') AS stratum
    FROM subj WHERE s LIKE '${W}stratum/%'
  )`;

/**
 * Register order: down the strata the way the legend reads them, then by type, then
 * by name — the model's own grouping rather than an id nobody sorts by. `id` last
 * makes it a TOTAL order, without which rows shift between pages.
 */
export const NODE_ORDER = `CASE stratum
    WHEN 'generics' THEN 0 WHEN 'triggers' THEN 1 WHEN 'technology' THEN 2 ELSE 3
  END, kind, name, id`;

/** `q` / `props` / `subj` / `vals` / `kinds` / `nodes` — the shared read surface. */
export const GRAPH_PIVOT = `${PIVOT}, ${VALUES}, ${KINDS}, ${NODES}`;
