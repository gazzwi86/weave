/**
 * Types slice: a custom type is a kind — an `owl:Class`/`skos:Concept`-punned
 * individual in `MAIN_GRAPH`, exactly like the 21 built-in kinds `scripts/seed.mjs`
 * writes (docs/standards/semantic-web.md's punning pattern).
 *
 * TYPE LIFECYCLE ROUTES THROUGH PROPOSALS (2026-07-31, decision 7B). Create/edit/
 * delete used to write MAIN_GRAPH directly, in the same transaction as the read
 * that checked for a clash — the only writer in the app that bypassed the proposal
 * branch entirely. That made a type a governance exception: every OTHER TBox/ABox
 * change (a glossary term, an entity, a relationship) lands on a branch, is
 * reviewed, then merged, and a type alone skipped straight to main. This module now
 * builds the exact triples the mutation implies and STAGES them — via
 * `addProposalChange` on the same auto-attach "Canvas drafts" proposal the canvas
 * and entities register already use (`store/proposals.ts` `autoAttachProposal`) —
 * so a type change merges through the identical accepted-only replay
 * (`store/merge.ts` `acceptedDelta`) as everything else. Nothing here writes
 * `MAIN_GRAPH` any more; `typeById` still reads it, because a staged-but-unmerged
 * type is not live until a human merges the proposal, same as a drafted entity.
 *
 * PRESENTATION (color/shape/solid) IS THE ONE EXCEPTION, unchanged from before:
 * canvas/legend facts are NOT graph content (docs/standards/semantic-web.md §7),
 * carry no SHACL meaning and are not reviewed, so they are still written straight
 * to the `presentation` table. ponytail: this means an unmerged (or ultimately
 * rejected) type's swatch can outlive it — a leftover cosmetic row, never a claim
 * about the graph. Upgrade path: version `presentation` the day a workspace wants
 * to review canvas cosmetics too.
 */
import { matchQuads, type Triple } from "../db/quads";
import { getPool, type Executor } from "../db/pool";
import type { Kind, PropertyDef } from "../schemas/graph";
import type { ProposalChange, StagedTriple } from "../schemas/proposals";
import type { ExtendType, NewType, TypeRecord, UpdateType } from "../schemas/types";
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
  toStagedTriple,
} from "./triples";
import { addProposalChange, autoAttachProposal } from "./proposals";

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
export function typeTriples(
  id: string,
  input: { label: string; stratum: string; description: string },
): Triple[] {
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
 * Stages a custom-type creation on the auto-attach proposal. `null` on a kind-id
 * clash (a built-in or a previously created custom type already uses it) — the
 * route turns that into 409. The clash check reads MAIN_GRAPH only: two concurrent
 * creates of the same label can both stage (ponytail — a genuine cross-request lock
 * is the upgrade path, same ceiling `createTerm`'s natural-key check already has).
 */
export async function createType(
  input: NewType,
  author: string,
): Promise<ProposalChange | null> {
  const id = typeId(input.label);
  const clash = await getPool().query(TYPE_ID_EXISTS_SQL, [MAIN_GRAPH, id]);
  if (clash.rowCount !== null && clash.rowCount > 0) return null;
  const triples = [
    ...typeTriples(id, input),
    ...propertyTriples(id, input.properties),
  ].map((t) => toStagedTriple("add", t));
  const proposal = await autoAttachProposal(author);
  const staged = await addProposalChange(proposal.id, {
    entity: input.label,
    kind: "Type",
    tag: "ADD",
    note:
      input.description === "" ? `New custom type “${input.label}”.` : input.description,
    triples,
  });
  // Cosmetic only — see the header. Applied even though the type isn't merged yet,
  // same as before: nothing reads `presentation` without also matching a kind's
  // MAIN_GRAPH triples, so a leftover row for a never-merged type is inert.
  await putPresentation(getPool(), kindIri(id), {
    color: DEFAULT_COLOR,
    shape: DEFAULT_SHAPE,
    solid: input.solid,
  });
  return staged;
}

/** `oldTriples \ newTriples` as dels, `newTriples \ oldTriples` as adds — keyed on
 * predicate+object so an unchanged fact (e.g. still `rdf:type owl:Class`) nets out
 * to neither, and only what actually moved is staged. */
function diffTriples(
  oldTriples: readonly Triple[],
  newTriples: readonly Triple[],
): { dels: Triple[]; adds: Triple[] } {
  const key = (t: Triple): string => `${t.p.value} ${t.o.value}`;
  const oldKeys = new Set(oldTriples.map(key));
  const newKeys = new Set(newTriples.map(key));
  return {
    dels: oldTriples.filter((t) => !newKeys.has(key(t))),
    adds: newTriples.filter((t) => !oldKeys.has(key(t))),
  };
}

/** Property-def diff by `key` — a changed label/kind/required/options is a
 * retract-then-add of that property's whole triple set, same as an add or a
 * remove; there is no partial update of one property's facts. */
function propertyDiff(
  kindId: string,
  before: readonly PropertyDef[],
  after: readonly PropertyDef[],
): { dels: Triple[]; adds: Triple[] } {
  const beforeByKey = new Map(before.map((p) => [p.key, p]));
  const afterByKey = new Map(after.map((p) => [p.key, p]));
  const removed = before.filter((p) => !afterByKey.has(p.key));
  const added = after.filter((p) => !beforeByKey.has(p.key));
  const changed = after.filter((p) => {
    const prior = beforeByKey.get(p.key);
    return prior !== undefined && JSON.stringify(prior) !== JSON.stringify(p);
  });
  const changedBefore = changed
    .map((p) => beforeByKey.get(p.key))
    .filter((p): p is PropertyDef => p !== undefined);
  return {
    dels: propertyTriples(kindId, [...removed, ...changedBefore]),
    adds: propertyTriples(kindId, [...added, ...changed]),
  };
}

/**
 * Stages a full edit (label, stratum, description, properties) on an existing type,
 * built-in or custom, as one MOD change. `null` when the type id doesn't exist, or
 * the edit is a no-op (nothing in the graph or the property set actually changed)
 * — the route turns the former into 404. `solid` is cosmetic (see the header) and
 * is applied immediately, independent of whether the rest of the edit is merged.
 */
export async function updateType(
  id: string,
  input: UpdateType,
  author: string,
): Promise<ProposalChange | null> {
  const current = await typeById(id);
  if (current === null) return null;

  const before = {
    label: current.label,
    stratum: current.stratum,
    description: current.description,
  };
  const after = {
    label: input.label ?? current.label,
    stratum: input.stratum ?? current.stratum,
    description: input.description ?? current.description,
  };
  const graphDiff =
    before.label !== after.label ||
    before.stratum !== after.stratum ||
    before.description !== after.description
      ? diffTriples(typeTriples(id, before), typeTriples(id, after))
      : { dels: [], adds: [] };

  const propDiff =
    input.properties === undefined
      ? { dels: [], adds: [] }
      : propertyDiff(id, current.properties ?? [], input.properties);

  const triples: StagedTriple[] = [
    ...graphDiff.dels.map((t) => toStagedTriple("del", t)),
    ...propDiff.dels.map((t) => toStagedTriple("del", t)),
    ...graphDiff.adds.map((t) => toStagedTriple("add", t)),
    ...propDiff.adds.map((t) => toStagedTriple("add", t)),
  ];

  if (input.solid !== undefined) {
    await putPresentation(getPool(), kindIri(id), { solid: input.solid });
  }

  if (triples.length === 0) return null;

  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: after.label,
    kind: "Type",
    tag: "MOD",
    note: `Edited type “${after.label}”.`,
    triples,
  });
}

/** Legacy "extend": add-only properties, kept for the `+ property` row affordance
 * (built-in types included — extending is the same TBox-mutating act at a smaller
 * grain, and built-ins never get a full edit). Now stages instead of writing. */
export async function extendType(
  id: string,
  input: ExtendType,
  author: string,
): Promise<ProposalChange | null> {
  const current = await typeById(id);
  if (current === null) return null;
  const triples = propertyTriples(id, input.properties).map((t) =>
    toStagedTriple("add", t),
  );
  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: current.label,
    kind: "Type",
    tag: "MOD",
    note: `Added ${String(input.properties.length)} propert${
      input.properties.length === 1 ? "y" : "ies"
    } to “${current.label}”.`,
    triples,
  });
}

export type DeleteTypeResolution =
  { entities: "delete" } | { entities: "reassign"; reassignTo: string };

/** Every entity subject whose `rdf:type` is this kind. */
async function entitiesOfKind(kindSubject: string): Promise<string[]> {
  const { rows } = await matchQuads(
    getPool(),
    { g: iri(MAIN_GRAPH), p: iri(`${RDF}type`), o: iri(kindSubject) },
    { limit: 10_000, offset: 0 },
  );
  return [...new Set(rows.map((q) => q.s.value))];
}

/** Every MAIN_GRAPH triple naming this subject — used to retract one entity whole. */
async function subjectTriples(subject: string): Promise<Triple[]> {
  const { rows } = await matchQuads(
    getPool(),
    { g: iri(MAIN_GRAPH), s: iri(subject) },
    { limit: 10_000, offset: 0 },
  );
  return rows;
}

/**
 * Stages a type deletion — the type's own triples, its custom-property defs, and
 * the resolution the caller picked for its entities (delete them, or reassign them
 * to another type) — all as ONE change, so a merge can never apply the type
 * retraction without also resolving what it orphaned. `null` when the type id
 * doesn't exist, or (reassign) the target type doesn't exist or is the type itself
 * — the route turns either into 404/400.
 */
export async function deleteType(
  id: string,
  resolution: DeleteTypeResolution,
  author: string,
): Promise<ProposalChange | null> {
  const current = await typeById(id);
  if (current === null) return null;
  if (resolution.entities === "reassign") {
    if (resolution.reassignTo === id) return null;
    const target = await typeById(resolution.reassignTo);
    if (target === null) return null;
  }

  const kindSubject = kindIri(id);
  const kindDels: StagedTriple[] = [
    ...typeTriples(id, current),
    ...propertyTriples(id, current.properties ?? []),
  ].map((t) => toStagedTriple("del", t));

  const entitySubjects = await entitiesOfKind(kindSubject);
  const entityTriples: StagedTriple[] = [];
  if (resolution.entities === "delete") {
    for (const subject of entitySubjects) {
      const quads = await subjectTriples(subject);
      entityTriples.push(...quads.map((q) => toStagedTriple("del", q)));
    }
  } else {
    const targetSubject = kindIri(resolution.reassignTo);
    for (const subject of entitySubjects) {
      entityTriples.push(
        toStagedTriple("del", {
          s: iri(subject),
          p: iri(`${RDF}type`),
          o: iri(kindSubject),
        }),
        toStagedTriple("add", {
          s: iri(subject),
          p: iri(`${RDF}type`),
          o: iri(targetSubject),
        }),
      );
    }
  }

  const proposal = await autoAttachProposal(author);
  return addProposalChange(proposal.id, {
    entity: current.label,
    kind: "Type",
    tag: "DEL",
    note:
      resolution.entities === "delete"
        ? `Deleted type “${current.label}” — ${String(entitySubjects.length)} of its entities deleted with it.`
        : `Deleted type “${current.label}” — its entities reassigned.`,
    triples: [...kindDels, ...entityTriples],
  });
}
