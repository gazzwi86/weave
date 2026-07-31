import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ActivityResponse } from "@/lib/schemas/activity";

import ActivityHistoryRoute from "./page";

/**
 * The container: builds the BFF query string from filters (server-side
 * filtering, per the activity route contract) and renders loading/error/data
 * states around ActivityHistoryTemplate. `searchOf` only omits a param when
 * it is at its "no filter" value — each branch below proves one such value.
 */

const EMPTY: ActivityResponse = { agents: {}, items: [] };

/** ISO date (UTC) `days` before today — mirrors page.tsx's own helper so the
 *  test's expectation moves with "today" the same way the production default does. */
function isoDateDaysAgo(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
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

describe("ActivityHistoryRoute", () => {
  it("shows the loading pane before the query resolves", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => undefined)),
    );
    render(<ActivityHistoryRoute />, { wrapper: wrapperFor(client()) });
    expect(screen.queryAllByText(/Loading the history/).length).toBeGreaterThan(0);
  });

  it("shows the error pane, and retry re-issues the request", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        calls += 1;
        return Promise.resolve(
          new Response(JSON.stringify({ title: "Down", status: 500 }), { status: 500 }),
        );
      }),
    );
    render(<ActivityHistoryRoute />, { wrapper: wrapperFor(client()) });
    await waitFor(() => {
      expect(screen.queryByText("Down")).not.toBeNull();
    });
    const before = calls;
    fireEvent.click(screen.getByText("Try again"));
    await waitFor(() => {
      expect(calls).toBeGreaterThan(before);
    });
  });

  it("requests the default 7-day window with no agent/type params (the un-filtered case)", async () => {
    let requested = "";
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        requested = url;
        return Promise.resolve(
          new Response(JSON.stringify(EMPTY), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );
    render(<ActivityHistoryRoute />, { wrapper: wrapperFor(client()) });
    await waitFor(() => {
      expect(requested).toContain(`from=${isoDateDaysAgo(7)}`);
    });
    // Defaults are the "no filter" values, so agent/type never appear.
    expect(requested).not.toContain("agent=");
    expect(requested).not.toContain("type=");
    expect(requested).toContain(`to=${isoDateDaysAgo(0)}`);
  });

  it("resetting filters returns the request to the default, unfiltered window", async () => {
    let requested = "";
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) => {
        requested = url;
        return Promise.resolve(
          new Response(JSON.stringify(EMPTY), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      }),
    );
    render(<ActivityHistoryRoute />, { wrapper: wrapperFor(client()) });
    await waitFor(() => {
      expect(screen.queryByText("Reset")).not.toBeNull();
    });
    fireEvent.click(screen.getByText("Reset"));
    await waitFor(() => {
      expect(requested).toContain(`from=${isoDateDaysAgo(7)}`);
    });
    expect(requested).not.toContain("agent=");
    expect(requested).not.toContain("type=");
  });
});
