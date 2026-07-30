import type { Quad, Term } from "oxigraph";

import type { QueryForm, QueryResponse } from "@/lib/schemas/query";
import type { QueryResult } from "@/lib/sparql/store";

/**
 * `oxigraph` hands back live JS objects — `Map<string, Term>[]` for SELECT and
 * `Quad[]` for CONSTRUCT/DESCRIBE. `Response.json()` renders a Map as `{}`, so a
 * route that skipped this would answer 200 with the right row COUNT and no data.
 * This module is the one place that conversion happens, and it is a pure function
 * so the test can pin it without booting a store.
 */

/**
 * ponytail: a hard row cap instead of a query timeout. oxigraph runs synchronously
 * in WASM on the request thread, so an unbounded join cannot be interrupted once
 * started — the cap only stops the *serialisation* blowing up. Upgrade path when
 * someone actually runs a cartesian product: move SPARQL onto an Oxigraph server
 * container (the ceiling `store.ts` already names) and use its query timeout.
 */
export const ROW_CAP = 200;

/** SELECT rows: `Map<var, Term>` → plain object of lexical values. */
function bindings(raw: QueryResult): Pick<QueryResponse, "vars" | "rows" | "truncated"> {
  const maps = raw as Map<string, Term>[];
  const rows = maps
    .slice(0, ROW_CAP)
    .map((map) => Object.fromEntries([...map].map(([name, term]) => [name, term.value])));
  /*
   * ponytail: variable names come from the rows, not from the query's SELECT list,
   * because oxigraph's JS binding does not expose the projection. Consequence: a
   * variable that is unbound in EVERY row is not listed, and a zero-row result has
   * no columns at all. Upgrade path if that matters: parse the projection, or move
   * to the SPARQL JSON results format which carries `head.vars`.
   */
  const vars = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return { vars, rows, truncated: maps.length > ROW_CAP };
}

export function serializeResult(
  form: QueryForm,
  raw: QueryResult,
  tookMs: number,
): QueryResponse {
  if (form === "ASK") return { form, tookMs, boolean: raw === true, truncated: false };
  if (form === "SELECT") return { form, tookMs, ...bindings(raw) };
  const quads = raw as Quad[];
  return {
    form,
    tookMs,
    triples: quads.slice(0, ROW_CAP).map((quad) => ({
      s: quad.subject.value,
      p: quad.predicate.value,
      o: quad.object.value,
    })),
    truncated: quads.length > ROW_CAP,
  };
}
