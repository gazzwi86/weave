// @vitest-environment node
/**
 * GET /api/v1/import with the store mocked — this route imports
 * `@/lib/store/import` directly (not the `@/lib/store` barrel vitest.config.ts
 * aliases to the seed fixture), same reason as the sibling
 * `ingest/documents/route.test.ts`: no seed JSON stands in for "AI candidates
 * mid-review".
 */
import { describe, expect, it, vi } from "vitest";

import { jsonOf, req } from "@/lib/api/test-utils";
import type { ImportResponse } from "@/lib/schemas/import";

const importQueueSlice = vi.hoisted(() =>
  vi.fn((): Promise<ImportResponse> => Promise.resolve({ items: [] })),
);
vi.mock("@/lib/store/import", () => ({ importQueueSlice }));

const { GET } = await import("./route");

describe("GET /api/v1/import", () => {
  it("returns the queue the store derives", async () => {
    const slice: ImportResponse = {
      items: [
        {
          proposalId: "p1",
          seq: 0,
          filename: "supplier-notes.md",
          entity: "Bidfood supplier portal",
          kind: "Component",
          tag: "ADD",
          note: "Extracted from supplier-notes.md",
          reviewed: false,
          quote: "Bidfood portal.bidfood.com.au",
          confidence: 0.92,
          status: "pending",
        },
      ],
    };
    importQueueSlice.mockResolvedValueOnce(slice);
    const body = await jsonOf<ImportResponse>(await GET(req("/api/v1/import")));
    expect(body).toEqual(slice);
  });

  it("an empty queue is an honest empty list, not an error", async () => {
    const body = await jsonOf<ImportResponse>(await GET(req("/api/v1/import")));
    expect(body.items).toEqual([]);
  });
});
