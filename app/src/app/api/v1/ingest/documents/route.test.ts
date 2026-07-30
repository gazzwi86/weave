// @vitest-environment node
/**
 * GET/POST /api/v1/ingest/documents with the store and job queue mocked — this route
 * imports `@/lib/store/ingest` directly (not the `@/lib/store` barrel vitest.config.ts
 * aliases to the seed fixture), so it always reaches Postgres unless mocked; a live-
 * database version of the same flow is `route.db.test.ts`, `describe.skipIf`-gated.
 *
 * `routePermission` is mocked for the same reason as the sibling changes/[seq] test:
 * this route is not yet in src/lib/auth/access.ts's ROUTE_PERMISSIONS (outside this
 * task's edit scope — see .notes-ingest.md), so unmocked it 403s "unmapped" for every
 * caller regardless of role.
 */
import { describe, expect, it, vi } from "vitest";

import { asRole, expectProblem, jsonOf, jsonReq, req } from "@/lib/api/test-utils";
import type { IngestDocument, IngestDocumentsResponse } from "@/lib/schemas/ingest";

vi.mock("@/lib/auth/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/access")>();
  return {
    ...actual,
    routePermission: (method: string, pathname: string) =>
      method === "POST" && pathname === "/api/v1/ingest/documents"
        ? "graph:stage"
        : actual.routePermission(method, pathname),
  };
});

const createIngestDocument = vi.hoisted(() => vi.fn(() => Promise.resolve("doc-1")));
const listIngestDocuments = vi.hoisted(() =>
  vi.fn((): Promise<IngestDocument[]> => Promise.resolve([])),
);
vi.mock("@/lib/store/ingest", () => ({ createIngestDocument, listIngestDocuments }));

const enqueue = vi.hoisted(() => vi.fn(() => Promise.resolve("job-1")));
vi.mock("@/lib/jobs/boss", () => ({ enqueue }));

const { GET, POST } = await import("./route");

const AS_CONTRIBUTOR = asRole("contributor");

describe("GET /api/v1/ingest/documents", () => {
  it("returns the list the store derives", async () => {
    const doc: IngestDocument = {
      id: "doc-1",
      filename: "notes.md",
      format: "md",
      status: "done",
      error: null,
      proposalId: "p1",
      createdAt: "2026-07-30T00:00:00Z",
      counts: { pending: 1, accepted: 0, rejected: 0 },
    };
    listIngestDocuments.mockResolvedValueOnce([doc]);
    const body = await jsonOf<IngestDocumentsResponse>(
      await GET(req("/api/v1/ingest/documents")),
    );
    expect(body.documents).toEqual([doc]);
  });
});

describe("POST /api/v1/ingest/documents", () => {
  it("201s a .md upload as text and enqueues extraction", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/ingest/documents",
        "POST",
        { filename: "notes.md", text: "Ana leads the morning shift." },
        AS_CONTRIBUTOR,
      ),
    );
    expect(res.status).toBe(201);
    expect(res.headers.get("Location")).toBe("/api/v1/ingest/documents/doc-1");
    expect(createIngestDocument).toHaveBeenCalledWith(
      expect.objectContaining({ filename: "notes.md", format: "md", status: "pending" }),
    );
    expect(enqueue).toHaveBeenCalledWith("ingest.extract", { documentId: "doc-1" });
  });

  it("201s a .pdf upload as unsupported-format-yet and does NOT enqueue extraction", async () => {
    enqueue.mockClear();
    const res = await POST(
      jsonReq(
        "/api/v1/ingest/documents",
        "POST",
        { filename: "policy.pdf", contentBase64: "JVBERi0xLjQK" },
        AS_CONTRIBUTOR,
      ),
    );
    expect(res.status).toBe(201);
    expect(createIngestDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        format: "pdf",
        status: "unsupported-format-yet",
        error: expect.stringContaining("cannot yet extract") as string,
      }),
    );
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("400 problem+json for an unrecognised extension", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/ingest/documents",
        "POST",
        { filename: "notes.exe", text: "x" },
        AS_CONTRIBUTOR,
      ),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("notes.exe");
  });

  it("400 problem+json when a .md upload carries contentBase64 instead of text", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/ingest/documents",
        "POST",
        { filename: "notes.md", contentBase64: "eA==" },
        AS_CONTRIBUTOR,
      ),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("must be uploaded as text");
  });

  it("400 problem+json when a .pdf upload carries text instead of contentBase64", async () => {
    const res = await POST(
      jsonReq(
        "/api/v1/ingest/documents",
        "POST",
        { filename: "notes.pdf", text: "x" },
        AS_CONTRIBUTOR,
      ),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.detail).toContain("must be uploaded as contentBase64");
  });

  it("400 problem+json on a body that fails the schema entirely", async () => {
    const res = await POST(
      jsonReq("/api/v1/ingest/documents", "POST", { nope: true }, AS_CONTRIBUTOR),
    );
    const body = await expectProblem(
      res,
      400,
      "https://weave.dev/problems/validation-failed",
    );
    expect(body.status).toBe(400);
  });

  it("a Reader may not upload", async () => {
    const body = await expectProblem(
      await POST(
        jsonReq(
          "/api/v1/ingest/documents",
          "POST",
          { filename: "notes.md", text: "x" },
          asRole("reader"),
        ),
      ),
      403,
      "https://weave.dev/problems/forbidden",
    );
    expect(body.detail).toContain("graph:stage");
  });
});
