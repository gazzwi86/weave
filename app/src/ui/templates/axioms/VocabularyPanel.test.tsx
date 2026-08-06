import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { ToastProvider } from "@ui/organisms/feedback/ToastProvider";

import { VocabularyPanel } from "./VocabularyPanel";

// jsdom has no <dialog> showModal/close (Drawer's native modal) — same gap
// NewTermDrawer.test.tsx stubs, once here too.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function stub(this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function stub(this: HTMLDialogElement) {
    this.open = false;
  };
});

/**
 * VocabularyPanel is self-fetching (react-query + `api()`, no props — see the
 * header doc comment), so like `SettingsModelsTemplate.test.tsx`'s
 * `AgentPermissionsCard` coverage, every render needs a QueryClientProvider
 * and a stubbed `fetch` keyed on URL: the panel's own GET, `useGates`' GET
 * /api/v1/members, and `useCanvasDrafts`' GET/POST /api/v1/proposals.
 */

const B = "https://ont.bellbird.coffee/";

const AXIOMS = [
  {
    type: "disjointWith",
    sIri: `${B}Roastery`,
    sLabel: "Roastery",
    oIri: `${B}Cafe`,
    oLabel: "Cafe",
    catches: 3,
  },
  {
    type: "inverseOf",
    sIri: `${B}supplies`,
    sLabel: "supplies",
    oIri: `${B}Ghost`,
    oLabel: "Ghost",
    catches: 0,
  },
];

const RESOLUTION = {
  types: [`${B}Roastery`, `${B}Cafe`],
  properties: [`${B}supplies`],
  entities: [],
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

let changesPosted: unknown[] = [];

beforeEach(() => {
  changesPosted = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = requestUrl(input);
      const method = init?.method ?? "GET";
      if (url.includes("/api/v1/axioms/vocabulary")) {
        return Promise.resolve(jsonResponse({ axioms: AXIOMS, resolution: RESOLUTION }));
      }
      if (url.includes("/api/v1/members")) {
        return Promise.resolve(jsonResponse([{ you: true, role: "owner" }]));
      }
      if (url.includes("/api/v1/proposals") && method === "GET") {
        return Promise.resolve(jsonResponse({ proposals: [] }));
      }
      if (
        url.includes("/api/v1/proposals") &&
        method === "POST" &&
        !url.includes("changes")
      ) {
        return Promise.resolve(
          jsonResponse({ id: "prop-1", status: "open", changes: [] }),
        );
      }
      if (url.includes("/changes") && method === "POST") {
        changesPosted.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}"));
        return Promise.resolve(jsonResponse({}));
      }
      return Promise.resolve(jsonResponse({}));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <VocabularyPanel />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe("VocabularyPanel", () => {
  it("renders grouped axioms as sentences, with a count per group", async () => {
    renderPanel();
    expect(await screen.findByText("Nothing is both Roastery and Cafe.")).not.toBeNull();
    expect(screen.getByText("supplies is the inverse of Ghost.")).not.toBeNull();
    expect(screen.getByText("Disjoint classes")).not.toBeNull();
    expect(screen.getAllByText("(1)")).toHaveLength(2);
  });

  it("flags an axiom naming a missing term as inert", async () => {
    renderPanel();
    await screen.findByText("supplies is the inverse of Ghost.");
    expect(screen.getAllByText("inert").length).toBeGreaterThan(0);
    // the resolved disjointWith axiom carries no inert badge.
    const row = screen.getByText("Nothing is both Roastery and Cafe.").closest("li");
    expect(row === null ? null : within(row).queryByText("inert")).toBeNull();
  });

  it("opens the add drawer, live-checks a typed term, and stages an enforceable ADD", async () => {
    renderPanel();
    await screen.findByText("Nothing is both Roastery and Cafe.");

    fireEvent.click(screen.getByRole("button", { name: "+ Disjoint classes" }));
    expect(screen.getByText("New vocabulary axiom")).not.toBeNull();
    expect(screen.getByText(/No type named/)).not.toBeNull();

    fireEvent.change(screen.getByLabelText("Class A"), { target: { value: "Roastery" } });
    expect(await screen.findByText(/No type named/)).not.toBeNull();

    fireEvent.change(screen.getByLabelText("Class B"), { target: { value: "Cafe" } });
    expect(
      await screen.findByText("Enforceable — every term named here exists in the model."),
    ).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await waitFor(() => expect(changesPosted).toHaveLength(1));
    expect(changesPosted[0]).toMatchObject({ kind: "Vocabulary", tag: "ADD" });
  });

  it("gives every jargon button an inline plain-English gloss with a Bellbird Coffee example", async () => {
    renderPanel();
    await screen.findByText("Nothing is both Roastery and Cafe.");

    expect(screen.getByText(/Nothing in the model can be both at once/)).not.toBeNull();
    expect(screen.getByText(/naming the same link from opposite ends/)).not.toBeNull();
    expect(screen.getByText(/can only point to one thing at a time/)).not.toBeNull();
    expect(screen.getByText(/exactly the same members/)).not.toBeNull();
    // Every gloss names a concrete Bellbird Coffee example, not an abstract A/B.
    expect(screen.getAllByText(/Barista/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Square POS/)).not.toBeNull();
  });

  it("opens the edit drawer seeded from the row, and stages a DEL on remove", async () => {
    renderPanel();
    await screen.findByText("Nothing is both Roastery and Cafe.");

    const row = screen.getByText("Nothing is both Roastery and Cafe.").closest("li");
    if (row === null) throw new Error("row not found");
    const [, deleteButton] = within(row).getAllByRole("button");
    fireEvent.click(deleteButton);
    expect(screen.getByText("Remove vocabulary axiom")).not.toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(changesPosted).toHaveLength(1));
    expect(changesPosted[0]).toMatchObject({ kind: "Vocabulary", tag: "DEL" });
  });
});
