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
import { matchQuads, type Triple } from "../db/quads";
import type { Executor } from "../db/pool";
import { DERIVED_GRAPH } from "../reason/store";
import { quadsAtVersion } from "../store/history";

import { bundlePath, renderPage, type WikiPage } from "./okf";
import { s3Fetch } from "./s3";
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

/** Graph IRIs an export must never carry, however many quads they hold.
 *  `DERIVED_GRAPH` is a reasoner cache, not something anyone asserted — an
 *  export is what a customer walks away with, and shipping computed facts
 *  as if they were graph content is how a re-run silently duplicates them
 *  on re-import. */
export const NON_EXPORTED_GRAPHS: readonly string[] = [DERIVED_GRAPH];

/** `proposals.ts`/`apply.ts`/`ingest.ts` all mint a proposal branch as
 *  `urn:weave:branch:{id}`. Every one of them is unpublished by definition —
 *  open, staged or REJECTED — so none may ship in a customer export. */
const BRANCH_GRAPH_PREFIX = "urn:weave:branch:";

/**
 * Every named graph that has at least one quad AND is published, sorted for a
 * stable bundle. "Published" is data-driven, not a hand-maintained allowlist:
 * exclude the reasoner cache by name and every proposal branch by prefix, keep
 * everything else (main, `urn:weave:graph:prov`, every `urn:weave:policy:*`
 * doc). That way a new policy document or a merged branch needs no edit here,
 * and a still-open or rejected branch can never leak — the bug this scoping
 * fixes (council remediation T9): the old export shipped one TTL per graph
 * with no filter beyond `DERIVED_GRAPH`, so every proposal branch, live or
 * dead, rode along and the tarball's bytes changed whenever anyone opened one.
 */
async function listGraphs(x: Executor): Promise<string[]> {
  const { rows } = await x.query<{ lexical: string }>(
    `SELECT DISTINCT t.lexical FROM quad q JOIN term t ON t.id = q.g
     WHERE t.lexical <> ALL($1) AND t.lexical NOT LIKE $2 ORDER BY 1`,
    [NON_EXPORTED_GRAPHS, `${BRANCH_GRAPH_PREFIX}%`],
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
 * Builds the tarball for a published version: one TTL per PUBLISHED named graph
 * plus the OKF bundle of the published graph's wiki pages under `wiki/`.
 *
 * Byte-identical across runs over unchanged data — that is the contract, and
 * `index.test.ts` asserts it against a real database and a real object store.
 *
 * `listGraphs` scopes to published graphs (chosen over one TriG file: this repo's
 * consumer, `generate_graph.py`, and every existing reader already expect one TTL
 * per graph, so scoping keeps that shape instead of forcing every reader to grow a
 * TriG parser). A proposal branch — open or REJECTED — is never published, so it is
 * excluded by IRI prefix, not by a hand-maintained list: council remediation T9,
 * closing a disclosure hole where every branch shipped and the tarball's bytes
 * changed whenever anyone opened one.
 *
 * `atVersion` cuts the published graph AT THAT VERSION rather than as it stands now
 * (`store/history.ts`, migrations/0031). Without it the export is a lie the moment
 * anyone merges: `exportVersion(x, "v14")` used to name a version and hand back today's
 * model, which is exactly the "show me what it said in March" the tarball exists to
 * answer. Every other published graph is still read live.
 *
 * ponytail: only `PUBLISHED_GRAPH` is rewound. `urn:weave:graph:prov` is append-only
 * and `urn:weave:policy:*` and the wiki have no watermark, so a historical tarball
 * carries today's provenance ledger, policy and pages beside the version's own triples.
 * Ceiling: the ontology is reproducible at a version, the documents around it are not.
 * Upgrade path when they must be: `wiki_revision` already records page history, and the
 * policy graphs go through `change_log` like everything else, so the same watermark
 * reads them once someone decides which revision a version pins.
 */
export async function buildExportTar(x: Executor, atVersion?: string): Promise<Buffer> {
  const graphs = await listGraphs(x);
  const ttl = await Promise.all(
    graphs.map(async (g) =>
      entry(
        graphFileName(g),
        serializeTurtle(
          g === PUBLISHED_GRAPH && atVersion !== undefined
            ? await quadsAtVersion(x, atVersion)
            : await readTriples(x, g),
        ),
      ),
    ),
  );
  const pages = await readPages(x, PUBLISHED_GRAPH);
  const wiki = pages.map((p) => entry(`wiki/${bundlePath(p.path)}`, renderPage(p)));
  return tar([...ttl, ...wiki]);
}

/**
 * PUTs the tarball, SigV4-signed by `./s3.ts` over `fetch` — no SDK. The config is read
 * per call from the env vars in `.env.example`, never at import time, which is what
 * keeps a test that only wants the pure serializers from needing an object store.
 *
 * Path-style addressing is the signer's only mode, which is the same single code path
 * `forcePathStyle: true` bought: MinIO locally, S3 in cloud.
 */
export async function uploadExport(key: string, body: Buffer): Promise<void> {
  await s3Fetch({ method: "PUT", key, body, contentType: "application/x-tar" });
}

/** Build + upload in one call. Returns the object key the tarball landed on.
 *  `version` must name a `model_version` row — it is what the published graph is
 *  rewound to, not just the object key, and an unknown one raises rather than
 *  quietly exporting the present under a historical name. */
export async function exportVersion(x: Executor, version: string): Promise<string> {
  const key = exportKey(version);
  await uploadExport(key, await buildExportTar(x, version));
  return key;
}
