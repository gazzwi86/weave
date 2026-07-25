// @vitest-environment node
import { createHash } from "node:crypto";

import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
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
        s: { kind: "iri", value: "https://weave.dev/ns#Espresso" },
        p: { kind: "iri", value: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type" },
        o: { kind: "iri", value: "https://weave.dev/ns#Product" },
      },
      {
        s: { kind: "iri", value: "https://weave.dev/ns#Espresso" },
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

  it("round-trips through MinIO with an identical sha256, twice", async () => {
    const first = await buildExportTar(tx);
    const key = await exportVersion(tx, "test-determinism");

    const s3 = new S3Client({
      region: process.env.S3_REGION,
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
      },
    });
    const got = await s3.send(
      new GetObjectCommand({ Bucket: process.env.S3_BUCKET, Key: key }),
    );
    if (got.Body === undefined) throw new Error("no body returned by the object store");
    const downloaded = Buffer.from(await got.Body.transformToByteArray());
    const second = await buildExportTar(tx);

    console.log("built #1   ", sha256(first));
    console.log("downloaded ", sha256(downloaded));
    console.log("built #2   ", sha256(second));

    expect(sha256(downloaded)).toBe(sha256(first));
    expect(sha256(second)).toBe(sha256(first));
  });
});
