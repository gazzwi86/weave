/**
 * Types slice: a custom type is a kind — an `owl:Class`/`skos:Concept`-punned
 * individual in `MAIN_GRAPH`, exactly like the 17 built-in kinds `scripts/seed.mjs`
 * writes (docs/standards/semantic-web.md's punning pattern). This is that same
 * write, at runtime, for one type at a time — `createType` mirrors `createTerm`
 * (glossary.ts): natural-key uniqueness check + write in one transaction,
 * `projectWrite()` after commit.
 *
 * "Extend" (PATCH) attaches more `owl:DatatypeProperty` individuals to an
 * existing kind's subject — built-in or custom, the property triples don't care
 * which — so the register's "+ property" affordance works on either.
 */
import { addQuads, type Triple } from "../db/quads";
import { getPool, withTransaction, type Executor } from "../db/pool";
import { projectWrite } from "../sparql/sync";
import type { Kind } from "../schemas/graph";
import type { ExtendType, NewType, TypeRecord } from "../schemas/types";
import {
  GRAPH_PIVOT,
  MAIN_GRAPH,
  META_SCHEME,
  OWL,
  RDF,
  RDFS,
  SKOS,
  STRATUM_CLASS,
  W,
  B,
  iri,
  kindIri,
  lit,
  slug,
} from "./triples";

const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";
const XSD_BOOLEAN = "http://www.w3.org/2001/XMLSchema#boolean";

// ponytail: fixed accent + a safe legend-swatch fallback shape (LegendPanel.tsx
// only special-cases circle/ring/diamond, everything else renders a rounded square)
// — the create form doesn't collect either. Add color/shape pickers to
// TypeFormDrawer when a workspace wants to tell its custom types apart on the canvas.
const DEFAULT_COLOR = "#22d3ee";
const DEFAULT_SHAPE = "roundsquare";

/**
 * `"Roastery machine"` -\> `"roasteryMachine"` — camelCase per the property-id table.
 * Exported so `test/store-fixture.ts` derives the SAME id the real store would, rather
 * than a second hand-written copy of the algorithm drifting from this one.
 */
export function typeId(label: string): string {
  const words = slug(label).split("-").filter(Boolean);
  if (words.length === 0) return "type";
  return (
    words[0] +
    words
      .slice(1)
      .map((w) => w[0].toUpperCase() + w.slice(1))
      .join("")
  );
}

const TYPE_ID_EXISTS_SQL = `
  SELECT 1
  FROM quad qd
  JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
  JOIN term pt ON pt.id = qd.p AND pt.lexical = '${W}kindId'
  JOIN term ot ON ot.id = qd.o AND ot.lexical = $2
  LIMIT 1`;

const TYPE_BY_ID_SQL = `
  WITH ${GRAPH_PIVOT}
  SELECT kind FROM kinds WHERE id = $2`;

/** The triples one kind individual is made of — mirrors `graph-triples.mjs`'s `kindTriples`. */
export function typeTriples(id: string, input: NewType): Triple[] {
  const s = iri(kindIri(id));
  const stratumClass = STRATUM_CLASS[input.stratum];
  return [
    { s, p: iri(`${RDF}type`), o: iri(`${OWL}Class`) },
    { s, p: iri(`${RDF}type`), o: iri(`${SKOS}Concept`) },
    { s, p: iri(`${RDFS}label`), o: lit(input.label) },
    { s, p: iri(`${RDFS}comment`), o: lit(input.description) },
    { s, p: iri(`${RDFS}subClassOf`), o: iri(`${W}${stratumClass}`) },
    { s, p: iri(`${SKOS}prefLabel`), o: lit(input.label) },
    { s, p: iri(`${SKOS}definition`), o: lit(input.description) },
    { s, p: iri(`${SKOS}inScheme`), o: iri(META_SCHEME) },
    { s, p: iri(`${W}kindId`), o: lit(id) },
    { s, p: iri(`${W}stratum`), o: iri(`${W}${stratumClass}`) },
    { s, p: iri(`${W}custom`), o: lit("true") },
    ...propertyTriples(id, input.properties),
  ];
}

/** Custom-property defs as `owl:DatatypeProperty` individuals domained on the kind. */
export function propertyTriples(
  kindId: string,
  properties: readonly {
    key: string;
    label: string;
    kind: string;
    required: boolean;
    options?: string[];
  }[],
): Triple[] {
  const domain = iri(kindIri(kindId));
  const triples: Triple[] = [];
  for (const prop of properties) {
    const p = iri(`${B}${prop.key}`);
    triples.push(
      { s: p, p: iri(`${RDF}type`), o: iri(`${OWL}DatatypeProperty`) },
      { s: p, p: iri(`${RDFS}label`), o: lit(prop.label) },
      { s: p, p: iri(`${RDFS}domain`), o: domain },
      {
        s: p,
        p: iri(`${RDFS}range`),
        o: iri(prop.kind === "boolean" ? XSD_BOOLEAN : XSD_STRING),
      },
      { s: p, p: iri(`${W}propertyKind`), o: lit(prop.kind) },
      { s: p, p: iri(`${W}required`), o: lit(String(prop.required)) },
    );
    for (const option of prop.options ?? []) {
      triples.push({ s: p, p: iri(`${W}option`), o: lit(option) });
    }
  }
  return triples;
}

/** Canvas/legend facts — NOT graph content (docs/standards/semantic-web.md §7). */
async function putPresentation(
  tx: Executor,
  subjectIri: string,
  values: Record<string, string>,
): Promise<void> {
  const entries = Object.entries(values);
  const params: string[] = [];
  const rows = entries.map(([key, value], i) => {
    params.push(subjectIri, key, value);
    return `($${String(i * 3 + 1)}, $${String(i * 3 + 2)}, $${String(i * 3 + 3)})`;
  });
  // This is parameterized SQL, not SPARQL; the interpolated segment is only
  // `$1, $2, $3`-style placeholder positions (computed from `entries.length`),
  // every actual value travels in `params`.
  await tx.query(
    // nosemgrep: no-sparql-interpolation
    `INSERT INTO presentation (iri, key, value) VALUES ${rows.join(", ")}
     ON CONFLICT (iri, key) DO UPDATE SET value = EXCLUDED.value`,
    params,
  );
}

/** One kind, read back through the same pivot `/explore-graph` uses. */
export async function typeById(id: string): Promise<TypeRecord | null> {
  const { rows } = await getPool().query<{ kind: Kind }>(TYPE_BY_ID_SQL, [
    MAIN_GRAPH,
    id,
  ]);
  if (rows.length === 0) return null;
  return { id, ...rows[0].kind };
}

/**
 * Creates a custom type. Returns `null` on a kind-id clash (a built-in or a
 * previously created custom type already uses it) — the route turns that into 409.
 */
export async function createType(input: NewType): Promise<TypeRecord | null> {
  const id = typeId(input.label);
  const created = await withTransaction(async (tx) => {
    const clash = await tx.query(TYPE_ID_EXISTS_SQL, [MAIN_GRAPH, id]);
    if (clash.rowCount !== null && clash.rowCount > 0) return null;
    await addQuads(tx, MAIN_GRAPH, typeTriples(id, input));
    await putPresentation(tx, kindIri(id), {
      color: DEFAULT_COLOR,
      shape: DEFAULT_SHAPE,
      solid: input.solid,
    });
    return id;
  });
  // After the COMMIT, never inside it — same rule as createTerm (glossary.ts).
  if (created === null) return null;
  await projectWrite();
  return typeById(created);
}

/**
 * Extends an existing type (built-in or custom) with more properties. Returns
 * `null` when the type id doesn't exist — the route turns that into 404.
 */
export async function extendType(
  id: string,
  input: ExtendType,
): Promise<TypeRecord | null> {
  const extended = await withTransaction(async (tx) => {
    const found = await tx.query(TYPE_ID_EXISTS_SQL, [MAIN_GRAPH, id]);
    if (found.rowCount === null || found.rowCount === 0) return null;
    await addQuads(tx, MAIN_GRAPH, propertyTriples(id, input.properties));
    return id;
  });
  if (extended === null) return null;
  await projectWrite();
  return typeById(extended);
}
