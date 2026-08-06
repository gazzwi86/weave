// @vitest-environment node
import { createHash } from "node:crypto";

import type { PoolClient } from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

import { addQuads } from "../db/quads";
import { getPool } from "../db/pool";
import { internTerm } from "../db/terms";

import {
  buildExportTar,
  exportKey,
  exportVersion,
  graphFileName,
  PUBLISHED_GRAPH,
} from ".";
import { s3Fetch, signS3Request } from "./s3";

describe("graphFileName", () => {
  it("maps a graph IRI to a stable file name under graphs/", () => {
    expect(graphFileName(PUBLISHED_GRAPH)).toBe("graphs/urn-weave-graph-main.ttl");
    expect(graphFileName("urn:weave:branch:01J")).toBe("graphs/urn-weave-branch-01J.ttl");
  });
});

describe("exportKey", () => {
  it("derives the object key from the version alone — no clock, no random id", () => {
    expect(exportKey("v1.2.3")).toBe("exports/v1.2.3.tar");
    expect(exportKey("2026 Q3/final")).toBe("exports/2026-Q3-final.tar");
  });
});

const sha256 = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

// Integration — skipped (not failed) when there is no database, e.g. in CI.
// Requires MinIO too (docker compose): endpoint + bucket from .env.example.
describe.skipIf(!process.env.DATABASE_URL)("exporter (Postgres + MinIO)", () => {
  let tx: PoolClient;

  beforeEach(async () => {
    process.env.S3_ENDPOINT ??= "http://localhost:9000";
    process.env.S3_BUCKET ??= "weave-exports";
    process.env.S3_REGION ??= "us-east-1";
    process.env.S3_ACCESS_KEY_ID ??= "weave";
    process.env.S3_SECRET_ACCESS_KEY ??= "weavesecret";
    tx = await getPool().connect();
    // REPEATABLE READ so both exports below share ONE snapshot: the export covers
    // every named graph, and under READ COMMITTED a parallel test file committing a
    // quad between the two builds would change the bytes for reasons that have
    // nothing to do with the serializer.
    await tx.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await addQuads(tx, PUBLISHED_GRAPH, [
      {
        s: { kind: "iri", value: "https://weave.io/ontology/Espresso" },
        p: { kind: "iri", value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" },
        o: { kind: "iri", value: "https://weave.io/ontology/Product" },
      },
      {
        s: { kind: "iri", value: "https://weave.io/ontology/Espresso" },
        p: { kind: "iri", value: "http://purl.org/dc/terms/title" },
        o: { kind: "literal", value: "Espresso", lang: "en" },
      },
    ]);
    const graphId = await internTerm(tx, { kind: "iri", value: PUBLISHED_GRAPH });
    await tx.query(
      `INSERT INTO wiki_page (graph_id, path, body, frontmatter) VALUES ($1, $2, $3, $4)
       ON CONFLICT (graph_id, path) DO UPDATE SET body = EXCLUDED.body`,
      [
        graphId,
        "espresso.md",
        "Pulled on the [[grinder]].\n",
        JSON.stringify({ type: "Entity", title: "Espresso", tags: ["coffee"] }),
      ],
    );
  });
  afterEach(async () => {
    await tx.query("ROLLBACK");
    tx.release();
  });
  afterAll(async () => {
    await getPool().end();
  });

  it("packs a TTL per named graph plus the OKF wiki bundle", async () => {
    const archive = (await buildExportTar(tx)).toString("utf8");
    expect(archive).toContain("graphs/urn-weave-graph-main.ttl");
    expect(archive).toContain("wiki/espresso.md");
    expect(archive).toContain('weave:Espresso dcterms:title "Espresso"@en .');
    expect(archive).toContain("Pulled on the [[grinder]].");
    expect(archive).toContain('title: "Espresso"');
    // The wiki row's updated_at must never reach the bundle.
    expect(archive).not.toContain("updated_at");
  });

  // Council remediation T9: a proposal branch — open or rejected — is not
  // published, so it must never leave the building. Before the fix this quad
  // shipped as graphs/urn-weave-branch-01Jsecret.ttl.
  it("never carries an unmerged or rejected proposal branch", async () => {
    await addQuads(tx, "urn:weave:branch:01Jsecret", [
      {
        s: { kind: "iri", value: "https://weave.io/ontology/Secret" },
        p: { kind: "iri", value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" },
        o: { kind: "iri", value: "https://weave.io/ontology/Product" },
      },
    ]);
    const archive = (await buildExportTar(tx)).toString("utf8");
    expect(archive).not.toContain("urn-weave-branch");
    expect(archive).not.toContain("weave.io/ontology/Secret");
  });

  it("round-trips through MinIO with an identical sha256, twice", async () => {
    // Every build here is cut AT v14 (migrations/0031), and the fixture is why: the
    // `beforeEach` above stages a quad newer than v14's watermark, so it is absent from
    // a version export and present in a live one. Comparing a live build against an
    // uploaded version build would measure that, not determinism.
    const first = await buildExportTar(tx, "v14");
    const key = await exportVersion(tx, "v14");

    // Read back through the SAME signer that wrote it — no SDK on either side.
    const got = await s3Fetch({ method: "GET", key });
    const downloaded = Buffer.from(await got.arrayBuffer());
    const second = await buildExportTar(tx, "v14");

    console.log("built #1   ", sha256(first));
    console.log("downloaded ", sha256(downloaded));
    console.log("built #2   ", sha256(second));

    expect(sha256(downloaded)).toBe(sha256(first));
    expect(sha256(second)).toBe(sha256(first));
  });

  // The reviewer's question, asked of the walk-away artifact: `exportVersion("v14")`
  // used to name a version and hand back whatever main held at the moment it ran.
  it("cuts the published graph at the version, not at today", async () => {
    await addQuads(tx, PUBLISHED_GRAPH, [
      {
        s: { kind: "iri", value: "https://ont.bellbird.coffee/task/after-v14" },
        p: { kind: "iri", value: "http://www.w3.org/2000/01/rdf-schema#label" },
        o: { kind: "literal", value: "Merged after v14" },
      },
    ]);
    expect((await buildExportTar(tx)).toString("utf8")).toContain("Merged after v14");
    expect((await buildExportTar(tx, "v14")).toString("utf8")).not.toContain(
      "Merged after v14",
    );
  });

  it("refuses to export a version nobody published", async () => {
    await expect(buildExportTar(tx, "v999")).rejects.toThrow(/No published version/);
  });

  /*
   * Proof that the round-trip above proved something: the bucket is NOT anonymous, so a
   * signature computed with the wrong secret is refused. Without this, a MinIO that had
   * been left world-writable would make every signing bug invisible.
   */
  it("is really authenticated — a wrong secret is refused", async () => {
    const { url, headers } = signS3Request(
      {
        endpoint: process.env.S3_ENDPOINT ?? "",
        bucket: process.env.S3_BUCKET ?? "",
        region: process.env.S3_REGION ?? "",
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: "not-the-secret",
      },
      { method: "GET", key: exportKey("test-determinism") },
    );
    const res = await fetch(url, { headers });
    console.log("wrong secret →", res.status, (await res.text()).slice(0, 120));
    expect(res.status).toBe(403);
  });
});
