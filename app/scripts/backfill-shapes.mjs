/**
 * Moves the five seeded `shacl_shape` rows into `urn:weave:policy:*` named
 * graphs as real SHACL RDF, and registers one `axiom` row per shape
 * (axioms-and-reasoner.md §6.3, §19.2 task 6).
 *
 *   DATABASE_URL=postgres://... node scripts/backfill-shapes.mjs
 *
 * For each `shacl_shape` row: render + parse + skolemise via
 * `lib/shacl/render.ts`'s `renderShapeToQuads` (the SAME function `seedGovernance`
 * calls for a fresh install, so seed and backfill can never disagree), write the
 * quads through `addQuads` (so `change_log` rows exist and the projection sees
 * them), insert the `axiom` row, and point `gov_statement.axiom_iri` at it.
 *
 * IDEMPOTENT: skolem IRIs are stable (same input Turtle -> same minted IRIs), so
 * a second run's `addQuads` and `axiom` insert are both no-ops (`ON CONFLICT DO
 * NOTHING`), and the `gov_statement` UPDATE sets the same value it already holds.
 * Exits non-zero if `axiom` doesn't end up with exactly one `kind = 'check'` row
 * per `shacl_shape` row afterwards — the row-count parity check task 6 asks for.
 *
 * Does NOT touch `shacl_shape` itself or drop anything: this script only ever
 * ADDS rows, so it is safe to run on a live, already-seeded database ahead of
 * migration 0025 (which drops `shacl_shape` once every row has been backfilled).
 */
import { withTransaction } from "../src/lib/db/pool.ts";
import { addQuads } from "../src/lib/db/quads.ts";
import { renderShapeToQuads, shapeIri } from "../src/lib/shacl/render.ts";

const XSD_STRING = "http://www.w3.org/2001/XMLSchema#string";

/** oxigraph term (post-skolemise: NamedNode or Literal, never a blank node) ->
 *  the `db/terms.ts` `Term` shape `addQuads` expects. */
function toDbTerm(t) {
  if (t.termType === "NamedNode") return { kind: "iri", value: t.value };
  if (t.termType === "Literal") {
    const datatype = t.datatype.value;
    return {
      kind: "literal",
      value: t.value,
      ...(datatype && datatype !== XSD_STRING ? { datatype } : {}),
      ...(t.language ? { lang: t.language } : {}),
    };
  }
  throw new Error(`renderShapeToQuads left a ${t.termType} in the output — a skolem bug`);
}

const SELECT_SHAPES = `
  SELECT id, target_kind, target_label, path, severity, constraint_, message, source, note
  FROM shacl_shape ORDER BY id`;

const SELECT_DOCUMENT_FOR_SHAPE = `
  SELECT DISTINCT document FROM gov_statement WHERE shape_id = $1`;

export async function backfillShapes(x) {
  const { rows } = await x.query(SELECT_SHAPES);
  let quadsWritten = 0;
  let axiomsWritten = 0;

  for (const row of rows) {
    const shapeRow = {
      id: row.id,
      targetKind: row.target_kind,
      targetLabel: row.target_label,
      path: row.path,
      severity: row.severity,
      constraint: row.constraint_,
      message: row.message,
      source: row.source,
      note: row.note,
    };

    // A shape ties to the document of whichever statement cites it; unattached
    // shapes (none in the seed today) fall back to the workspace policy graph.
    const { rows: docs } = await x.query(SELECT_DOCUMENT_FOR_SHAPE, [row.id]);
    // encodeURIComponent: a gov_document.name is human prose ("Data Governance
    // Policy v2") and IRIs cannot contain a raw space — oxigraph's NamedNode
    // constructor rejects one outright ("Invalid IRI code point ' '"), which
    // took down the whole projection replay loop the first time this ran
    // unencoded. loadPolicyStore (task 7) must decode with the same function.
    const graph =
      docs.length > 0
        ? `urn:weave:policy:${encodeURIComponent(docs[0].document)}`
        : "urn:weave:policy:workspace";

    const quads = renderShapeToQuads(shapeRow);
    const triples = quads.map((q) => ({
      s: toDbTerm(q.subject),
      p: toDbTerm(q.predicate),
      o: toDbTerm(q.object),
    }));
    quadsWritten += await addQuads(x, graph, triples);

    const iri = shapeIri(row.id);
    const { rows: inserted } = await x.query(
      `INSERT INTO axiom (iri, kind, label, graph, severity, source, created_by)
       VALUES ($1, 'check', $2, $3, $4, $5, 'backfill-shapes')
       ON CONFLICT (iri) DO NOTHING RETURNING iri`,
      [iri, row.id, graph, row.severity, row.source],
    );
    axiomsWritten += inserted.length;

    await x.query(`UPDATE gov_statement SET axiom_iri = $1 WHERE shape_id = $2`, [
      iri,
      row.id,
    ]);
  }

  const { rows: parity } = await x.query(
    `SELECT (SELECT count(*) FROM shacl_shape) AS shapes,
            (SELECT count(*) FROM axiom WHERE kind = 'check') AS axioms`,
  );
  const { shapes, axioms } = parity[0];
  if (Number(shapes) !== Number(axioms)) {
    throw new Error(
      `row-count parity failed: ${shapes} shacl_shape row(s), ${axioms} check axiom(s)`,
    );
  }

  return {
    shapesSeen: rows.length,
    quadsWritten,
    axiomsWritten,
    shapes: Number(shapes),
    axioms: Number(axioms),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  withTransaction(backfillShapes)
    .then((result) => {
      console.log(
        `backfilled ${String(result.shapesSeen)} shape(s): ${String(result.quadsWritten)} new quad(s), ` +
          `${String(result.axiomsWritten)} new axiom(s). Parity: ${String(result.shapes)} shacl_shape ` +
          `row(s) == ${String(result.axioms)} check axiom(s).`,
      );
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
