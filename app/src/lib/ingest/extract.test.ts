// @vitest-environment node
/**
 * runIngestExtraction against the live database. Unlike roundtrip.test.ts this CANNOT
 * run inside a rolled-back transaction — the function opens its own connection via
 * `withTransaction`/`getPool()` (a job handler's transaction is its own, not a
 * caller's — see the file's own "after the COMMIT, never inside it" comment) — so
 * every scenario here is chosen to auto-reject (no branch quads, no PROV-O activity;
 * `stage()` short-circuits before either), and every row this test creates is deleted
 * in `afterEach`. NEVER stage an accepted candidate here: `provenance` is append-only
 * (migrations/0003_baseline.sql), so a committed edit activity could never be removed.
 */
import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it, vi } from "vitest";

import { getPool } from "@/lib/db/pool";

const complete = vi.hoisted(() => vi.fn());
vi.mock("@/lib/ai/complete", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/complete")>()),
  // The stub answers with the model TEXT; the router wraps that in usage,
  // which is pinned in ai/complete.test.ts rather than in every caller suite.
  complete: async (...args: unknown[]) => ({
    text: (await complete(...args)) as string,
    model: "test-model",
    provider: "Test",
    inputTokens: 0,
    outputTokens: 0,
  }),
}));

const { runIngestExtraction } = await import("./extract");
const { ingestDocumentSlice, rejectedClaimsForDocument } =
  await import("@/lib/store/ingest");

describe.skipIf(!process.env.DATABASE_URL)("runIngestExtraction (Postgres)", () => {
  const created: string[] = [];

  afterEach(async () => {
    complete.mockClear();
    const pool = getPool();
    for (const id of created.splice(0)) {
      const { rows } = await pool.query<{ proposal_id: string | null }>(
        `SELECT proposal_id FROM ingest_document WHERE id = $1`,
        [id],
      );
      const proposalId: string | null = rows[0]?.proposal_id ?? null;
      // Order matters: ingest_document.proposal_id references proposal(id), so the
      // document (and the changes on its proposal) must go before the proposal itself.
      if (proposalId !== null) {
        await pool.query(`DELETE FROM proposal_change WHERE proposal_id = $1`, [
          proposalId,
        ]);
      }
      await pool.query(`DELETE FROM ingest_document WHERE id = $1`, [id]);
      if (proposalId !== null) {
        await pool.query(`DELETE FROM proposal WHERE id = $1`, [proposalId]);
      }
    }
  });

  async function insertDocument(text: string | null): Promise<string> {
    const id = randomUUID();
    await getPool().query(
      `INSERT INTO ingest_document (id, filename, format, doc_text, status, created_by)
       VALUES ($1, 'notes.md', 'md', $2, 'pending', 'Ilse Beek')`,
      [id, text],
    );
    created.push(id);
    return id;
  }

  it("auto-rejects a candidate naming a kind the ontology does not define, no quads written", async () => {
    const id = await insertDocument("The Vantablack roaster runs nightly.");
    complete.mockResolvedValueOnce(
      JSON.stringify({
        candidates: [
          {
            subject: "Vantablack roaster",
            predicate: "runs",
            object: "nightly",
            kind: "NoSuchKind",
            quote: "The Vantablack roaster runs nightly.",
            confidence: 0.7,
            unknown_type: "NoSuchKind",
          },
        ],
      }),
    );

    await runIngestExtraction(id);

    const doc = await ingestDocumentSlice(id);
    expect(doc?.status).toBe("done");
    expect(doc?.proposalId).not.toBeNull();
    expect(doc?.counts).toEqual({ pending: 0, accepted: 0, rejected: 1 });

    const rejected = await rejectedClaimsForDocument(id);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reviewNote).toContain("does not define");
  });

  it("auto-rejects a candidate whose quote is not verbatim in the source text", async () => {
    const id = await insertDocument("Ana leads the morning shift.");
    complete.mockResolvedValueOnce(
      JSON.stringify({
        candidates: [
          {
            subject: "Ana",
            predicate: "leads",
            object: "the evening shift",
            kind: "Actor",
            quote: "Ana leads the evening shift.", // not in the source
            confidence: 0.6,
          },
        ],
      }),
    );

    await runIngestExtraction(id);

    const doc = await ingestDocumentSlice(id);
    expect(doc?.status).toBe("done");
    expect(doc?.counts).toEqual({ pending: 0, accepted: 0, rejected: 1 });
    const [claim] = await rejectedClaimsForDocument(id);
    expect(claim.reviewNote).toContain("fabricated");
  });

  it("fails with no proposal when the document has no extractable text", async () => {
    const id = await insertDocument(null);

    await runIngestExtraction(id);

    const doc = await ingestDocumentSlice(id);
    expect(doc?.status).toBe("failed");
    expect(doc?.error).toContain("No extractable text");
    expect(doc?.proposalId).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it("fails cleanly when the model returns unparseable JSON", async () => {
    const id = await insertDocument("Ana leads the morning shift.");
    complete.mockResolvedValueOnce("not json at all");

    await runIngestExtraction(id);

    const doc = await ingestDocumentSlice(id);
    expect(doc?.status).toBe("failed");
    expect(doc?.error).toBeTruthy();
  });
});
