// @vitest-environment node
/**
 * DB-free unit tests for the ingest-document store, fake-Executor style (same
 * convention as proposals-stage.test.ts) — ingest.test.ts is Postgres-gated
 * (`describe.skipIf(!process.env.DATABASE_URL)`) and so never runs in the unit
 * suite, leaving this file at 9%/0% before this one. Covers the null-coalescing
 * branches the DB-gated file's happy-path fixtures never hit.
 */
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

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

type Handler = (params: readonly unknown[]) => { rows: unknown[] };

function fakeExecutor(overrides: [string, Handler][] = []): Executor {
  const query = vi.fn((sql: string, params: unknown[] = []) => {
    for (const [needle, handler] of overrides) {
      if (sql.includes(needle)) return Promise.resolve(handler(params));
    }
    if (sql.includes("INSERT INTO term")) {
      const [kinds, lexicals, datatypeIds, langs] = params as [
        number[],
        string[],
        (string | null)[],
        (string | null)[],
      ];
      return Promise.resolve({
        rows: kinds.map((kind, i) => ({
          id: String(i + 1),
          kind,
          lexical: lexicals[i],
          datatype_id: datatypeIds[i],
          lang: langs[i],
        })),
      });
    }
    return Promise.resolve({ rows: [] });
  });
  return { query } as unknown as Executor;
}

describe("createIngestDocument", () => {
  it("defaults a missing error to null in the insert params", async () => {
    const x = fakeExecutor();
    const id = await createIngestDocument(
      { filename: "f.md", format: "md", text: "t", status: "pending", createdBy: "a" },
      x,
    );
    expect(typeof id).toBe("string");
    const [, params] = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(params).toEqual([id, "f.md", "md", "t", "pending", null, "a"]);
  });

  it("carries an explicit error through untouched", async () => {
    const x = fakeExecutor();
    await createIngestDocument(
      {
        filename: "f.md",
        format: "md",
        text: null,
        status: "failed",
        error: "bad file",
        createdBy: "a",
      },
      x,
    );
    const [, params] = (x.query as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      unknown[],
    ];
    expect(params[5]).toBe("bad file");
  });
});

describe("findIngestDocument", () => {
  it("returns null when no row matches", async () => {
    const x = fakeExecutor();
    await expect(findIngestDocument("gone", x)).resolves.toBeNull();
  });

  it("returns the row when one matches", async () => {
    const x = fakeExecutor([
      [
        "SELECT * FROM ingest_document",
        () => ({ rows: [{ id: "d1", filename: "f.md" }] }),
      ],
    ]);
    await expect(findIngestDocument("d1", x)).resolves.toEqual({
      id: "d1",
      filename: "f.md",
    });
  });
});

describe("setIngestStatus / setIngestProposal", () => {
  it("issues the expected UPDATE with the given params", async () => {
    const x = fakeExecutor();
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    await setIngestStatus("d1", "done", null, x);
    expect(calls[0][0]).toContain("SET status");
    expect(calls[0][1]).toEqual(["d1", "done", null]);
    await setIngestProposal("d1", "p1", x);
    expect(calls[1][0]).toContain("SET proposal_id");
    expect(calls[1][1]).toEqual(["d1", "p1"]);
  });
});

describe("listIngestDocuments", () => {
  it("unwraps each row's document column", async () => {
    const x = fakeExecutor([
      [
        "FROM ingest_document d",
        () => ({ rows: [{ document: { id: "d1" } }, { document: { id: "d2" } }] }),
      ],
    ]);
    await expect(listIngestDocuments(x)).resolves.toEqual([{ id: "d1" }, { id: "d2" }]);
  });
});

describe("ingestDocumentSlice", () => {
  it("returns null when nothing matches the id", async () => {
    const x = fakeExecutor();
    await expect(ingestDocumentSlice("gone", x)).resolves.toBeNull();
  });
});

describe("openIngestProposal", () => {
  it("mints a branch, inserts the proposal row, and returns its id", async () => {
    const x = fakeExecutor();
    const id = await openIngestProposal(x, "doc-1", "notes.md", "Ilse Beek");
    expect(typeof id).toBe("string");
    const calls = (x.query as ReturnType<typeof vi.fn>).mock.calls as [
      string,
      unknown[],
    ][];
    const insertCall = calls.find(([sql]) => sql.includes("INSERT INTO proposal"));
    expect(insertCall?.[1]).toEqual(
      expect.arrayContaining(["Ingest: notes.md", "Ilse Beek"]),
    );
  });
});

describe("rejectedClaimsForDocument", () => {
  it("maps review_note to reviewNote, null when absent", async () => {
    const x = fakeExecutor([
      [
        "WHERE d.id = $1 AND c.status = 'rejected'",
        () => ({
          rows: [{ entity: "Ghost system", note: "n", review_note: null }],
        }),
      ],
    ]);
    await expect(rejectedClaimsForDocument("doc-1", x)).resolves.toEqual([
      { entity: "Ghost system", note: "n", reviewNote: null },
    ]);
  });
});
