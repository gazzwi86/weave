/**
 * The killable SPARQL executor (.SPEC.md §10 P5 decisions). oxigraph runs
 * synchronously in WASM and cannot be interrupted, so generated/MCP queries run
 * HERE, in a forked child the parent can SIGKILL when a query exceeds its time
 * budget — the web process never blocks on a hostile join.
 *
 * Plain .mjs, self-contained: the standalone image ships compiled route code but
 * not src/*.ts, so this file imports only node_modules (pg, oxigraph) and inlines
 * its two pieces of borrowed logic. KEEP IN SYNC comments mark them.
 *
 * ponytail: the store is rebuilt from Postgres per query — at demo scale (<10k
 * quads) that is milliseconds and buys zero staleness with zero replay logic.
 * Upgrade path when the graph grows: hold the store and replay change_log past a
 * watermark, as src/lib/sparql/projection.ts does.
 */
import pg from "pg";
import oxigraph from "oxigraph";

// KEEP IN SYNC with src/lib/sparql/projection.ts (QUAD_TERMS + TERM_JOINS).
const SELECT_ALL_QUADS = `
  SELECT gt.kind AS g_kind, gt.lexical AS g_lexical,
         st.kind AS s_kind, st.lexical AS s_lexical,
         pt.lexical AS p_lexical,
         ot.kind AS o_kind, ot.lexical AS o_lexical,
         dt.lexical AS o_datatype, ot.lang AS o_lang
  FROM quad c
  JOIN term gt ON gt.id = c.g
  JOIN term st ON st.id = c.s
  JOIN term pt ON pt.id = c.p
  JOIN term ot ON ot.id = c.o
  LEFT JOIN term dt ON dt.id = ot.datatype_id`;

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });

// KEEP IN SYNC with src/lib/sparql/terms.ts (toOxiQuad): kind 0 iri | 1 bnode | 2 literal.
function term(kind, lexical, datatype, lang) {
  if (kind === 0) return oxigraph.namedNode(lexical);
  if (kind === 1) return oxigraph.blankNode(lexical);
  if (lang !== null && lang !== undefined) return oxigraph.literal(lexical, lang);
  if (datatype) return oxigraph.literal(lexical, oxigraph.namedNode(datatype));
  return oxigraph.literal(lexical);
}

async function buildStore() {
  const { rows } = await pool.query(SELECT_ALL_QUADS);
  const store = new oxigraph.Store();
  for (const r of rows) {
    store.add(
      oxigraph.quad(
        term(r.s_kind, r.s_lexical),
        oxigraph.namedNode(r.p_lexical),
        term(r.o_kind, r.o_lexical, r.o_datatype, r.o_lang),
        term(r.g_kind, r.g_lexical),
      ),
    );
  }
  return store;
}

// KEEP IN SYNC with src/app/api/v1/query/serialize.ts (ROW_CAP and shapes).
const ROW_CAP = 200;

function serialize(form, raw, tookMs) {
  if (form === "ASK") return { form, tookMs, boolean: raw === true, truncated: false };
  if (form === "SELECT") {
    const rows = raw
      .slice(0, ROW_CAP)
      .map((map) => Object.fromEntries([...map].map(([name, t]) => [name, t.value])));
    const vars = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    return { form, tookMs, vars, rows, truncated: raw.length > ROW_CAP };
  }
  return {
    form,
    tookMs,
    triples: raw
      .slice(0, ROW_CAP)
      .map((q) => ({ s: q.subject.value, p: q.predicate.value, o: q.object.value })),
    truncated: raw.length > ROW_CAP,
  };
}

process.on("message", async ({ id, sparql, form }) => {
  try {
    const started = Date.now();
    const store = await buildStore();
    const result = store.query(sparql);
    process.send({
      id,
      ok: true,
      response: serialize(form, result, Date.now() - started),
    });
  } catch (e) {
    process.send({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
});

process.send({ ready: true });
