/**
 * Turtle/OWL import (axioms-and-reasoner.md §19.11, Phase 8 task 1).
 *
 * Weave reads its own export: a `.ttl`/`.nt`/`.rdf`/`.owl` file parses through
 * oxigraph and stages through the ordinary proposal grammar — one new branch, every
 * parsed triple a `proposal_change`, nothing written to `urn:weave:graph:main` or any
 * `urn:weave:policy:*` graph directly. A human merges like any other proposal.
 *
 * Blank nodes cannot stage as blank nodes (`StagedTermSchema` has no bnode facet), so
 * every one is skolemised first via `lib/rdf/skolem.ts` — the same discipline
 * `shacl/render.ts` uses, just applied per named root instead of one shape's root:
 * an arbitrary RDF file can have many top-level subjects, each the root of its own
 * blank-node tree, and `skolemise` only walks blank nodes reachable from ONE base.
 * `partitionByRoot` below does that grouping so each root gets its own call.
 */
import { parse } from "oxigraph";
import type { Quad } from "oxigraph";

import { XSD_STRING } from "../db/terms";
import type { Executor } from "../db/pool";
import { openProposal } from "../mcp/open-proposal";
import { skolemise } from "../rdf/skolem";
import type { NewChange, StagedTriple } from "../schemas/proposals";
import { addProposalChange } from "../store/proposals";
import { MAIN_GRAPH } from "../store/triples";

export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportError";
  }
}

const FORMATS: Record<string, string> = {
  ttl: "text/turtle",
  nt: "application/n-triples",
  rdf: "application/rdf+xml",
  owl: "application/rdf+xml",
};

/** At most this many `StagedTriple`s per `proposal_change` (`StagedTripleSchema.max`). */
const CHUNK_SIZE = 200;

export interface RdfImportResult {
  proposalId: string;
  staged: number;
  changes: number;
  skolemised: number;
}

function extensionOf(filename: string): string | null {
  const ext = filename.split(".").pop()?.toLowerCase();
  return ext === undefined || ext === filename.toLowerCase() ? null : ext;
}

/**
 * Groups `quads` by top-level named-subject root, each group holding every quad
 * reachable from that root through blank-node object chains — the exact walk
 * `skolemise` does internally, replicated here so it can be called once per root
 * instead of once for the whole file (which would throw on the second root's blank
 * nodes as "orphans" of the first).
 *
 * A blank node reachable from two DIFFERENT named roots is exactly the sharing
 * `skolemise` refuses — but only within one call, so splitting the file into
 * independent per-root calls would silently mint it twice instead of raising that.
 * `owner` is shared across every root's walk to catch this before any `skolemise`
 * call happens. Sharing detected from the SAME root (two paths converging on one
 * blank node under one tree) is left to `skolemise` itself, which already raises it
 * correctly once that root's group reaches it.
 *
 * Anything left over after every named root has walked — a blank node used as a
 * subject with nothing pointing at it — is a true orphan; folded into one more
 * group under a synthetic base so `skolemise` raises its own "not reachable" error
 * instead of this module inventing a second message for the same fault.
 */
function partitionByRoot(quads: readonly Quad[]): { root: string; quads: Quad[] }[] {
  const bySubject = new Map<string, Quad[]>();
  for (const q of quads) {
    const key =
      q.subject.termType === "BlankNode" ? `_:${q.subject.value}` : iriValue(q.subject);
    const list = bySubject.get(key);
    if (list) list.push(q);
    else bySubject.set(key, [q]);
  }

  const namedRoots = new Set<string>();
  for (const q of quads)
    if (q.subject.termType !== "BlankNode") namedRoots.add(iriValue(q.subject));

  const groups: { root: string; quads: Quad[] }[] = [];
  const consumed = new Set<Quad>();
  const owner = new Map<string, string>(); // blank node id -> the root that first claimed it
  for (const root of namedRoots) {
    const collected: Quad[] = [];
    const seen = new Set<string>();
    const walk = (key: string): void => {
      if (seen.has(key)) return;
      seen.add(key);
      for (const q of bySubject.get(key) ?? []) {
        collected.push(q);
        consumed.add(q);
        if (q.object.termType === "BlankNode") {
          const id = q.object.value;
          const claimedBy = owner.get(id);
          if (claimedBy !== undefined && claimedBy !== root) {
            throw new ImportError(
              `blank node _:${id} is shared between <${claimedBy}> and <${root}> — ` +
                `not a tree, cannot import`,
            );
          }
          owner.set(id, root);
          walk(`_:${id}`);
        }
      }
    };
    walk(root);
    groups.push({ root, quads: collected });
  }

  const leftover = quads.filter((q) => !consumed.has(q));
  if (leftover.length > 0)
    groups.push({ root: "urn:weave:import:orphan-check", quads: leftover });

  return groups;
}

/** `Quad_Object` also admits a quoted `Quad` (RDF-star), which has no `.value` — none
 *  of Turtle/N-Triples/RDF-XML emit one, so this is a refusal, not a real code path. */
function termToStaged(term: Quad["object"]): StagedTriple["o"] {
  if (term.termType === "Literal") {
    const datatype = term.datatype.value === XSD_STRING ? undefined : term.datatype.value;
    const lang = term.language === "" ? undefined : term.language;
    return { type: "literal", value: term.value, datatype, lang };
  }
  if (term.termType === "NamedNode" || term.termType === "BlankNode") {
    return { type: "iri", value: term.value };
  }
  throw new ImportError(`unsupported RDF term type '${term.termType}' — cannot stage`);
}

/** `Quad_Subject`/`Quad_Predicate` also admit RDF-star's `Quad`/`Variable`, neither
 *  of which parse() ever produces from Turtle/N-Triples/RDF-XML — same refusal as
 *  `termToStaged`. */
function iriValue(term: Quad["subject"] | Quad["predicate"]): string {
  if (term.termType === "NamedNode" || term.termType === "BlankNode") return term.value;
  throw new ImportError(`unsupported RDF term type '${term.termType}' — cannot stage`);
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Parses `input.text`, skolemises every blank node, and stages EVERYTHING as
 * `proposal_change` rows on ONE new branch. Named graphs inside the file are
 * flattened to the default: an import is a proposal against main, not a
 * graph-management operation. Writes no graph directly.
 */
export async function importRdf(
  x: Executor,
  input: { filename: string; text: string; author: string },
): Promise<RdfImportResult> {
  const ext = extensionOf(input.filename);
  const format = ext === null ? undefined : FORMATS[ext];
  if (format === undefined) {
    throw new ImportError(
      `'${input.filename}' has no recognised RDF extension — expected .ttl, .nt, .rdf or .owl.`,
    );
  }

  const parsed = parse(input.text, { format, base_iri: MAIN_GRAPH });
  const groups = partitionByRoot(parsed);

  const blankIds = new Set<string>();
  const resolved: Quad[] = [];
  for (const group of groups) {
    for (const q of group.quads) {
      if (q.subject.termType === "BlankNode") blankIds.add(q.subject.value);
      if (q.object.termType === "BlankNode") blankIds.add(q.object.value);
    }
    resolved.push(...skolemise(group.quads, group.root));
  }

  const triples: StagedTriple[] = resolved.map((q) => ({
    op: "add",
    s: iriValue(q.subject),
    p: iriValue(q.predicate),
    o: termToStaged(q.object),
  }));

  const proposal = await openProposal(
    `Import: ${input.filename}`,
    `RDF import of '${input.filename}' via POST /api/v1/import/rdf`,
    input.author,
    x,
  );

  const batches = chunk(triples, CHUNK_SIZE);
  for (const [index, batch] of batches.entries()) {
    const change: NewChange = {
      entity: input.filename,
      kind: "Import",
      tag: "ADD",
      note: `Imported from ${input.filename} (chunk ${String(index + 1)}/${String(batches.length)})`,
      triples: batch,
    };
    await addProposalChange(proposal.id, change, x);
  }

  return {
    proposalId: proposal.id,
    staged: triples.length,
    changes: batches.length,
    skolemised: blankIds.size,
  };
}
