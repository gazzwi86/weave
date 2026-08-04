// @vitest-environment node
/**
 * THE ROUND TRIP, end to end, against the live database (council items 7, 8, 9):
 * open a branch → stage into it → read it over main → validate it → be BLOCKED by the
 * SHACL gate → fix → merge → see main change, the branch survive, and the PROV-O
 * activities answer SPARQL.
 *
 * EVERYTHING RUNS IN ONE TRANSACTION THAT IS ROLLED BACK, and that is not tidiness —
 * `provenance` has a BEFORE UPDATE OR DELETE trigger that raises, so a committed run
 * would leave ledger rows in the demo database that nothing can ever remove.
 * Consequently every read goes through `tx` or through a view store built from `tx`.
 * NEVER through the global oxigraph store: the projection replays committed
 * `change_log` rows only, so it cannot see anything this test writes, and "make it pass
 * by committing" is exactly the wrong fix.
 *
 * The forced violation is chosen from the seeded shapes at runtime rather than
 * hard-coded, so a rewrite of the shape vocabulary changes which shape blocks the
 * merge, not whether the test still proves the gate.
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { matchQuads } from "../db/quads";
import { internTerm } from "../db/terms";
import { validateGraph } from "../shacl";
import type { CompiledShape } from "../shacl/parse";
import { parseShapes } from "../shacl/parse";
import {
  delGraph,
  loadBranchView,
  loadGraph,
  loadPolicyStore,
  queryBranch,
} from "../sparql/branch";
import { query } from "../sparql/store";

import { mergeProposal } from "./merge";
import { addProposalChange, setChangeStatus } from "./proposals";
import { projectProvenance, PROV_GRAPH } from "./provenance";
import { iri, lit, MAIN_GRAPH, RDF, RDFS, W } from "./triples";

const ID = "roundtrip-probe";
const BRANCH = `urn:weave:branch:${ID}`;
// Deliberately NOT the author ("Rod Sampera"): a merge is attributed to whoever pressed
// merge, and the two being different is the only way that assertion means anything.
const MERGER = "Ilse Beek";
const ALL = { limit: 5000, offset: 0 };

const log = (...parts: unknown[]): void => {
  console.log(...parts);
};

const rows = (result: unknown): Map<string, { value: string }>[] =>
  result as Map<string, { value: string }>[];

describe.skipIf(!process.env.DATABASE_URL)("branch round trip (Postgres)", () => {
  let tx: PoolClient;

  beforeAll(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
  });
  afterAll(async () => {
    await tx.query("ROLLBACK");
    tx.release();
    await getPool().end();
  });

  // Shared across the steps below: vitest runs a file's tests in order, and every one
  // of them is a step of ONE round trip in ONE transaction. Splitting them is what keeps
  // each step readable (and each function under the complexity ceiling); it is not four
  // independent tests.
  let gateShape: CompiledShape;
  let probe: { kind: "iri"; value: string };
  let stagedQuads = 0;

  it("opens a branch and stages an ADD as real quads in the branch graph", async () => {
    // ---------------------------------------------------------------- open a branch
    const graphId = await internTerm(tx, iri(BRANCH));
    await tx.query(
      `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
       VALUES ($1, $2, $3, $4, $5, 'today')`,
      [
        ID,
        graphId,
        "Round-trip probe",
        "Rod Sampera",
        "Prove the branch → validate → merge → provenance round trip.",
      ],
    );
    log(`\n[1] opened proposal '${ID}' on <${BRANCH}>`);

    // A violation-severity min-count shape decides what the probe must be missing.
    const shapes = parseShapes(await loadPolicyStore(tx));
    const found = shapes.find(
      (s: CompiledShape) =>
        s.severity === "Violation" &&
        s.constraint.component === "sh:MinCountConstraintComponent",
    );
    expect(found).toBeDefined();
    if (found === undefined) return;
    gateShape = found;
    log(
      `    gate shape: ${gateShape.id} — targets kind '${gateShape.targetKind}', ` +
        `requires ${gateShape.path.inverse ? "inverse " : ""}<${gateShape.path.predicate}>`,
    );

    // ------------------------------------------------- stage an ADD into the branch
    const staged = await addProposalChange(
      ID,
      {
        entity: "Round-trip probe entity",
        kind: gateShape.targetKind,
        tag: "ADD",
        note: "staged by the round-trip test",
      },
      tx,
    );
    expect(staged).not.toBeNull();
    // A merge replays the ACCEPTED changes and nothing else (store/merge.ts), so the
    // round trip has to review its own change before it can merge it. Everything below
    // this line is about the branch, not about review — this is the one line of review.
    await setChangeStatus(ID, 0, "accepted", undefined, "Rod Sampera", tx);
    probe = iri(
      `https://ont.bellbird.coffee/${gateShape.targetKind}/round-trip-probe-entity`,
    );

    const inBranch = await matchQuads(tx, { g: iri(BRANCH) }, ALL);
    const inMain = await matchQuads(tx, { g: iri(MAIN_GRAPH), s: probe }, ALL);
    log(`\n[2] staged ADD → ${String(inBranch.total)} quad(s) in the branch graph:`);
    for (const q of inBranch.rows) log(`      ${q.s.value} ${q.p.value} ${q.o.value}`);
    log(`    quads about the probe in main: ${String(inMain.total)}`);
    stagedQuads = inBranch.total;
    expect(inBranch.total).toBeGreaterThan(0);
    expect(inMain.total).toBe(0);
  });

  it("reads the branch over main: the delta joins main's class definitions", async () => {
    // ------------------ the branch alone cannot answer: it defines no class (item 7)
    const bareBranch = await loadGraph(tx, BRANCH);
    const definesClasses =
      query(`ASK { GRAPH <${BRANCH}> { ?c <${W}kindId> ?k } }`, bareBranch) === true;
    const unionDefines =
      query(
        `ASK { GRAPH <${BRANCH}> { ?c <${W}kindId> ?k } }`,
        await loadBranchView(tx, BRANCH),
      ) === true;
    log(
      `\n[3] class definitions visible in the RAW branch graph: ${String(definesClasses)}` +
        `  ← this is why validate.ts threw on a branch` +
        `\n    class definitions visible in read(branch): ${String(unionDefines)}`,
    );
    expect(definesClasses).toBe(false);
    expect(unionDefines).toBe(true);

    // ---------------------------- SPARQL over the branch sees delta AND main's schema
    const joined = rows(
      await queryBranch(
        tx,
        BRANCH,
        `SELECT ?class ?kind WHERE { GRAPH <${BRANCH}> {
           <${probe.value}> <${RDF}type> ?class . ?class <${W}kindId> ?kind } }`,
      ),
    );
    log(
      `\n[4] SPARQL over read(branch) joins the staged node to main's class definition:` +
        `\n      ?class = ${joined[0]?.get("class")?.value ?? "—"}` +
        `  ?kind = ${joined[0]?.get("kind")?.value ?? "—"}`,
    );
    expect(joined).toHaveLength(1);
    expect(joined[0].get("kind")?.value).toBe(gateShape.targetKind);

    // ------------------------------------------- SHACL validates the branch (item 7)
    const branchView = await loadBranchView(tx, BRANCH);
    const branchReport = await validateGraph(tx, branchView, BRANCH);
    log(
      `\n[5] SHACL over read(branch): ${JSON.stringify(branchReport.stats)} — ` +
        `${String(branchReport.shapes.length)} shape(s) ran, no throw`,
    );
    expect(branchReport.shapes.length).toBeGreaterThan(0);
  });

  it("blocks the merge on the Violation the branch introduces, writing nothing", async () => {
    // --------------------------------------------------------- the gate blocks merge
    const refused = await mergeProposal(ID, MERGER, {}, tx);
    log(
      `\n[6] merge attempt: merged=${String(refused?.merged)} ` +
        `blocking=${String(refused?.blocking.length)}`,
    );
    for (const r of refused?.blocking ?? []) {
      log(
        `      ${r.sourceShape} ${r.resultSeverity} on ${r.focusNode} (${r.resultPath})`,
      );
    }
    expect(refused?.merged).toBe(false);
    expect(refused?.blocking.map((r) => r.focusNode)).toContain(probe.value);
    const stillOpen = await tx.query<{ status: string }>(
      `SELECT status FROM proposal WHERE id = $1`,
      [ID],
    );
    const untouchedMain = await matchQuads(tx, { g: iri(MAIN_GRAPH), s: probe }, ALL);
    log(
      `    after the refusal: proposal status='${stillOpen.rows[0].status}', ` +
        `probe quads in main=${String(untouchedMain.total)}`,
    );
    expect(stillOpen.rows[0].status).toBe("open");
    expect(untouchedMain.total).toBe(0);
  });

  it("merges once fixed: main changes and the branch stays queryable", async () => {
    // ------------------------------------------------------------- fix, on the branch
    const fix = gateShape.path.inverse
      ? { s: iri("urn:weave:test:fixer"), p: iri(gateShape.path.predicate), o: probe }
      : { s: probe, p: iri(gateShape.path.predicate), o: lit("fixed on the branch") };
    // Staged as a CHANGE, not as bare quads on the branch: merge replays what an
    // accepted `proposal_change` recorded, so a quad no change owns merges nowhere.
    await addProposalChange(
      ID,
      {
        entity: "Round-trip probe entity",
        kind: gateShape.targetKind,
        tag: "MOD",
        note: "the fix the gate demanded",
        triples: [
          {
            op: "add",
            s: fix.s.value,
            p: fix.p.value,
            o:
              fix.o.kind === "literal"
                ? { type: "literal", value: fix.o.value }
                : { type: "iri", value: fix.o.value },
          },
        ],
      },
      tx,
    );
    await setChangeStatus(ID, 1, "accepted", undefined, "Rod Sampera", tx);
    log(`\n[7] staged the fix: ${fix.s.value} ${fix.p.value} ${fix.o.value}`);

    // ------------------------------------------------------------------------- merge
    const merged = await mergeProposal(ID, MERGER, {}, tx);
    log(
      `\n[8] merge: merged=${String(merged?.merged)} added=${String(merged?.added)} ` +
        `removed=${String(merged?.removed)} report=${JSON.stringify(merged?.report.stats)}`,
    );
    expect(merged?.merged).toBe(true);
    expect(merged?.added).toBeGreaterThan(0);

    // ------------------------------------- main changed; the branch is still queryable
    const nowInMain = await matchQuads(tx, { g: iri(MAIN_GRAPH), s: probe }, ALL);
    const branchAfter = await matchQuads(tx, { g: iri(BRANCH) }, ALL);
    const status = await tx.query<{ status: string; merged_label: string }>(
      `SELECT status, merged_label FROM proposal WHERE id = $1`,
      [ID],
    );
    log(`\n[9] main now holds ${String(nowInMain.total)} quad(s) about the probe:`);
    for (const q of nowInMain.rows) log(`      ${q.s.value} ${q.p.value} ${q.o.value}`);
    log(
      `    branch graph still holds ${String(branchAfter.total)} quad(s) — kept, per §7` +
        `\n    proposal: status='${status.rows[0].status}' merged='${status.rows[0].merged_label}'`,
    );
    expect(nowInMain.total).toBeGreaterThan(0);
    expect(branchAfter.total).toBe(stagedQuads + 1);
    expect(status.rows[0].status).toBe("merged");

    const branchStillReads = rows(
      await queryBranch(
        tx,
        BRANCH,
        `SELECT ?p WHERE { GRAPH <${BRANCH}> { <${probe.value}> ?p ?o } }`,
      ),
    );
    expect(branchStillReads.length).toBeGreaterThan(0);
  });

  it("answers SPARQL over urn:weave:graph:prov with the PROV-O it recorded", async () => {
    // ------------------------------------------------------- PROV-O, read in SPARQL
    const projected = await projectProvenance(tx);
    const provView = await loadGraph(tx, PROV_GRAPH);
    const activities = rows(
      query(
        `PREFIX prov: <http://www.w3.org/ns/prov#>
         PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
         SELECT ?type ?label ?agent ?behalf ?plan WHERE { GRAPH <${PROV_GRAPH}> {
           ?a a prov:Activity ; rdfs:label ?label ;
              <${W}activityType> ?type ;
              prov:qualifiedAssociation ?assoc .
           ?assoc prov:agent ?ag .
           ?ag rdfs:label ?agent .
           OPTIONAL { ?d a prov:Delegation ; prov:hadActivity ?a ; prov:agent ?on .
                      ?on rdfs:label ?behalf }
           OPTIONAL { ?assoc prov:hadPlan ?pl . ?pl rdfs:comment ?plan }
           FILTER(?type IN ("edit", "merge"))
         } } ORDER BY ?label`,
        provView,
      ),
    );
    const mine = activities.filter((b) =>
      (b.get("label")?.value ?? "").includes("Round-trip probe"),
    );
    log(
      `\n[10] urn:weave:graph:prov — ${String(projected)} quad(s) projected from the ledger;` +
        ` ${String(activities.length)} prov:Activity rows answered SPARQL. This run's:`,
    );
    for (const b of mine) {
      log(
        `      [${b.get("type")?.value ?? ""}] ${b.get("label")?.value ?? ""}` +
          `\n         prov:agent            ${b.get("agent")?.value ?? "—"}` +
          `\n         prov:actedOnBehalfOf  ${b.get("behalf")?.value ?? "— (a human's own act)"}` +
          `\n         prov:hadPlan          ${b.get("plan")?.value ?? "—"}`,
      );
    }
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(mine.some((b) => b.get("behalf")?.value === "Rod Sampera")).toBe(true);
    // The merge is the MERGER's act, not the author's — §4, and the bug fixed 2026-07-26.
    const mergeAct = mine.find((b) => b.get("type")?.value === "merge");
    expect(mergeAct?.get("agent")?.value).toBe(MERGER);
    expect(mine.every((b) => (b.get("plan")?.value ?? "").length > 0)).toBe(true);
  });

  // The other half of a delta: a retraction is not a quad, so it lives in the branch's
  // tombstone graph and merge replays it as a DELETE from main.
  it("stages a DEL as tombstones, hides it from read(branch), and removes it on merge", async () => {
    const shapes = parseShapes(await loadPolicyStore(tx));
    const gated = shapes.filter((s: CompiledShape) => s.severity === "Violation");
    // A subject no violation shape targets and with no outgoing IRI edges but its type,
    // so deleting it cannot make some other node fail a shape.
    const pick = await tx.query<{ iri: string; label: string }>(
      `SELECT st.lexical AS iri, ol.lexical AS label
       FROM quad q
       JOIN term g ON g.id = q.g AND g.lexical = $1
       JOIN term p ON p.id = q.p AND p.lexical = $2
       JOIN term st ON st.id = q.s
       JOIN quad kq ON kq.s = q.o
       JOIN term kp ON kp.id = kq.p AND kp.lexical = $3
       JOIN term kid ON kid.id = kq.o AND kid.lexical <> ALL ($4::text[])
       JOIN quad lq ON lq.s = q.s AND lq.g = q.g
       JOIN term lp ON lp.id = lq.p AND lp.lexical = $5
       JOIN term ol ON ol.id = lq.o
       WHERE NOT EXISTS (
         SELECT 1 FROM quad o2 JOIN term ot ON ot.id = o2.o
         JOIN term op ON op.id = o2.p
         WHERE o2.s = q.s AND o2.g = q.g AND ot.kind = 0 AND op.lexical <> $2)
       LIMIT 1`,
      [
        MAIN_GRAPH,
        `${RDF}type`,
        `${W}kindId`,
        gated.map((s: CompiledShape) => s.targetKind),
        `${RDFS}label`,
      ],
    );
    const victim = pick.rows[0];
    expect(victim).toBeDefined();

    const id = "roundtrip-del";
    const branch = `urn:weave:branch:${id}`;
    const graphId = await internTerm(tx, iri(branch));
    await tx.query(
      `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
       VALUES ($1, $2, 'Round-trip retraction', 'Rod Sampera', 'Prove DEL.', 'today')`,
      [id, graphId],
    );
    const before = await matchQuads(tx, { g: iri(MAIN_GRAPH), s: iri(victim.iri) }, ALL);
    log(
      `\n[11] retracting <${victim.iri}> ("${victim.label}") — ` +
        `${String(before.total)} quad(s) in main`,
    );

    await addProposalChange(
      id,
      {
        entity: victim.label,
        kind: "n/a",
        tag: "DEL",
        note: "retracted by the round trip",
      },
      tx,
    );
    await setChangeStatus(id, 0, "accepted", undefined, "Rod Sampera", tx);
    const tombstones = await matchQuads(tx, { g: iri(delGraph(branch)) }, ALL);
    const hidden =
      query(
        `ASK { GRAPH <${branch}> { <${victim.iri}> ?p ?o } }`,
        await loadBranchView(tx, branch),
      ) === true;
    log(
      `     tombstones in <${delGraph(branch)}>: ${String(tombstones.total)}` +
        `\n     still visible in read(branch): ${String(hidden)}` +
        `\n     still visible in main: ${String((await matchQuads(tx, { g: iri(MAIN_GRAPH), s: iri(victim.iri) }, ALL)).total > 0)}`,
    );
    expect(tombstones.total).toBe(before.total);
    expect(hidden).toBe(false);

    const merged = await mergeProposal(id, MERGER, {}, tx);
    const after = await matchQuads(tx, { g: iri(MAIN_GRAPH), s: iri(victim.iri) }, ALL);
    const branchKept = await matchQuads(tx, { g: iri(delGraph(branch)) }, ALL);
    log(
      `\n[12] merge: merged=${String(merged?.merged)} removed=${String(merged?.removed)}` +
        ` → quads about it in main now: ${String(after.total)}` +
        `\n     tombstone graph kept: ${String(branchKept.total)} quad(s)`,
    );
    expect(merged?.merged).toBe(true);
    expect(merged?.removed).toBe(before.total);
    expect(after.total).toBe(0);
    expect(branchKept.total).toBe(before.total);
  });
});
