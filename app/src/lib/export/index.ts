/**
 * The deterministic exporter (.SPEC.md §10 MVP item 6): one published version →
 * TTL per named graph + the OKF wiki bundle → one tarball → S3-compatible storage.
 *
 * Files are an export artifact, never live storage (docs/orientation/architecture.md
 * §5): nothing in the app reads this back. It exists so a customer can walk away
 * with their ontology, and so two versions diff byte-for-byte.
 *
 * Everything that decides *bytes* lives in the pure modules beside this one
 * (`turtle.ts`, `okf.ts`, `tar.ts`) and is tested without a database. What is left
 * here is I/O: read rows, hand them to the pure functions, PUT the result.
 */
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

import { matchQuads, type Triple } from "../db/quads";
import type { Executor } from "../db/pool";

import { bundlePath, renderPage, type WikiPage } from "./okf";
import { tar, type TarEntry } from "./tar";
import { serializeTurtle } from "./turtle";

/** The graph a published version is cut from (.SPEC.md §7 named-graph scheme). */
export const PUBLISHED_GRAPH = "urn:weave:graph:main";

const PAGE_SIZE = 5000;

/** Filename for a graph IRI: `urn:weave:graph:main` → `urn-weave-graph-main.ttl`. */
export function graphFileName(iri: string): string {
  return `graphs/${iri.replace(/[^\w.-]+/g, "-")}.ttl`;
}

/** Object key for a version. Caller-supplied version only — no clock, no uuid. */
export function exportKey(version: string): string {
  return `exports/${version.replace(/[^\w.-]+/g, "-")}.tar`;
}

/** Every named graph that has at least one quad, sorted for a stable bundle. */
async function listGraphs(x: Executor): Promise<string[]> {
  const { rows } = await x.query<{ lexical: string }>(
    `SELECT DISTINCT t.lexical FROM quad q JOIN term t ON t.id = q.g ORDER BY 1`,
  );
  return rows.map((r) => r.lexical);
}

/**
 * All quads of one graph. Pages rather than one unbounded SELECT, and loops on
 * `rows.length` rather than on `total` — `queryPage` reports total 0 for an offset
 * past the end, so a page-count computed from it would be wrong on the last page.
 * The SQL order is irrelevant: `serializeTurtle` re-sorts on the rendered text.
 */
async function readTriples(x: Executor, graph: string): Promise<Triple[]> {
  const triples: Triple[] = [];
  let offset = 0;
  let got = PAGE_SIZE;
  while (got === PAGE_SIZE) {
    const { rows } = await matchQuads(
      x,
      { g: { kind: "iri", value: graph } },
      { limit: PAGE_SIZE, offset },
    );
    triples.push(...rows.map((q) => ({ s: q.s, p: q.p, o: q.o })));
    got = rows.length;
    offset += PAGE_SIZE;
  }
  return triples;
}

/** Wiki pages of one graph. `updated_at` is NOT selected: it would leak a timestamp. */
async function readPages(x: Executor, graph: string): Promise<WikiPage[]> {
  const { rows } = await x.query<WikiPage>(
    `SELECT w.path, w.body, w.frontmatter
     FROM wiki_page w JOIN term t ON t.id = w.graph_id
     WHERE t.kind = 0 AND t.lexical = $1
     ORDER BY w.path`,
    [graph],
  );
  return rows;
}

function entry(name: string, text: string): TarEntry {
  return { name, data: Buffer.from(text, "utf8") };
}

/**
 * Builds the tarball for a published version: one TTL per named graph plus the OKF
 * bundle of the published graph's wiki pages under `wiki/`.
 *
 * Byte-identical across runs over unchanged data — that is the contract, and
 * `index.test.ts` asserts it against a real database and a real object store.
 *
 * ponytail: TTL covers EVERY named graph (the plain reading of .SPEC.md §7 "TTL per
 * named graph" — a proposal branch is a named graph and stays queryable after
 * merge), but the wiki bundle covers only the published graph, because an OKF bundle
 * with one root is what `generate_graph.py` parses. Ceiling: opening a proposal
 * branch changes the bytes of a re-export of an unchanged published version.
 * Upgrade path if a version must be reproducible independent of branch activity:
 * take the graph list as an argument and pass `[PUBLISHED_GRAPH]` at the publish site.
 */
export async function buildExportTar(x: Executor): Promise<Buffer> {
  const graphs = await listGraphs(x);
  const ttl = await Promise.all(
    graphs.map(async (g) =>
      entry(graphFileName(g), serializeTurtle(await readTriples(x, g))),
    ),
  );
  const pages = await readPages(x, PUBLISHED_GRAPH);
  const wiki = pages.map((p) => entry(`wiki/${bundlePath(p.path)}`, renderPage(p)));
  return tar([...ttl, ...wiki]);
}

/**
 * PUTs the tarball. The client is built per call from the three env vars in
 * `.env.example` — module scope would construct it at import time, which breaks
 * every test that only wants the pure serializers.
 *
 * `forcePathStyle` is what makes one code path serve MinIO locally and S3 in cloud.
 */
export async function uploadExport(key: string, body: Buffer): Promise<void> {
  const client = new S3Client({
    region: process.env.S3_REGION,
    endpoint: process.env.S3_ENDPOINT,
    forcePathStyle: true,
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
    },
  });
  await client.send(
    new PutObjectCommand({
      Bucket: process.env.S3_BUCKET,
      Key: key,
      Body: body,
      ContentType: "application/x-tar",
    }),
  );
}

/** Build + upload in one call. Returns the object key the tarball landed on. */
export async function exportVersion(x: Executor, version: string): Promise<string> {
  const key = exportKey(version);
  await uploadExport(key, await buildExportTar(x));
  return key;
}
