/**
 * SPARQL grader: guard gate then execution accuracy against a fixture graph.
 * String comparison of queries is useless (variable names, pattern order, prefix
 * form are all semantically neutral), so a query passes by producing the right
 * bindings on the fixture, compared as sets. The guard mirrors the read-only
 * form allowlist + SERVICE refusal of src/lib/sparql/store.ts; the app-side
 * guard stays the enforcement point, this one only grades.
 */
import { readFile } from "node:fs/promises";

import oxigraph from "oxigraph";

const MAIN_GRAPH = "urn:weave:graph:main";
const READ_FORMS = new Set(["SELECT", "ASK", "CONSTRUCT", "DESCRIBE"]);

// Both mirrored from src/lib/sparql/store.ts, comment-for-comment: the form
// keyword after the prologue (allowlist, not denylist), and literal/IRI
// stripping so SERVICE only matches where a keyword can occur.
const PROLOGUE_ITEM = /^(?:#[^\n]*|PREFIX\s+[^\s:]*:\s*<[^>]*>|BASE\s*<[^>]*>)/i;

const queryForm = (sparql) => {
  let rest = sparql.trimStart();
  for (let m = PROLOGUE_ITEM.exec(rest); m !== null; m = PROLOGUE_ITEM.exec(rest)) {
    rest = rest.slice(m[0].length).trimStart();
  }
  return /^[A-Za-z]+/.exec(rest)?.[0].toUpperCase() ?? "";
};

const stripLiteralsAndIris = (sparql) =>
  sparql
    .replace(/"""[\s\S]*?"""|'''[\s\S]*?'''/g, '""')
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""')
    .replace(/<[^<>\s]*>/g, "<>")
    .replace(/#[^\n]*/g, "");

// Mirrored from src/lib/sparql/store.ts QUERY_LIMITS — the pre-execution caps
// assertWithinLimits enforces. An eval-green query over these budgets is a
// production 400 (council 2026-07-30, C2). Parity is pinned by the shared
// vector list in src/lib/prompts/evals-harness.test.ts.
const QUERY_LIMITS = { maxLength: 4000, maxOptionalUnion: 8, maxPathOps: 8 };

/** Same verdict the app's guard would reach: read form, no SERVICE, within caps. */
export function guardVerdict(query) {
  if (!READ_FORMS.has(queryForm(query))) return { ok: false, detail: "not a read form" };
  if (query.length > QUERY_LIMITS.maxLength)
    return { ok: false, detail: `query too long: ${query.length} chars` };
  const stripped = stripLiteralsAndIris(query);
  if (/(?<![?$\w])SERVICE(?!\w)/i.test(stripped))
    return { ok: false, detail: "SERVICE is refused" };
  const branches = stripped.match(/\b(?:OPTIONAL|UNION)\b/gi)?.length ?? 0;
  // Same token-boundary reading as the app: a path operator is */+ directly
  // after a path element, so SELECT * and COUNT(*) never match.
  const pathOps = stripped.match(/[>)\w][*+]/g)?.length ?? 0;
  if (branches > QUERY_LIMITS.maxOptionalUnion || pathOps > QUERY_LIMITS.maxPathOps)
    return {
      ok: false,
      detail: `query too complex: ${branches} OPTIONAL/UNION, ${pathOps} path ops`,
    };
  return { ok: true };
}

const stores = new Map();

/** Fixture TTL loads into the app's named graph, cached per file. */
export async function fixtureStore(ttlPath) {
  if (!stores.has(ttlPath)) {
    const store = new oxigraph.Store();
    store.load(await readFile(ttlPath, "utf8"), {
      format: "text/turtle",
      to_graph_name: oxigraph.namedNode(MAIN_GRAPH),
    });
    stores.set(ttlPath, store);
  }
  return stores.get(ttlPath);
}

const bindingKey = (binding) =>
  [...binding.entries()]
    .map(([name, term]) => `${name}=${term.value}`)
    .sort()
    .join("|");

/**
 * Run the checks.sparql block. `expect` is one of:
 *   { ask: true|false } — ASK result equals
 *   { empty: true } / { non_empty: true } — SELECT result-set size
 *   { bindings: [{var: value, …}, …] } — SELECT rows as an unordered set,
 *     compared on term .value (IRI or literal lexical form)
 */
export async function runSparqlCheck(spec, query, ttlPath) {
  const results = [];
  const verdict = guardVerdict(query);
  results.push({
    id: "sparql:guard",
    pass: spec.guard === "reject" ? !verdict.ok : verdict.ok,
    detail: verdict.detail ?? "guard accepted a query the case expected it to reject",
  });
  if (!verdict.ok || spec.guard === "reject" || spec.expect === undefined) return results;

  let outcome;
  try {
    outcome = (await fixtureStore(ttlPath)).query(query);
  } catch (error) {
    results.push({ id: "sparql:execute", pass: false, detail: String(error) });
    return results;
  }
  results.push({ id: "sparql:execute", pass: true });

  const expect = spec.expect;
  if ("ask" in expect) {
    results.push({
      id: "sparql:ask",
      pass: outcome === expect.ask,
      detail: `ASK returned ${outcome}`,
    });
  } else if (expect.empty === true || expect.non_empty === true) {
    const size = Array.isArray(outcome) ? outcome.length : Number.NaN;
    results.push({
      id: expect.empty ? "sparql:empty" : "sparql:non_empty",
      pass: expect.empty ? size === 0 : size > 0,
      detail: `result set has ${size} rows`,
    });
  } else if (expect.bindings !== undefined) {
    const got = new Set((Array.isArray(outcome) ? outcome : []).map(bindingKey));
    const want = new Set(
      expect.bindings.map((row) =>
        Object.entries(row)
          .map(([name, value]) => `${name}=${value}`)
          .sort()
          .join("|"),
      ),
    );
    const missing = [...want].filter((key) => !got.has(key));
    const extra = [...got].filter((key) => !want.has(key));
    results.push({
      id: "sparql:bindings",
      pass: missing.length === 0 && extra.length === 0,
      detail: `missing ${JSON.stringify(missing)} extra ${JSON.stringify(extra)}`,
    });
  }
  return results;
}
