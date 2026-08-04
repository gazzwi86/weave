import type { NewChange, StagedTriple } from "@/lib/schemas/proposals";

/**
 * Pure derivations for the Vocabulary tab (Phase 3b task 3,
 * .claude/plans/axioms-and-reasoner.md §19.6 + Part I §8.6). OWL axioms
 * rendered as sentences a person can read, grouped by axiom type with a
 * count per group — ordinary main-graph facts, edited through the same
 * proposal grammar as everything else (`useCanvasDrafts().stageChange`).
 *
 * §19.6's "What the G2 review added" makes this editable: add/edit/delete,
 * every edit checked for enforceability as it is typed. §8.6 fixes the
 * resolution order a typed term is checked against — type IRIs, then
 * property IRIs, then entity IRIs, because owl:sameAs / owl:differentFrom /
 * a class assertion each name an individual, not a class or a property.
 * What can't be enforced still saves, flagged inert (not blocked) — the
 * badge clears itself the day the missing term appears.
 */

export type VocabAxiomType =
  "inverseOf" | "disjointWith" | "functionalProperty" | "subClassOf" | "equivalentClass";

export interface VocabularyAxiom {
  type: VocabAxiomType;
  sIri: string;
  sLabel: string;
  /** null only for functionalProperty — a unary axiom, no second term. */
  oIri: string | null;
  oLabel: string | null;
  /** What this axiom catches: instances/uses it constrains. */
  catches: number;
}

// ── sentences + grouping ────────────────────────────────────────────────

export const VOCAB_SENTENCES: Readonly<Record<VocabAxiomType, string>> = {
  disjointWith: "Nothing is both {A} and {B}.",
  inverseOf: "{A} is the inverse of {B}.",
  functionalProperty: "{A} has at most one value.",
  subClassOf: "Every {A} is a {B}.",
  equivalentClass: "{A} and {B} name the same class.",
};

export function vocabSentence(
  a: Pick<VocabularyAxiom, "type" | "sLabel" | "oLabel">,
): string {
  return VOCAB_SENTENCES[a.type].replace("{A}", a.sLabel).replace("{B}", a.oLabel ?? "");
}

export interface VocabGroup {
  type: VocabAxiomType;
  label: string;
  items: readonly VocabularyAxiom[];
}

const TYPE_LABELS: Readonly<Record<VocabAxiomType, string>> = {
  disjointWith: "Disjoint classes",
  inverseOf: "Inverse properties",
  functionalProperty: "Functional properties",
  subClassOf: "Subclasses",
  equivalentClass: "Equivalent classes",
};

const GROUP_ORDER: readonly VocabAxiomType[] = [
  "disjointWith",
  "inverseOf",
  "functionalProperty",
  "subClassOf",
  "equivalentClass",
];

export function groupVocab(axioms: readonly VocabularyAxiom[]): VocabGroup[] {
  return GROUP_ORDER.map((type) => ({
    type,
    label: TYPE_LABELS[type],
    items: axioms.filter((a) => a.type === type),
  })).filter((g) => g.items.length > 0);
}

// ── enforceability (§8.6 three-tier resolution) ────────────────────────

export type VocabTermKind = "type" | "property" | "entity";

/** The real terms the model has, one set per tier, in §8.6's checking
 *  order. Populated from GET /api/v1/axioms/vocabulary's `resolution`
 *  block — NOT the prototype's flat name list, which this must not copy. */
export interface VocabResolutionSets {
  types: readonly string[];
  properties: readonly string[];
  entities: readonly string[];
}

export interface VocabVerdict {
  ok: boolean;
  /** Which tier resolved it (ok) or which tier was expected and missing. */
  kind: VocabTermKind;
  term: string;
  /** The real IRI the term resolved to, or null when nothing matched. */
  iri: string | null;
}

// ponytail: matches by full IRI or local name, case-insensitive — no label
// index yet, so "Roastery" and a same-named property in another namespace
// would collide. Upgrade path: resolve against real rdfs:label sets once the
// drawer needs autocomplete beyond typed text.
function localName(iri: string): string {
  const idx = Math.max(iri.lastIndexOf("/"), iri.lastIndexOf("#"));
  return idx === -1 ? iri : iri.slice(idx + 1);
}

function findInSet(term: string, iris: readonly string[]): string | null {
  const t = term.trim().toLowerCase();
  if (t === "") return null;
  return (
    iris.find((iri) => iri.toLowerCase() === t || localName(iri).toLowerCase() === t) ??
    null
  );
}

const TIER_ORDER: readonly VocabTermKind[] = ["type", "property", "entity"];

function setFor(kind: VocabTermKind, sets: VocabResolutionSets): readonly string[] {
  if (kind === "type") return sets.types;
  if (kind === "property") return sets.properties;
  return sets.entities;
}

/**
 * Resolves ONE typed term against what the model actually has. Tries the
 * tier the axiom slot expects first, then falls back through the remaining
 * two tiers in §8.6's fixed order (type, property, entity) — a term that
 * IS real but filed under a different tier than expected still resolves;
 * only a term the model has nowhere comes back not ok. The verdict names
 * the expected tier on failure, because "no property named X" and "no
 * entity named X" send the reader to different screens.
 */
export function resolveVocabTerm(
  term: string,
  expected: VocabTermKind,
  sets: VocabResolutionSets,
): VocabVerdict {
  const order = [expected, ...TIER_ORDER.filter((k) => k !== expected)];
  for (const kind of order) {
    const iri = findInSet(term, setFor(kind, sets));
    if (iri !== null) return { ok: true, kind, term, iri };
  }
  return { ok: false, kind: expected, term, iri: null };
}

/** Which tier each axiom type's terms are expected to resolve against. None
 *  of the five rendered axiom types name an individual, so "entity" is
 *  never the expected tier here — it exists in resolveVocabTerm for the
 *  sameAs/differentFrom/class-assertion axioms §8.6 requires the same
 *  checker to eventually support. */
const SLOT_KIND: Readonly<Record<VocabAxiomType, VocabTermKind>> = {
  disjointWith: "type",
  inverseOf: "property",
  functionalProperty: "property",
  subClassOf: "type",
  equivalentClass: "type",
};

export interface VocabForm {
  type: VocabAxiomType;
  sIri: string;
  oIri: string | null;
}

/** Verdicts for every term slot a form uses — one for functionalProperty,
 *  two otherwise. Recompute this on every keystroke; it's pure and cheap. */
export function verdictForForm(
  form: VocabForm,
  sets: VocabResolutionSets,
): VocabVerdict[] {
  const kind = SLOT_KIND[form.type];
  const verdicts = [resolveVocabTerm(form.sIri, kind, sets)];
  if (form.oIri !== null) verdicts.push(resolveVocabTerm(form.oIri, kind, sets));
  return verdicts;
}

export function isEnforceable(verdicts: readonly VocabVerdict[]): boolean {
  return verdicts.every((v) => v.ok);
}

const MISSING_COPY: Readonly<Record<VocabTermKind, string>> = {
  type: "No type named",
  property: "No property named",
  entity: "No entity named",
};

/** null when every term resolved; otherwise the first failing tier's copy —
 *  distinct wording per tier, so a missing property and a missing entity
 *  send the reader to different screens (Types vs Explore). */
export function verdictMessage(verdicts: readonly VocabVerdict[]): string | null {
  const failed = verdicts.find((v) => !v.ok);
  if (failed === undefined) return null;
  return `${MISSING_COPY[failed.kind]} “${failed.term}” — this sentence can't be checked yet.`;
}

/** Whether an already-saved axiom is inert: it never runs its check because
 *  a term it names isn't in the model. Read-time equivalent of
 *  verdictForForm/isEnforceable, for rows that already exist. */
export function axiomInert(a: VocabularyAxiom, sets: VocabResolutionSets): boolean {
  return !isEnforceable(
    verdictForForm({ type: a.type, sIri: a.sIri, oIri: a.oIri }, sets),
  );
}

// ── staging (proposal grammar) ──────────────────────────────────────────

const OWL = "http://www.w3.org/2002/07/owl#";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";

const AXIOM_PREDICATE: Readonly<Record<VocabAxiomType, string>> = {
  disjointWith: `${OWL}disjointWith`,
  inverseOf: `${OWL}inverseOf`,
  functionalProperty: `${RDF}type`,
  subClassOf: `${RDFS}subClassOf`,
  equivalentClass: `${OWL}equivalentClass`,
};

const FUNCTIONAL_OBJECT = `${OWL}FunctionalProperty`;

function objectOf(type: VocabAxiomType, oIri: string | null): string {
  return type === "functionalProperty" ? FUNCTIONAL_OBJECT : (oIri ?? "");
}

function axiomTriple(
  a: Pick<VocabularyAxiom, "type" | "sIri" | "oIri">,
  op: "add" | "del",
): StagedTriple {
  return {
    op,
    s: a.sIri,
    p: AXIOM_PREDICATE[a.type],
    o: { type: "iri", value: objectOf(a.type, a.oIri) },
  };
}

export interface VocabFormInput extends VocabForm {
  sLabel: string;
  oLabel: string | null;
}

/** Add (existing = null) or edit (del old + add new) a vocabulary axiom, as
 *  an ordinary proposal — no separate authoring surface, per §19.6. */
export function vocabToChange(
  form: VocabFormInput,
  existing: VocabularyAxiom | null,
): NewChange {
  const triples: StagedTriple[] = [];
  if (existing !== null) triples.push(axiomTriple(existing, "del"));
  triples.push(axiomTriple(form, "add"));
  return {
    entity: form.sLabel,
    kind: "Vocabulary",
    tag: existing === null ? "ADD" : "MOD",
    note: `${existing === null ? "Added" : "Edited"} vocabulary — ${vocabSentence(form)}`,
    triples,
  };
}

export function vocabDeleteChange(existing: VocabularyAxiom): NewChange {
  return {
    entity: existing.sLabel,
    kind: "Vocabulary",
    tag: "DEL",
    note: `Removed vocabulary — ${vocabSentence(existing)}`,
    triples: [axiomTriple(existing, "del")],
  };
}
