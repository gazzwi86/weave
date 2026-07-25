/**
 * Dictionary rows -> oxigraph terms.
 *
 * The RDF/JS twin of `db/terms.ts`'s `toTerm`: same four columns
 * (kind, lexical, datatype, lang), same RDF 1.1 rules, different target type.
 * Kept pure and DB-free so it is testable without a database.
 */
import { blankNode, literal, namedNode, quad } from "oxigraph";
import type { BlankNode, Literal, NamedNode, Quad } from "oxigraph";

/**
 * The projected quad shape shared by the full load (`quad`) and the replay
 * (`change_log`). Only the object position can be a literal, so exactly one
 * datatype join is needed — same reasoning as `db/quads.ts`'s `QuadRow`.
 */
export interface ProjectedQuadRow {
  g_kind: number;
  g_lexical: string;
  s_kind: number;
  s_lexical: string;
  p_lexical: string;
  o_kind: number;
  o_lexical: string;
  o_datatype: string | null;
  o_lang: string | null;
}

/** Graph and subject positions: an IRI or a blank node, never a literal. */
export function toNode(kind: number, lexical: string): NamedNode | BlankNode {
  return kind === 1 ? blankNode(lexical) : namedNode(lexical);
}

/**
 * Object position. `literal(v, "en")` is a LANGUAGE tag and `literal(v, namedNode(d))`
 * is a datatype — passing a datatype IRI as a bare string silently produces a
 * lang-tagged literal, so the two cases must not share a branch.
 */
export function toObject(
  kind: number,
  lexical: string,
  datatype: string | null,
  lang: string | null,
): NamedNode | BlankNode | Literal {
  if (kind !== 2) return toNode(kind, lexical);
  if (lang !== null) return literal(lexical, lang);
  if (datatype !== null) return literal(lexical, namedNode(datatype));
  return literal(lexical);
}

/** A predicate is always an IRI in RDF, so `p` needs no kind column. */
export function toOxiQuad(r: ProjectedQuadRow): Quad {
  return quad(
    toNode(r.s_kind, r.s_lexical),
    namedNode(r.p_lexical),
    toObject(r.o_kind, r.o_lexical, r.o_datatype, r.o_lang),
    toNode(r.g_kind, r.g_lexical),
  );
}
