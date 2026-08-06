// @vitest-environment node
/**
 * "Show me what the model said in March." The integration half runs against a real
 * database in ONE transaction that is rolled back — `provenance` has a BEFORE UPDATE OR
 * DELETE trigger that raises, so a committed publish would leave ledger rows nothing can
 * remove (same reasoning as `roundtrip.test.ts`).
 *
 * The pure half needs no database on purpose: the grouping, labelling and rendering are
 * where the decisions are, and unit runs have `DATABASE_URL` unset.
 */
import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { addQuads, removeQuads } from "../db/quads";
import type { ModelVersion } from "../schemas/graph";

import {
  buildTripleDiffs,
  curie,
  quadsAtVersion,
  renderNode,
  UnknownVersionError,
  versionDiffs,
  type DiffRow,
} from "./history";
import { MAIN_GRAPH } from "./triples";
import { publishVersion } from "./versions";

describe("curie", () => {
  it("shortens the vocabularies the API speaks and passes anything else through", () => {
    expect(curie("https://ont.bellbird.coffee/task/brew")).toBe("bellbird:task/brew");
    expect(curie("https://weave.io/ontology/Task")).toBe("weave:Task");
    expect(curie("http://www.w3.org/2000/01/rdf-schema#label")).toBe("rdfs:label");
    expect(curie("https://example.org/x")).toBe("<https://example.org/x>");
  });
});

describe("renderNode", () => {
  it("renders each term kind in its display form", () => {
    expect(renderNode({ kind: "iri", value: "https://weave.io/ontology/Task" })).toBe(
      "weave:Task",
    );
    expect(renderNode({ kind: "bnode", value: "b0" })).toBe("_:b0");
    expect(renderNode({ kind: "literal", value: 'a "quote"' })).toBe('"a \\"quote\\""');
    expect(renderNode({ kind: "literal", value: "Espresso", lang: "en" })).toBe(
      '"Espresso"@en',
    );
    expect(
      renderNode({
        kind: "literal",
        value: "1",
        datatype: "http://www.w3.org/2001/XMLSchema#integer",
      }),
    ).toBe('"1"^^<http://www.w3.org/2001/XMLSchema#integer>');
  });
});

const VERSIONS: ModelVersion[] = [
  { id: "v14", publishedAt: "Jul 21", by: "Gareth", current: true },
  { id: "v13", publishedAt: "Jun 02", by: "Shelley", current: false },
];

const row = (over: Partial<DiffRow> = {}): DiffRow => ({
  version_id: "v14",
  op: "add",
  s_kind: 0,
  s_lexical: "https://ont.bellbird.coffee/task/brew",
  p_kind: 0,
  p_lexical: "http://www.w3.org/2000/01/rdf-schema#label",
  o_kind: 2,
  o_lexical: "Brew",
  o_datatype: null,
  o_lang: null,
  ...over,
});

describe("buildTripleDiffs", () => {
  it("always carries a draft entry — the drawer falls back to it", () => {
    const diffs = buildTripleDiffs([], VERSIONS);
    expect(Object.keys(diffs)).toEqual(["draft"]);
    expect(diffs.draft).toEqual({ label: "Triple diff — draft vs v14", groups: [] });
  });

  it("labels a version's diff against the next-older version", () => {
    expect(buildTripleDiffs([row()], VERSIONS).v14.label).toBe("Diff v13 → v14");
    expect(buildTripleDiffs([row({ version_id: "v13" })], VERSIONS).v13.label).toBe(
      "Diff nothing → v13",
    );
  });

  it("groups by subject and renders each line as predicate + object", () => {
    const diffs = buildTripleDiffs(
      [
        row(),
        row({ op: "del", o_lexical: "Brew coffee" }),
        row({ s_lexical: "https://ont.bellbird.coffee/task/grind" }),
      ],
      VERSIONS,
    );
    expect(diffs.v14.groups.map((g) => g.subject)).toEqual([
      "bellbird:task/brew",
      "bellbird:task/grind",
    ]);
    expect(diffs.v14.groups[0].triples).toEqual([
      { op: "add", text: 'rdfs:label "Brew"' },
      { op: "del", text: 'rdfs:label "Brew coffee"' },
    ]);
    expect(diffs.v14.groups[0].provenance).toBe(
      "prov:wasRevisionOf v13 · prov:wasAttributedTo Gareth",
    );
  });

  it("attributes unpublished changes to the changeset, not to a version", () => {
    const diffs = buildTripleDiffs([row({ version_id: "draft" })], VERSIONS);
    expect(diffs.draft.groups[0].provenance).toBe(
      "prov:wasGeneratedBy the unpublished changeset",
    );
  });
});

const iri = (value: string) => ({ kind: "iri", value }) as const;
const SUBJECT = "https://ont.bellbird.coffee/task/history-probe";
const LABEL = "http://www.w3.org/2000/01/rdf-schema#label";
const probe = (label: string) => ({
  s: iri(SUBJECT),
  p: iri(LABEL),
  o: { kind: "literal", value: label } as const,
});

describe.skipIf(!process.env.DATABASE_URL)("history (Postgres)", () => {
  let tx: PoolClient;
  beforeEach(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
  });
  afterEach(async () => {
    await tx.query("ROLLBACK");
    tx.release();
  });
  afterAll(async () => {
    await getPool().end();
  });

  it("reads a past version's graph, not today's", async () => {
    await addQuads(tx, MAIN_GRAPH, [probe("as published")]);
    const version = await publishVersion("history probe", "gareth", tx);

    // Everything after the cut: a new fact, and the published one retracted.
    await removeQuads(tx, MAIN_GRAPH, [probe("as published")]);
    await addQuads(tx, MAIN_GRAPH, [probe("changed since")]);

    const past = await quadsAtVersion(tx, version.id);
    const labels = past
      .filter((t) => t.s.value === SUBJECT)
      .map((t) => t.o.value)
      .sort((a, b) => a.localeCompare(b));
    expect(labels).toEqual(["as published"]);
  });

  it("shows the version's graph unchanged where nothing has moved", async () => {
    const before = await quadsAtVersion(tx, "v14");
    await addQuads(tx, MAIN_GRAPH, [probe("after v14")]);
    expect(await quadsAtVersion(tx, "v14")).toEqual(before);
  });

  it("refuses a version nobody published", async () => {
    await expect(quadsAtVersion(tx, "v999")).rejects.toBeInstanceOf(UnknownVersionError);
  });

  it("derives the triple diff from the log, bucketed by watermark", async () => {
    await addQuads(tx, MAIN_GRAPH, [probe("in the version")]);
    const version = await publishVersion("history probe", "gareth", tx);
    await addQuads(tx, MAIN_GRAPH, [probe("on the changeset")]);

    const versions = [
      { id: version.id, publishedAt: version.publishedAt, by: version.by, current: true },
      { id: "v14", publishedAt: "Jul 21", by: "Gareth", current: false },
    ];
    const diffs = await versionDiffs(tx, MAIN_GRAPH, versions);
    const texts = (key: string): string[] =>
      diffs[key].groups
        .filter((g) => g.subject === "bellbird:task/history-probe")
        .flatMap((g) => g.triples.map((t) => `${t.op} ${t.text}`));
    expect(texts(version.id)).toEqual(['add rdfs:label "in the version"']);
    expect(texts("draft")).toEqual(['add rdfs:label "on the changeset"']);
  });

  it("nets a triple added and removed inside one version to nothing", async () => {
    await addQuads(tx, MAIN_GRAPH, [probe("transient")]);
    await removeQuads(tx, MAIN_GRAPH, [probe("transient")]);
    const diffs = await versionDiffs(tx, MAIN_GRAPH, VERSIONS);
    expect(
      diffs.draft.groups.filter((g) => g.subject === "bellbird:task/history-probe"),
    ).toEqual([]);
  });
});
