/**
 * Checks a generated query's weave:/bellbird: vocabulary against the ontology's
 * real classes and connectors (`ontologyVocabulary` in store/ontology.ts — the
 * same rows `ontologySummary` renders into the generate prompt; not a second
 * source). A local model routinely invents plausible-sounding classes the
 * prompt never offered (e.g. `weave:Team` when the ontology only has
 * `weave:Actor`); a query built on that vocabulary parses and runs but can
 * only ever return zero rows, which reads as a coverage gap instead of the
 * wrong-vocabulary bug it actually is.
 *
 * Extraction dodges two traps a naive regex over the query text would trip:
 * string literals ("weave:oddity" as a label isn't a term reference) and full
 * IRIs in angle brackets (their scheme "https:" itself looks like a prefixed
 * name, and path segments can contain colons too). So this walks the query
 * character by character the way guarded.ts's stripTokens does for SERVICE
 * detection, but keeps the IRIs it strips instead of discarding them, since a
 * query can reference a class by full IRI instead of by qname.
 *
 * Only the weave: and bellbird: prefixes are ever expanded — rdf:, rdfs:,
 * skos: and any other prefix are legitimate standard vocabulary and are never
 * flagged, by construction (not by an exclusion list).
 */
import { PROMPT_PREFIXES, type OntologyVocabulary } from "@/lib/store/ontology";

const CHECKED_PREFIXES = ["weave", "bellbird"] as const;

function prefixNamespaces(): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of PROMPT_PREFIXES.split("\n")) {
    const m = /^PREFIX\s+(\w+):\s*<([^>]+)>$/.exec(line.trim());
    if (m) map.set(m[1], m[2]);
  }
  return map;
}

// ponytail: doesn't handle a backslash-escaped quote inside a string literal
// (a query with a label like "5\" pipe" would close early) — add a backslash
// check if that ever bites; a generated NL2SPARQL query has no reason to
// contain one. An indexOf scan, not a regex (same approach guarded.ts's
// stripTokens uses for SERVICE-detection) — no quantifier-over-a-negated-
// class pattern for a regex-complexity linter to flag, and it's the pattern
// already established in this directory.
function splitTokens(sparql: string): { text: string; iris: string[] } {
  const iris: string[] = [];
  let text = "";
  let i = 0;
  while (i < sparql.length) {
    const ch = sparql[i];
    if (ch === '"' || ch === "'") {
      const end = sparql.indexOf(ch, i + 1);
      i = end === -1 ? sparql.length : end + 1;
      continue;
    }
    if (ch === "<") {
      const end = sparql.indexOf(">", i + 1);
      if (end === -1) {
        i = sparql.length;
        continue;
      }
      iris.push(sparql.slice(i + 1, end));
      i = end + 1;
      continue;
    }
    text += ch;
    i += 1;
  }
  return { text, iris };
}

const QNAME_RE = /\b(weave|bellbird):([A-Za-z_][\w-]*)/g;

// The route prepends PROMPT_PREFIXES to every query before this check runs,
// so the query text always contains its own "PREFIX weave: <...>" lines —
// declarations, not usages. Left in, the declared namespace IRI itself would
// be extracted as a (bogus, local-name-less) referenced term. Drop those
// lines line-by-line rather than one multiline regex, which sonarjs flags as
// backtracking-prone.
function stripPrefixDecls(sparql: string): string {
  return sparql
    .split("\n")
    .filter((line) => !/^\s*PREFIX\s+\w+:\s*<[^>]*>\s*$/i.test(line))
    .join("\n");
}

/** Every weave:/bellbird: term the query references, expanded to full IRIs. */
function referencedTerms(sparql: string): Set<string> {
  const { text, iris } = splitTokens(stripPrefixDecls(sparql));
  const ns = prefixNamespaces();
  const found = new Set<string>();

  for (const iri of iris) {
    for (const prefix of CHECKED_PREFIXES) {
      const base = ns.get(prefix);
      if (base !== undefined && iri.startsWith(base)) found.add(iri);
    }
  }
  for (const m of text.matchAll(QNAME_RE)) {
    const base = ns.get(m[1]);
    if (base !== undefined) found.add(`${base}${m[2]}`);
  }
  return found;
}

function toQName(iri: string): string {
  const ns = prefixNamespaces();
  for (const prefix of CHECKED_PREFIXES) {
    const base = ns.get(prefix);
    if (base !== undefined && iri.startsWith(base)) {
      return `${prefix}:${iri.slice(base.length)}`;
    }
  }
  return iri;
}

/** weave:/bellbird: terms the query references that the ontology does not
 * actually define, as display-ready qnames — empty if every referenced term
 * is real (or the query references none). */
export function unknownVocabulary(
  sparql: string,
  vocabulary: OntologyVocabulary,
): string[] {
  const known = new Set([...vocabulary.classes, ...vocabulary.connectors]);
  return [...referencedTerms(sparql)].filter((iri) => !known.has(iri)).map(toQName);
}

/** Repair-prompt error text: names the unknown terms and lists the real
 * classes, so the repair pass can pick real vocabulary instead of guessing
 * blind (it isn't given the full ontology summary). */
export function unknownVocabularyError(
  unknown: string[],
  vocabulary: OntologyVocabulary,
): string {
  const classes =
    [...vocabulary.classes]
      .map(toQName)
      .sort((a, b) => a.localeCompare(b))
      .join(", ") || "(none)";
  const verb = unknown.length === 1 ? "is" : "are";
  return (
    `${unknown.join(", ")} ${verb} not a class or connector in this ontology. ` +
    `The real classes are: ${classes}.`
  );
}
