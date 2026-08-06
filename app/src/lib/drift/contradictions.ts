/**
 * The one LLM-backed drift check: does an edge's `weave:rationale` still agree
 * with what the wiki says? Mechanical checks (checks.ts) run first and need no
 * model; this is the judgement call prompts/drift.detect.md asks for.
 */
import { z } from "zod";

import { complete, isAiConfigError, unfenceJson } from "../ai/complete";
import { modelTools } from "../ai/tools";
import { captureAnchor } from "../annotation/anchor";
import { getPool, type Executor } from "../db/pool";
import { jobPrincipal } from "../jobs/principal";
import { renderPrompt } from "../prompts";
import { wikiPage } from "../store/wiki";

import { B, MAIN_GRAPH, RDF, RDFS, W } from "../store/triples";

export interface ContradictionFinding {
  kind: "contradiction";
  subjectIri: string;
  detail: string;
  quote: string;
  wikiPath: string;
  sentence: string;
}

interface EdgeRow {
  stmt: string;
  v: Partial<Record<string, string>>;
}

const EDGES_SQL = `
  WITH stmts AS (
    SELECT qd.s FROM quad qd
    JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
    JOIN term pt ON pt.id = qd.p AND pt.lexical = $2
  ),
  props AS (
    SELECT st.lexical AS s, pt.lexical AS p, ot.lexical AS o
    FROM quad qd
    JOIN term st ON st.id = qd.s
    JOIN term pt ON pt.id = qd.p
    JOIN term ot ON ot.id = qd.o
    WHERE qd.s IN (SELECT s FROM stmts)
  )
  SELECT s AS stmt, jsonb_object_agg(p, o) AS v FROM props GROUP BY s`;

// One row per (iri, predicate) for label + nodeId together — the wiki join needs
// nodeId (frontmatter `resource` stores weave:nodeId, not the label or the IRI).
const NODE_PROPS_SQL = `
  SELECT st.lexical AS iri, pt.lexical AS p, ot.lexical AS o FROM quad qd
  JOIN term gt ON gt.id = qd.g AND gt.lexical = $1
  JOIN term pt ON pt.id = qd.p AND pt.lexical = ANY($2)
  JOIN term st ON st.id = qd.s AND st.lexical = ANY($3)
  JOIN term ot ON ot.id = qd.o`;

interface Edge {
  id: string;
  subjectIri: string;
  objectIri: string;
  connectorIri: string;
  sourceLabel: string;
  targetLabel: string;
  sourceNodeId: string;
  targetNodeId: string;
  rationale: string;
}

interface RawEdge {
  id: string;
  subjectIri: string;
  objectIri: string;
  connectorIri: string;
  rationale: string;
}

async function edgesWithRationale(x: Executor): Promise<Edge[]> {
  const { rows } = await x.query<EdgeRow>(EDGES_SQL, [MAIN_GRAPH, `${W}rationale`]);
  const raw: RawEdge[] = [];
  for (const r of rows) {
    const subjectIri = r.v[`${RDF}subject`];
    const objectIri = r.v[`${RDF}object`];
    const connectorIri = r.v[`${RDF}predicate`];
    const rationale = r.v[`${W}rationale`];
    if (!subjectIri || !objectIri || !connectorIri || !rationale) continue;
    raw.push({
      id: r.stmt.slice(`${B}edge/`.length),
      subjectIri,
      objectIri,
      connectorIri,
      rationale,
    });
  }
  const iris = [...new Set(raw.flatMap((e) => [e.subjectIri, e.objectIri]))];
  if (iris.length === 0) return [];
  const { rows: propRows } = await x.query<{ iri: string; p: string; o: string }>(
    NODE_PROPS_SQL,
    [MAIN_GRAPH, [`${RDFS}label`, `${W}nodeId`], iris],
  );
  const labels = new Map<string, string>();
  const nodeIds = new Map<string, string>();
  for (const row of propRows) {
    if (row.p === `${RDFS}label`) labels.set(row.iri, row.o);
    else nodeIds.set(row.iri, row.o);
  }
  return raw.map((e) => ({
    ...e,
    sourceLabel: labels.get(e.subjectIri) ?? e.subjectIri,
    targetLabel: labels.get(e.objectIri) ?? e.objectIri,
    sourceNodeId: nodeIds.get(e.subjectIri) ?? e.subjectIri,
    targetNodeId: nodeIds.get(e.objectIri) ?? e.objectIri,
  }));
}

// The `resource` frontmatter key stores short node ids (weave:nodeId), not IRIs —
// verified against seed/data/wiki.json (`"entities": ["act-gm", "dom-foh"]`).
const WIKI_SQL = `
  SELECT p.path, p.body FROM wiki_page p, jsonb_array_elements_text($1::jsonb) node_id
  WHERE p.frontmatter->'resource' ? node_id`;

interface WikiExcerpt {
  path: string;
  paragraph: string;
}

async function wikiExcerpts(nodeIds: string[], x: Executor): Promise<WikiExcerpt[]> {
  if (nodeIds.length === 0) return [];
  const { rows } = await x.query<{ path: string; body: string }>(WIKI_SQL, [
    JSON.stringify(nodeIds),
  ]);
  return rows.flatMap((r) =>
    r.body.split("\n\n").map((paragraph) => ({ path: r.path, paragraph })),
  );
}

const ContradictionsSchema = z.object({
  contradictions: z.array(
    z.object({
      edge_id: z.string(),
      rationale_quote: z.string(),
      wiki_quote: z.string(),
      wiki_path: z.string(),
      explanation: z.string(),
    }),
  ),
});

/**
 * `{ reason }` instead of a findings array: the model layer refused or failed
 * in a way a person can act on (no key, wrong tier, timeout, empty output —
 * see isAiConfigError). `reason` is that error's own message, already written
 * for a person to read.
 */
export interface ContradictionsDegraded {
  reason: string;
}

/**
 * Runs the LLM contradiction check. Returns `{ reason }` (not an empty array)
 * when the model layer could not answer — the caller records the run as
 * "degraded" with the reason attached, distinct from a genuine zero-findings
 * result.
 *
 * BOTH INPUTS STAY PRECOMPUTED, for two different reasons.
 *
 * `edges_with_rationale` is the work list: no read tool enumerates "every edge that
 * records a rationale", and this job is defined as checking all of them. Handing the
 * model a tool and hoping it discovers the same set would be a worse job, not a
 * fresher one.
 *
 * `wiki_excerpts` is the second operand of a pairwise comparison, not a snapshot of
 * something the model would otherwise look up: the whole task is "does THIS text
 * disagree with THAT text". Fetching it per edge would also cost two steps an edge
 * against MAX_STEPS = 6, so the check would silently stop after the third edge.
 *
 * The tools cover what the precomputation cannot reach. `get_wiki_page` returns the
 * whole page, because the excerpts are shredded on blank lines and a paragraph read
 * alone can invert its own meaning. `search` finds pages that discuss an entity in
 * prose without naming it in `frontmatter.resource`, which is the join WIKI_SQL uses
 * and therefore the set of pages it can never return.
 */
export async function checkContradictions(
  x: Executor = getPool(),
  requestedBy: string | null = null,
): Promise<ContradictionFinding[] | ContradictionsDegraded> {
  const edges = await edgesWithRationale(x);
  if (edges.length === 0) return [];

  const excerpts = await wikiExcerpts(
    [...new Set(edges.flatMap((e) => [e.sourceNodeId, e.targetNodeId]))],
    x,
  );

  const edgesText = edges
    .map(
      (e) =>
        `- id: ${e.id}, source: ${e.sourceLabel}, connector: ${e.connectorIri.slice(B.length)}, target: ${e.targetLabel}, rationale: "${e.rationale}"`,
    )
    .join("\n");
  const wikiText = excerpts.map((ex) => `### ${ex.path}\n${ex.paragraph}`).join("\n\n");

  const { meta, text } = await renderPrompt("drift.detect", {
    edges_with_rationale: edgesText,
    wiki_excerpts: wikiText || "(no wiki pages reference these entities)",
  });

  const principal = await jobPrincipal(requestedBy, x);
  let raw: string;
  try {
    raw = (
      await complete(meta.tier, text, x, {
        tools: modelTools({ principal, x }, meta.tools),
        surface: "drift.detect",
        principal,
      })
    ).text;
  } catch (e) {
    if (isAiConfigError(e)) return { reason: e.message };
    throw e;
  }

  const parsed = ContradictionsSchema.parse(JSON.parse(unfenceJson(raw)));
  const bySubject = new Map(edges.map((e) => [e.id, e]));

  // wiki_quote is never true by construction — the model can fabricate it, and a
  // fabricated quote reaching a steward reads as evidence, not a guess. Verify it
  // against the real page before a finding is built, reusing captureAnchor's own
  // "whitespace-normalised, case-exact" rule (annotation/anchor.ts) rather than a
  // second definition of "genuinely quoted" that could disagree with it — the same
  // rule the eval harness's json_strings_in now applies to this same field.
  //
  // One page fetch per DISTINCT wiki_path a finding names, cached for the run:
  // findings routinely repeat a path (several contradictions off the same page),
  // and the model already paid to read pages it cited via get_wiki_page — this is
  // one more SQL SELECT per unique path, not a second model call.
  const pageCache = new Map<string, string | null>();
  const pageBody = async (path: string): Promise<string | null> => {
    const cached = pageCache.get(path);
    if (cached !== undefined) return cached;
    const page = await wikiPage(path, x);
    const body = page === null ? null : page.body.join("\n\n");
    pageCache.set(path, body);
    return body;
  };

  const findings: ContradictionFinding[] = [];
  for (const c of parsed.contradictions) {
    const edge = bySubject.get(c.edge_id);
    if (!edge) continue;
    const body = await pageBody(c.wiki_path);
    if (body === null || captureAnchor(body, c.wiki_quote) === null) {
      // Dropped, not failed: the same treatment an unrecognised edge_id already
      // gets a few lines up, and the reviewer's complaint was specifically about
      // a fabrication being PRESENTED as fact — dropping it is silence, which is
      // what the other two AI validation paths already do on a bad result. A
      // console line keeps it out of the steward's queue without hiding it from
      // whoever reads job logs.
      console.warn(
        `drift: rejected wiki_quote for edge ${c.edge_id} — not found at '${c.wiki_path}'`,
      );
      continue;
    }
    findings.push({
      kind: "contradiction",
      subjectIri: edge.subjectIri,
      detail: c.explanation,
      quote: c.rationale_quote,
      wikiPath: c.wiki_path,
      sentence: `${edge.sourceLabel} → ${edge.targetLabel}: the recorded rationale may no longer match the wiki. ${c.explanation}`,
    });
  }
  return findings;
}
