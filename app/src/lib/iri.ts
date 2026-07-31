/**
 * The IRI vocabulary and the one slug, shared by both sides of the wire.
 *
 * It sits outside `store/` because the browser now stages canvas drafts through
 * the same mutation grammar the store reads back (.SPEC.md §4: one mutation
 * grammar), so the IRI a draft names and the IRI the store resolves have to be
 * the same string by construction. Two copies of this mint would be two
 * spellings of one entity, and the disagreement would only surface after a
 * merge. `store/triples.ts` re-exports these, so server callers are unchanged.
 */

export const W = "https://weave.io/ontology/";
export const B = "https://ont.bellbird.coffee/";
export const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
export const RDFS = "http://www.w3.org/2000/01/rdf-schema#";

/**
 * Lowercase, punctuation-free, stable: "86'd" → "86-d". Mirrors seed.mjs.
 * Simple linear char classes only (sonarjs bans backtracking patterns, not these):
 * map non-alphanumerics to dashes, collapse, trim.
 */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** kind id -\> its class IRI: `task` -\> `weave:Task`. Mirrors scripts/graph-triples.mjs. */
export const kindIri = (id: string): string => `${W}${id[0].toUpperCase()}${id.slice(1)}`;

/** connector id -\> the object property it is: `serving` -\> `bellbird:serving`. */
export const connectorIri = (id: string): string => `${B}${id}`;

/** The IRI a NEW entity of this kind and name gets — the store's own mint. */
export const entityIri = (kind: string, name: string): string =>
  `${B}${slug(kind)}/${slug(name)}`;

/** `bellbird:component/square-pos` (the API's CURIE form) -\> the full IRI. */
export const expandCurie = (curie: string): string => curie.replace(/^bellbird:/, B);
