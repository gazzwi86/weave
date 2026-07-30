// @vitest-environment node
/**
 * GET /api/v1/ingest/documents/\{id\}/events — the store mocked (see the sibling
 * route.test.ts header for why), and `setTimeout` faked so the 1s poll loop runs
 * instantly instead of making the suite slow.
 */
import { describe, expect, it, vi } from "vitest";

import { ctx, req } from "@/lib/api/test-utils";
import type { IngestDocument } from "@/lib/schemas/ingest";

const ingestDocumentSlice = vi.hoisted(() => vi.fn());
vi.mock("@/lib/store/ingest", () => ({ ingestDocumentSlice }));

const { GET } = await import("./route");

const doc = (status: IngestDocument["status"]): IngestDocument => ({
  id: "doc-1",
  filename: "notes.md",
  format: "md",
  status,
  error: null,
  proposalId: status === "done" ? "p1" : null,
  createdAt: "2026-07-30T00:00:00Z",
  counts: { pending: 0, accepted: 0, rejected: 0 },
});

async function readAll(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  let out = "";
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out += decoder.decode(value);
  }
}

describe("GET /api/v1/ingest/documents/{id}/events", () => {
  it("404 problem+json for an unknown id", async () => {
    ingestDocumentSlice.mockResolvedValueOnce(null);
    const res = await GET(
      req("/api/v1/ingest/documents/nope/events"),
      ctx({ id: "nope" }),
    );
    expect(res.status).toBe(404);
  });

  it("streams status events until a terminal status, then closes", async () => {
    vi.useFakeTimers();
    ingestDocumentSlice
      .mockResolvedValueOnce(doc("extracting"))
      .mockResolvedValueOnce(doc("extracting"))
      .mockResolvedValueOnce(doc("done"));

    const resPromise = GET(
      req("/api/v1/ingest/documents/doc-1/events"),
      ctx({ id: "doc-1" }),
    );
    const res = await resPromise;
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    const readPromise = readAll(res);
    await vi.runAllTimersAsync();
    const body = await readPromise;
    vi.useRealTimers();

    const statuses = [...body.matchAll(/"status":"(\w[\w-]*)"/g)].map((m) => m[1]);
    expect(statuses).toEqual(["extracting", "extracting", "done"]);
  });
});
