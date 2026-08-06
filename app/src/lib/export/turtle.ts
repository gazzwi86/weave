/**
 * Deterministic Turtle serializer (.SPEC.md §7 "Files", §8 Store).
 *
 * The export tarball is the walk-away guarantee, so byte-exactness IS the feature:
 * a customer must be able to diff two published versions. That is why this is a pure
 * function over triples rather than `oxigraph`'s built-in serializer — oxigraph is
 * already installed and would emit valid Turtle, but neither its statement ordering
 * nor its blank-node labelling is under our control, and those are the two things
 * that have to be nailed down.
 *
 * Determinism rules, all enforced here rather than by the caller:
 *   * triples sorted on their RENDERED text, never on database ids. Term ids are
 *     BIGSERIAL intern order, so sorting on them makes the bytes depend on the order
 *     rows happened to be written — the same logical graph on two installs would
 *     serialise differently and the diff guarantee would be a lie.
 *   * plain `<` / `>` string comparison, never `localeCompare` (locale/ICU dependent).
 *   * prefix header sorted by prefix name, and only the prefixes actually used.
 *   * duplicates collapsed; nothing time- or random-derived in the output.
 */
import type { Triple } from "../db/quads";
import type { Term } from "../db/terms";

/**
 * Fixed prefix table. Not configurable: a per-export prefix map is one more input the
 * bytes depend on, and YAGNI — these are the vocabularies .SPEC.md §5/§6 name.
 */
const PREFIXES: Readonly<Record<string, string>> = {
  dcat: "http://www.w3.org/ns/dcat#",
  dcterms: "http://purl.org/dc/terms/",
  owl: "http://www.w3.org/2002/07/owl#",
  prov: "http://www.w3.org/ns/prov#",
  rdf: "http://www.w3.org/1999/02/22-rdf-syntax-ns#",
  rdfs: "http://www.w3.org/2000/01/rdf-schema#",
  schema: "https://schema.org/",
  sh: "http://www.w3.org/ns/shacl#",
  skos: "http://www.w3.org/2004/02/skos/core#",
  // The one weave: namespace, same binding as lib/iri.ts `W` and every other
  // producer/reader. A second spelling (https://weave.dev/ns#) lived only here
  // until 2026-08-06; nothing ever minted an IRI under it.
  weave: "https://weave.io/ontology/",
  xsd: "http://www.w3.org/2001/XMLSchema#",
};

const PREFIX_ENTRIES = Object.entries(PREFIXES).sort(([a], [b]) => (a < b ? -1 : 1));

/** Local part safe to write bare after a prefix (a conservative subset of PN_LOCAL). */
const SAFE_LOCAL = /^[A-Za-z_][\w.-]*[\w-]$|^[A-Za-z_]$/;

const LITERAL_ESCAPES: readonly (readonly [string, string])[] = [
  ["\\", "\\\\"],
  ['"', '\\"'],
  ["\n", "\\n"],
  ["\r", "\\r"],
  ["\t", "\\t"],
];

function escapeLiteral(value: string): string {
  let out = value;
  for (const [bad, good] of LITERAL_ESCAPES) out = out.split(bad).join(good);
  return out;
}

/** `prefix:local` when the IRI sits under a known namespace, else `<full iri>`. */
export function renderIri(iri: string): string {
  for (const [prefix, namespace] of PREFIX_ENTRIES) {
    if (!iri.startsWith(namespace)) continue;
    const local = iri.slice(namespace.length);
    if (SAFE_LOCAL.test(local)) return `${prefix}:${local}`;
  }
  return `<${iri.replace(/[\\<>"{}|^`\s]/g, encodeURIComponent)}>`;
}

/** Renders one term. `bnodes` maps a stored blank-node label to its canonical one. */
export function renderTerm(term: Term, bnodes: ReadonlyMap<string, string>): string {
  if (term.kind === "iri") return renderIri(term.value);
  if (term.kind === "bnode") return `_:${bnodes.get(term.value) ?? term.value}`;
  const lex = `"${escapeLiteral(term.value)}"`;
  if (term.lang !== undefined) return `${lex}@${term.lang}`;
  if (term.datatype !== undefined) return `${lex}^^${renderIri(term.datatype)}`;
  return lex;
}

/**
 * Canonical blank-node labels: stored labels sorted, then renamed `b0, b1, …`.
 *
 * ponytail: this is stable-relabelling, NOT RDF Canonicalization (RDFC-1.0 /
 * URDNA2015). Ceiling: two graphs that are isomorphic but whose blank nodes were
 * interned under different labels still serialise differently, so a diff across two
 * *installs* can show spurious blank-node churn. Same data, same install, repeated
 * export is byte-identical, which is what the walk-away guarantee needs. Upgrade
 * path if cross-install diffing ever matters: hash-based canonical labelling
 * (RDFC-1.0) over the same sorted triple list.
 */
export function canonicalBnodes(triples: readonly Triple[]): Map<string, string> {
  const labels = new Set<string>();
  for (const t of triples) {
    if (t.s.kind === "bnode") labels.add(t.s.value);
    if (t.o.kind === "bnode") labels.add(t.o.value);
  }
  const sorted = [...labels].sort((a, b) => (a < b ? -1 : 1));
  return new Map(sorted.map((label, i) => [label, `b${String(i)}`]));
}

/**
 * A prefixed name is a whole token: line start, after a space, or after `^^`
 * (a literal's datatype). A bare substring match also fires on `weave:` inside
 * `<urn:weave:graph:main>`, declaring a prefix no statement uses — which is
 * wrong Turtle hygiene and, before 2026-08-06, advertised a namespace no data
 * was under.
 */
function usedPrefixes(body: readonly string[]): string[] {
  return PREFIX_ENTRIES.filter(([prefix]) => {
    const token = new RegExp(`(?:^|[\\s^])${prefix}:`);
    return body.some((line) => token.test(line));
  }).map(([prefix, ns]) => `@prefix ${prefix}: <${ns}> .`);
}

/**
 * Serialises `triples` to Turtle. Pure: same input, same bytes, no clock, no ids.
 *
 * ponytail: one `s p o .` statement per line — no `;`/`,` grouping, no collection
 * syntax. Ceiling: files are perhaps 30% larger than idiomatic Turtle. Upgrade path
 * if size ever bites: group by subject after the sort, which keeps the ordering
 * guarantee intact. Line-per-triple also makes a `diff` show one changed statement
 * per changed line, which is the point of the artifact.
 */
export function serializeTurtle(triples: readonly Triple[]): string {
  const bnodes = canonicalBnodes(triples);
  const statements = triples.map((t) =>
    [t.s, t.p, t.o].map((term) => renderTerm(term, bnodes)).join(" "),
  );
  const body = [...new Set(statements)].sort((a, b) => (a < b ? -1 : 1));
  const header = usedPrefixes(body);
  return [...header, "", ...body.map((s) => `${s} .`), ""].join("\n");
}
