import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Member } from "@/lib/schemas/members";
import type { ModelsConfig } from "@/lib/schemas/models";

import { useAiKeyMissing, useGates } from "./useGates";

/**
 * The one place the browser asks "what may this person do?" — OPEN WHILE
 * UNKNOWN before the role/models-config queries resolve, then the real
 * permission matrix once they do.
 */

const member = (over: Partial<Member> = {}): Member => ({
  id: "m-1",
  name: "Aroha",
  title: "Member",
  email: "aroha@example.com",
  initials: "A",
  role: "reader",
  type: "person",
  status: "active",
  lastActive: "Just now",
  you: true,
  ...over,
});

function stubFetch(payload: unknown): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    ),
  );
}

function client(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function wrapperFor(qc: QueryClient) {
  return function Wrapper({ children }: Readonly<{ children: ReactNode }>) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useGates", () => {
  it("gates nothing while the member list has not resolved yet", () => {
    stubFetch([member()]);
    const qc = client();
    const { result } = renderHook(() => useGates(), { wrapper: wrapperFor(qc) });
    // Before the query resolves there is no "you" row yet, so nothing is blocked.
    expect(result.current).toEqual({});
  });

  it("blocks a Reader from write capabilities with the role's reason", async () => {
    stubFetch([member({ role: "reader" })]);
    const qc = client();
    const { result } = renderHook(() => useGates(), { wrapper: wrapperFor(qc) });

    await waitFor(() => {
      expect(result.current.stage).toBeDefined();
    });
    expect(result.current.stage).toBe(
      "A Contributor stages changes on a proposal — ask an Owner for the role.",
    );
    expect(result.current.members).toBe(
      "A Steward manages members below their own rank — ask an Owner for the role.",
    );
  });

  it("leaves an Owner with no gates at all", async () => {
    stubFetch([member({ role: "owner" })]);
    const qc = client();
    const { result } = renderHook(() => useGates(), { wrapper: wrapperFor(qc) });

    // Wait for the specific settled state: the members query has landed.
    await waitFor(() => {
      expect(qc.getQueryData(["members"])).toBeDefined();
    });
    expect(result.current).toEqual({});
  });
});

describe("useAiKeyMissing", () => {
  const config = (providers: ModelsConfig["providers"]): ModelsConfig =>
    ({
      providers,
      tiers: {
        high: { selected: "gpt", options: ["gpt"], hint: "" },
        fast: { selected: "gpt", options: ["gpt"], hint: "" },
      },
      budget: {
        monthlyCapUsd: 100,
        spendUsd: 0,
        alertAtPct: 80,
        hardStop: false,
        resetsOn: "2026-08-01",
      },
      usage30d: { engine: [] },
    }) as unknown as ModelsConfig;

  it("is undefined before the models-config query resolves", () => {
    stubFetch(config([]));
    const qc = client();
    const { result } = renderHook(() => useAiKeyMissing(), { wrapper: wrapperFor(qc) });
    expect(result.current).toBeUndefined();
  });

  it("is true once resolved with no connected provider", async () => {
    stubFetch(config([{ name: "openai", status: "available" }]));
    const qc = client();
    const { result } = renderHook(() => useAiKeyMissing(), { wrapper: wrapperFor(qc) });
    await waitFor(() => {
      expect(result.current).toBe(true);
    });
  });

  it("is false once a provider is connected", async () => {
    stubFetch(config([{ name: "openai", status: "connected" }]));
    const qc = client();
    const { result } = renderHook(() => useAiKeyMissing(), { wrapper: wrapperFor(qc) });
    await waitFor(() => {
      expect(result.current).toBe(false);
    });
  });
});
