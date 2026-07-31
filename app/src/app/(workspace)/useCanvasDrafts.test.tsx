import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { entityChange } from "@ui/templates/explore/drafts";

import type { Proposal, ProposalsResponse } from "@/lib/schemas/proposals";

import { DRAFT_PROPOSAL_NAME, useCanvasDrafts } from "./useCanvasDrafts";

/**
 * The staging half of "Add to draft": WHICH proposal a draft lands on, and that
 * the answer survives a reload because it is read back rather than remembered.
 */

const PUBLISHED = [{ id: "cmp-square", iri: "bellbird:component/square-pos" }];

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: "p-drafts",
  name: DRAFT_PROPOSAL_NAME,
  status: "open",
  owner: "you",
  opened: "Just now",
  intent: "",
  approvals: 0,
  changes: [],
  conflicts: [],
  ...over,
});

const slice = (proposals: Proposal[]): ProposalsResponse => ({
  currentVersion: "v1",
  versions: [],
  proposals,
  tripleDiffs: {},
});

interface Call {
  url: string;
  method: string;
  body: unknown;
}

/** A fetch that answers the proposals slice and records every write. */
function stubFetch(proposals: Proposal[]): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({
        url,
        method,
        body: typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : null,
      });
      const payload: unknown =
        method === "POST" && url === "/api/v1/proposals"
          ? proposal({ id: "p-new" })
          : slice(proposals);
      return Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: method === "POST" ? 201 : 200,
          headers: { "content-type": "application/json" },
        }),
      );
    }),
  );
  return calls;
}

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

function wrapper({ children }: Readonly<{ children: ReactNode }>) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** Block until the proposals slice is actually in the cache, not merely requested. */
async function slicePresent(): Promise<void> {
  await waitFor(() => {
    expect(client.getQueryData(["proposals"])).toBeDefined();
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  client.clear();
});

const STAGED = {
  ...entityChange({
    name: "Gift card ledger",
    kind: "fact",
    domain: "Company-wide",
    description: "Balances by card.",
  }),
  reviewed: false,
};

describe("useCanvasDrafts", () => {
  it("stages onto the existing open drafts proposal rather than opening a second one", async () => {
    const calls = stubFetch([proposal({ changes: [STAGED] })]);
    const { result } = renderHook(() => useCanvasDrafts(PUBLISHED), { wrapper });
    // The staged change arriving IS the signal that the slice has landed.
    await waitFor(() => {
      expect(result.current.drafts.nodes).toHaveLength(1);
    });

    await result.current.stageEntity({
      name: "Gift card ledger",
      kind: "fact",
      domain: "Company-wide",
      description: "",
    });

    const writes = calls.filter((c) => c.method === "POST");
    expect(writes).toHaveLength(1);
    expect(writes[0].url).toBe("/api/v1/proposals/p-drafts/changes");
  });

  it("opens the drafts proposal on the first draft when there is none", async () => {
    const calls = stubFetch([]);
    const { result } = renderHook(() => useCanvasDrafts(PUBLISHED), { wrapper });

    await result.current.stageEntity({
      name: "Gift card ledger",
      kind: "fact",
      domain: "Company-wide",
      description: "",
    });

    const writes = calls.filter((c) => c.method === "POST");
    expect(writes[0]).toMatchObject({
      url: "/api/v1/proposals",
      body: { name: DRAFT_PROPOSAL_NAME },
    });
    expect(writes[1].url).toBe("/api/v1/proposals/p-new/changes");
  });

  it("reads the drafts back off the proposal, which is what survives a reload", async () => {
    stubFetch([proposal({ changes: [STAGED] })]);
    const { result } = renderHook(() => useCanvasDrafts(PUBLISHED), { wrapper });

    await waitFor(() => {
      expect(result.current.drafts.nodes).toHaveLength(1);
    });
    expect(result.current.drafts.nodes[0].name).toBe("Gift card ledger");
  });

  it("refuses a relationship whose endpoint left the canvas", async () => {
    stubFetch([proposal()]);
    const { result } = renderHook(() => useCanvasDrafts(PUBLISHED), { wrapper });
    await expect(
      result.current.stageRelationship(
        { source: "cmp-square", connector: "serving", target: "gone" },
        [{ id: "cmp-square", name: "Square POS", iri: "bellbird:component/square-pos" }],
        "Serving",
      ),
    ).rejects.toThrow("Both entities must be on the canvas.");
  });

  it("ignores a MERGED proposal of the same name — its change set is frozen", async () => {
    const calls = stubFetch([
      proposal({ id: "p-old", status: "merged", changes: [STAGED] }),
    ]);
    const { result } = renderHook(() => useCanvasDrafts(PUBLISHED), { wrapper });
    await slicePresent();
    // A merged proposal contributes no drafts either — its branch is history.
    expect(result.current.drafts.nodes).toHaveLength(0);

    await result.current.stageEntity({
      name: "Gift card ledger",
      kind: "fact",
      domain: "Company-wide",
      description: "",
    });

    expect(calls.filter((c) => c.method === "POST")[0].url).toBe("/api/v1/proposals");
  });
});
