/**
 * The one in-process oxigraph store, and the READ-ONLY SPARQL path.
 *
 * oxigraph is a derived read cache and is never authoritative (.SPEC.md §7):
 * Postgres holds the quads, `projection.ts` replays them in here. Nothing in this
 * module writes to Postgres, and nothing outside `projection.ts` should call
 * `getStore().add/delete` — writes go Postgres-first through `db/quads.ts`.
 *
 * ponytail: in-memory oxigraph, ceiling ~millions of triples
 * (docs/orientation/architecture.md §4). Upgrade path when it bites: an Oxigraph
 * or Fuseki server container behind the same SPARQL calls — the projection stays
 * the same, only the transport changes.
 */
import { Store } from "oxigraph";
import type { Quad, Term } from "oxigraph";

// Same globalThis trick as db/pool.ts: Next.js dev hot-reload re-evaluates modules,
// and a module-level `new Store()` would silently discard the loaded graph (and
// re-load millions of triples) on every edit.
const globalForOxigraph = globalThis as { weaveStore?: Store };

export function getStore(): Store {
  globalForOxigraph.weaveStore ??= new Store();
  return globalForOxigraph.weaveStore;
}

/**
 * Drops the store. The next `bootstrap()` sees an empty store and rebuilds it in
 * full from Postgres — the "a corrupted cache can always be thrown away" escape
 * hatch. Safe precisely because the store is never the system of record.
 */
export function dropStore(): void {
  globalForOxigraph.weaveStore = undefined;
}

export type QueryResult = boolean | Map<string, Term>[] | Quad[] | string;

const READ_FORMS = new Set(["SELECT", "ASK", "CONSTRUCT", "DESCRIBE"]);

// One leading comment line or one PREFIX/BASE declaration. Alternation is anchored,
// so `#` only matches where a comment can actually start — the `#` inside a prefix
// IRI (`<http://…#>`) is consumed by the PREFIX branch first.
const PROLOGUE_ITEM = /^(?:#[^\n]*|PREFIX\s+[^\s:]*:\s*<[^>]*>|BASE\s*<[^>]*>)/i;

/** The SPARQL form keyword, after comments and the prologue. `""` if there is none. */
export function queryForm(sparql: string): string {
  let rest = sparql.trimStart();
  for (let m = PROLOGUE_ITEM.exec(rest); m !== null; m = PROLOGUE_ITEM.exec(rest)) {
    rest = rest.slice(m[0].length).trimStart();
  }
  return /^[A-Za-z]+/.exec(rest)?.[0].toUpperCase() ?? "";
}

/**
 * ALLOWLIST, not a denylist: the form keyword must be one of the four query forms.
 * A denylist (`/\b(INSERT|DELETE|…)/`) would also reject a perfectly legal SELECT
 * whose literal happens to contain the word INSERT. Every SPARQL Update request
 * starts with INSERT/DELETE/LOAD/CLEAR/DROP/CREATE/ADD/MOVE/COPY/WITH, so an
 * allowlist on the first keyword rejects all of them with no false positives.
 */
export function isReadOnlyQuery(sparql: string): boolean {
  return READ_FORMS.has(queryForm(sparql));
}

/**
 * Read-only SPARQL (.SPEC.md §7 "Query safety": generated NL→SPARQL and MCP read
 * tools "can never write").
 *
 * The enforcement is structural, in two independent layers, neither of which is a
 * convention a caller can forget:
 *   1. This function never calls `Store.update` — the update API is not referenced
 *      anywhere in this module, so no argument value can reach it. `projection.ts`
 *      mutates the store only through `add`/`delete` from replayed Postgres rows.
 *   2. `Store.query` parses with oxigraph's *Query* grammar, which has no INSERT /
 *      DELETE / LOAD / CLEAR / DROP production at all: an update string is a parse
 *      error, not an executed update.
 * `isReadOnlyQuery` is the fast, legible failure in front of both.
 *
 * ponytail: quads live in NAMED graphs (a named graph is a branch, §7), so a query
 * must say `GRAPH <urn:weave:graph:main> { … }`; the default graph is empty on
 * purpose, so a naive `{ ?s ?p ?o }` cannot silently read across every open
 * proposal branch. Upgrade path when the caller has a branch context: take the graph
 * IRI as a third argument and pass it as oxigraph's `default_graph` option, rather than
 * turning on `use_default_graph_as_union` for everyone.
 */
export function query(sparql: string, store: Store = getStore()): QueryResult {
  if (!isReadOnlyQuery(sparql)) {
    throw new Error("read-only SPARQL path: only SELECT, ASK, CONSTRUCT, DESCRIBE");
  }
  return store.query(sparql);
}
