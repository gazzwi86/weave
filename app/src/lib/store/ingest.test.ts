// @vitest-environment node
/**
 * src/lib/store/ingest.ts against the live database, in ONE rolled-back transaction —
 * same convention as roundtrip.test.ts (§ header there explains why: `provenance` is
 * append-only, so a committed run leaks rows nothing can remove).
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";

import { addProposalChange } from "./proposals";
import {
  createIngestDocument,
  findIngestDocument,
  ingestDocumentSlice,
  listIngestDocuments,
  openIngestProposal,
  rejectedClaimsForDocument,
  setIngestProposal,
  setIngestStatus,
} from "./ingest";

describe.skipIf(!process.env.DATABASE_URL)("ingest store (Postgres)", () => {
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

  it("creates, reads and lists a document, deriving counts from proposal_change", async () => {
    const id = await createIngestDocument(
      {
        filename: "policy.md",
        format: "md",
        text: "Espresso machines are serviced quarterly.",
        status: "pending",
        createdBy: "Ilse Beek",
      },
      tx,
    );

    const found = await findIngestDocument(id, tx);
    expect(found?.filename).toBe("policy.md");
    expect(found?.doc_text).toContain("Espresso");
    expect(found?.status).toBe("pending");

    const slice = await ingestDocumentSlice(id, tx);
    expect(slice).toEqual({
      id,
      filename: "policy.md",
      format: "md",
      status: "pending",
      error: null,
      proposalId: null,
      createdAt: expect.any(String) as string,
      counts: { pending: 0, accepted: 0, rejected: 0 },
    });

    const listed = await listIngestDocuments(tx);
    expect(listed.some((d) => d.id === id)).toBe(true);
  });

  it("moves through extracting -> done, batches one proposal, and counts its changes", async () => {
    const id = await createIngestDocument(
      {
        filename: "roster.md",
        format: "md",
        text: "Ana leads the morning shift.",
        status: "pending",
        createdBy: "Ilse Beek",
      },
      tx,
    );
    await setIngestStatus(id, "extracting", null, tx);
    expect((await findIngestDocument(id, tx))?.status).toBe("extracting");

    const proposalId = await openIngestProposal(tx, id, "roster.md", "Ilse Beek");
    await addProposalChange(
      proposalId,
      {
        entity: "Ana",
        kind: "Actor",
        tag: "ADD",
        note: "Ana leads the morning shift.",
        quote: "Ana leads the morning shift.",
        confidence: 0.9,
        status: "pending",
      },
      tx,
    );
    await addProposalChange(
      proposalId,
      {
        entity: "Ghost system",
        kind: "System",
        tag: "ADD",
        note: "References Ghost system, which the ontology does not define.",
        quote: "the Ghost system",
        confidence: 0.4,
        status: "rejected",
        reviewNote:
          "References Ghost system, which the ontology does not define — propose the type first.",
      },
      tx,
    );
    await setIngestProposal(id, proposalId, tx);
    await setIngestStatus(id, "done", null, tx);

    const slice = await ingestDocumentSlice(id, tx);
    expect(slice?.status).toBe("done");
    expect(slice?.proposalId).toBe(proposalId);
    expect(slice?.counts).toEqual({ pending: 1, accepted: 0, rejected: 1 });

    const rejected = await rejectedClaimsForDocument(id, tx);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].entity).toBe("Ghost system");
    expect(rejected[0].reviewNote).toContain("does not define");
  });

  it("records a failure with its message and no proposal", async () => {
    const id = await createIngestDocument(
      {
        filename: "broken.md",
        format: "md",
        text: "",
        status: "pending",
        createdBy: "Ilse Beek",
      },
      tx,
    );
    await setIngestStatus(id, "failed", "No extractable text for this document.", tx);
    const slice = await ingestDocumentSlice(id, tx);
    expect(slice?.status).toBe("failed");
    expect(slice?.error).toBe("No extractable text for this document.");
    expect(slice?.proposalId).toBeNull();
  });

  it("returns null for an id nothing was ever inserted under", async () => {
    expect(
      await ingestDocumentSlice("00000000-0000-0000-0000-000000000000", tx),
    ).toBeNull();
    expect(
      await findIngestDocument("00000000-0000-0000-0000-000000000000", tx),
    ).toBeNull();
  });
});
