/**
 * Deterministic skolemisation (axioms-and-reasoner.md §6.4, Phase 1 task 3).
 *
 * One implementation, used by shapes now and OWL restrictions / R2RML term maps
 * later (§6.4): all three are trees hanging off a named root, and a blank node
 * that would otherwise get a fresh, meaningless `_:b0` on every parse instead gets
 * a STABLE path-derived IRI:
 *
 *     bellbird:ComponentOwnerShape/property
 *     bellbird:ComponentOwnerShape/property/path      ← the sh:inversePath bnode
 *
 * That buys three things: legible in the canvas and exported Turtle; stable, so
 * re-staging the same shape produces the same IRIs and `addQuads`'s
 * `ON CONFLICT DO NOTHING` dedupes; and prefix-contained, so deleting an axiom
 * finds every part of it with `STRSTARTS(str(?s), "<axiomIri>/")` — no back-pointer
 * predicate needed.
 *
 * THE DISCIPLINE, same as `shapes.ts`'s "refuse what you cannot round-trip": every
 * blank node must be reachable from `base` through exactly one named subject via
 * one predicate. A cycle, an orphan (unreachable) blank node, or a blank node two
 * different parents both point at all THROW rather than silently minting something
 * that would not survive a second pass.
 */
import { BlankNode, namedNode, quad } from "oxigraph";
import type {
  NamedNode,
  Quad,
  Quad_Graph,
  Quad_Object,
  Quad_Subject,
  Term,
} from "oxigraph";

export class SkolemError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkolemError";
  }
}

/** `http://…/ns#localName` or `http://…/ns/localName` → `localName`. */
function localName(iri: string): string {
  const m = /[#/]([^#/]+)$/.exec(iri);
  return m?.[1] ?? iri;
}

const isBlank = (t: Term): boolean => t.termType === "BlankNode";

/** One edge that minted (or would mint) a blank node's IRI: who reached it, and how. */
interface MintedFrom {
  parentIri: string;
  predicate: string;
}

/**
 * Replaces every blank node with a stable, path-derived IRI minted from the route
 * taken to reach it from `base`. Throws `SkolemError` on a cycle, an orphan blank
 * node, or a blank node reachable from two different (parent, predicate) edges.
 *
 * Idempotent: quads with no blank nodes pass through unchanged, which is what
 * makes re-running a backfill or a seed safe.
 */
export function skolemise(quads: readonly Quad[], base: string): Quad[] {
  // Every triple, indexed by its subject's identity — `_:<id>` for a blank node,
  // the bare IRI for a named one — so traversal can find a node's own outgoing
  // edges regardless of whether that node started out blank or named.
  const bySubject = new Map<string, Quad[]>();
  for (const q of quads) {
    const key = isBlank(q.subject) ? `_:${q.subject.value}` : q.subject.value;
    const list = bySubject.get(key);
    if (list) list.push(q);
    else bySubject.set(key, [q]);
  }

  const minted = new Map<string, string>(); // blank node id -> minted IRI
  const mintedFrom = new Map<string, MintedFrom>(); // blank node id -> the edge that minted it
  const usedAtParent = new Map<string, Set<string>>(); // parent IRI -> minted IRIs already used there
  const visiting = new Set<string>(); // blank node ids on the current DFS path

  function mint(parentIri: string, predicate: string): string {
    const local = localName(predicate);
    const used = usedAtParent.get(parentIri) ?? new Set<string>();
    usedAtParent.set(parentIri, used);
    let candidate = `${parentIri}/${local}`;
    let n = 2;
    while (used.has(candidate)) {
      candidate = `${parentIri}/${local}-${String(n)}`;
      n++;
    }
    used.add(candidate);
    return candidate;
  }

  function visit(parentIri: string, subjectKey: string): void {
    for (const q of bySubject.get(subjectKey) ?? []) {
      if (!isBlank(q.object)) continue;
      const id = q.object.value;
      const edge: MintedFrom = { parentIri, predicate: q.predicate.value };

      if (visiting.has(id)) {
        throw new SkolemError(
          `blank node _:${id} forms a cycle reachable from <${base}>`,
        );
      }
      const already = mintedFrom.get(id);
      if (already) {
        if (
          already.parentIri === edge.parentIri &&
          already.predicate === edge.predicate
        ) {
          continue; // the exact same edge, re-asserted — a no-op, not a share.
        }
        throw new SkolemError(
          `blank node _:${id} is shared between two parents: ` +
            `<${already.parentIri}> via <${already.predicate}> and ` +
            `<${edge.parentIri}> via <${edge.predicate}>`,
        );
      }

      visiting.add(id);
      const iri = mint(parentIri, q.predicate.value);
      minted.set(id, iri);
      mintedFrom.set(id, edge);
      visit(iri, `_:${id}`);
      visiting.delete(id);
    }
  }

  visit(base, base);

  for (const q of quads) {
    for (const t of [q.subject, q.object]) {
      if (isBlank(t) && !minted.has(t.value)) {
        throw new SkolemError(
          `blank node _:${t.value} is not reachable from <${base}> — an orphan`,
        );
      }
    }
  }

  // Three narrow resolvers rather than one `Term -> Term` one: `quad()` wants
  // `Quad_Subject`/`Quad_Object`/`Quad_Graph` at each position (none of which
  // admit `Literal`/`DefaultGraph` interchangeably), and `BlankNode` is a
  // member of all three, so `instanceof` narrows correctly at each call site.
  const resolved = (t: BlankNode): NamedNode => namedNode(minted.get(t.value) ?? t.value);
  const resolveSubject = (t: Quad_Subject): Quad_Subject =>
    t instanceof BlankNode ? resolved(t) : t;
  const resolveObject = (t: Quad_Object): Quad_Object =>
    t instanceof BlankNode ? resolved(t) : t;
  const resolveGraph = (t: Quad_Graph): Quad_Graph =>
    t instanceof BlankNode ? resolved(t) : t;
  return quads.map((q) =>
    quad(
      resolveSubject(q.subject),
      q.predicate,
      resolveObject(q.object),
      resolveGraph(q.graph),
    ),
  );
}
